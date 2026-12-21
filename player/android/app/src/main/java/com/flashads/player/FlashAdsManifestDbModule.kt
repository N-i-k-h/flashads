package com.flashads.player

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileInputStream

private class FlashAdsCacheOpenHelper(context: Context) :
    SQLiteOpenHelper(context, "flashads_cache.db", null, 2) {

  override fun onConfigure(db: SQLiteDatabase) {
    super.onConfigure(db)
    db.enableWriteAheadLogging()
    db.rawQuery("PRAGMA busy_timeout = 5000", null).use { }
  }

  override fun onCreate(db: SQLiteDatabase) {
    db.execSQL(
        """
        CREATE TABLE IF NOT EXISTS cached_media (
          content_id TEXT PRIMARY KEY,
          file_name TEXT NOT NULL,
          file_type TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          orientation TEXT NOT NULL,
          local_path TEXT NOT NULL,
          file_size INTEGER NOT NULL,
          expected_size INTEGER NOT NULL DEFAULT 0,
          download_status TEXT NOT NULL,
          error_message TEXT,
          downloaded_at TEXT NOT NULL,
          last_verified_at TEXT NOT NULL
        )
        """.trimIndent())

    db.execSQL(
        """
        CREATE TABLE IF NOT EXISTS playlist_manifests (
          manifest_id TEXT PRIMARY KEY,
          playlist_id TEXT NOT NULL,
          playlist_name TEXT NOT NULL,
          playlist_updated_at TEXT NOT NULL,
          total_duration INTEGER NOT NULL,
          synced_at TEXT NOT NULL
        )
        """.trimIndent())

    db.execSQL(
        """
        CREATE TABLE IF NOT EXISTS playlist_items (
          id TEXT NOT NULL,
          manifest_id TEXT NOT NULL,
          content_id TEXT NOT NULL,
          item_order INTEGER NOT NULL,
          duration INTEGER NOT NULL,
          file_name TEXT NOT NULL,
          file_type TEXT NOT NULL,
          mime_type TEXT NOT NULL,
          orientation TEXT NOT NULL,
          local_path TEXT NOT NULL,
          file_size INTEGER NOT NULL,
          download_status TEXT NOT NULL,
          PRIMARY KEY (manifest_id, content_id, item_order)
        )
        """.trimIndent())
  }

  override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
    // Non-destructive upgrade: preserve cached manifests and media rows across app updates
    onCreate(db)
  }
}

class FlashAdsManifestDbModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  private val dbHelper = FlashAdsCacheOpenHelper(reactContext.applicationContext)

  override fun getName(): String = "FlashAdsManifestDb"

  /**
   * Verifies the leading magic bytes of a downloaded file inside app-private storage
   * to reject HTML error pages, SVG/XML scripts, executables, and corrupt/truncated assets.
   */
  @ReactMethod
  fun verifyMediaHeader(filePath: String, expectedType: String, promise: Promise) {
    try {
      val cleanPath = filePath.removePrefix("file://")
      val file = File(cleanPath)
      if (!file.exists() || !file.isFile || file.length() < 12L) {
        promise.resolve(Arguments.createMap().apply {
          putBoolean("valid", false)
          putString("reason", "File is empty or too small.")
        })
        return
      }

      val buffer = ByteArray(512)
      val bytesRead =
          FileInputStream(file).use { input ->
            input.read(buffer, 0, buffer.size)
          }

      if (bytesRead < 12) {
        promise.resolve(Arguments.createMap().apply {
          putBoolean("valid", false)
          putString("reason", "File header too short.")
        })
        return
      }

      val b0 = buffer[0].toInt() and 0xff
      val b1 = buffer[1].toInt() and 0xff
      val b2 = buffer[2].toInt() and 0xff
      val b3 = buffer[3].toInt() and 0xff
      val b4 = buffer[4].toInt() and 0xff
      val b5 = buffer[5].toInt() and 0xff
      val b6 = buffer[6].toInt() and 0xff
      val b7 = buffer[7].toInt() and 0xff

      // Reject executables/archives/scripts
      val isExe = (b0 == 0x4d && b1 == 0x5a) || (b0 == 0x7f && b1 == 0x45 && b2 == 0x4c && b3 == 0x46)
      val isZip = b0 == 0x50 && b1 == 0x4b && (b2 == 0x03 || b2 == 0x05)
      val isShebang = b0 == 0x23 && b1 == 0x21
      val headText = String(buffer, 0, bytesRead, Charsets.UTF_8).lowercase().trimStart()
      val isMarkup =
          headText.startsWith("<svg") ||
              headText.startsWith("<html") ||
              headText.startsWith("<!doctype") ||
              headText.startsWith("<?xml") ||
              headText.startsWith("<script") ||
              headText.startsWith("{")

      if (isExe || isZip || isShebang || isMarkup) {
        promise.resolve(Arguments.createMap().apply {
          putBoolean("valid", false)
          putString("reason", "Downloaded file contains disallowed non-media content.")
        })
        return
      }

      val isPng =
          b0 == 0x89 && b1 == 0x50 && b2 == 0x4e && b3 == 0x47 &&
              b4 == 0x0d && b5 == 0x0a && b6 == 0x1a && b7 == 0x0a
      val isJpeg = b0 == 0xff && b1 == 0xd8 && b2 == 0xff
      val ascii6 = String(buffer, 0, 6, Charsets.US_ASCII)
      val isGif = ascii6 == "GIF87a" || ascii6 == "GIF89a"
      val isWebp =
          String(buffer, 0, 4, Charsets.US_ASCII) == "RIFF" &&
              String(buffer, 8, 4, Charsets.US_ASCII) == "WEBP"
      val isMp4OrMov = String(buffer, 4, 4, Charsets.US_ASCII) == "ftyp"
      val isWebm = b0 == 0x1a && b1 == 0x45 && b2 == 0xdf && b3 == 0xa3

      val detectedType =
          when {
            isPng || isJpeg || isGif || isWebp -> "image"
            isMp4OrMov || isWebm -> "video"
            else -> ""
          }

      val matches =
          detectedType.isNotEmpty() &&
              (expectedType.isBlank() || detectedType == expectedType.lowercase())

      promise.resolve(Arguments.createMap().apply {
        putBoolean("valid", matches)
        putString("detectedType", detectedType)
        putString(
            "reason",
            if (matches) "" else "Media file signature does not match expected $expectedType format.")
      })
    } catch (err: Exception) {
      promise.resolve(Arguments.createMap().apply {
        putBoolean("valid", false)
        putString("reason", err.message ?: "Unable to verify downloaded media header.")
      })
    }
  }

  @ReactMethod
  fun getActiveManifest(promise: Promise) {
    var db: SQLiteDatabase? = null
    try {
      db = dbHelper.readableDatabase
      // Wrap header + items query inside a single read transaction for WAL snapshot consistency
      db.beginTransactionNonExclusive()
      val manifestCursor =
          db.rawQuery(
              """
              SELECT playlist_id, playlist_name, playlist_updated_at, total_duration, synced_at
              FROM playlist_manifests
              WHERE manifest_id = 'active'
              LIMIT 1
              """.trimIndent(),
              null,
          )

      manifestCursor.use { cursor ->
        if (!cursor.moveToFirst()) {
          db.setTransactionSuccessful()
          promise.resolve(null)
          return
        }

        val result = Arguments.createMap().apply {
          putString("playlistId", cursor.getString(0))
          putString("playlistName", cursor.getString(1))
          putString("playlistUpdatedAt", cursor.getString(2))
          putInt("totalDuration", cursor.getInt(3))
          putString("syncedAt", cursor.getString(4))
        }

        val itemsArray = Arguments.createArray()
        val itemsCursor =
            db.rawQuery(
                """
                SELECT id, content_id, item_order, duration, file_name, file_type, mime_type,
                       orientation, local_path, file_size, download_status
                FROM playlist_items
                WHERE manifest_id = 'active'
                ORDER BY item_order ASC
                """.trimIndent(),
                null,
            )

        itemsCursor.use { ic ->
          while (ic.moveToNext()) {
            val itemMap = Arguments.createMap().apply {
              putString("id", ic.getString(0))
              putString("contentId", ic.getString(1))
              putInt("order", ic.getInt(2))
              putInt("duration", ic.getInt(3))
              putString("fileName", ic.getString(4))
              putString("fileType", ic.getString(5))
              putString("mimeType", ic.getString(6))
              putString("orientation", ic.getString(7))
              putString("localPath", ic.getString(8))
              putDouble("fileSize", ic.getLong(9).toDouble())
              putString("downloadStatus", ic.getString(10))
            }
            itemsArray.pushMap(itemMap)
          }
        }

        result.putArray("items", itemsArray)
        db.setTransactionSuccessful()
        promise.resolve(result)
      }
    } catch (err: Exception) {
      promise.reject("SQLITE_READ_ERROR", err.message, err)
    } finally {
      try {
        if (db != null && db.inTransaction()) {
          db.endTransaction()
        }
      } catch (_: Exception) {
        // Ignore endTransaction error on corrupted/closed DB handle
      }
    }
  }

  @ReactMethod
  fun activateManifest(manifestJson: String, promise: Promise) {
    var db: SQLiteDatabase? = null
    try {
      db = dbHelper.writableDatabase
      db.beginTransactionNonExclusive()
      val root = JSONObject(manifestJson)
      val items = root.getJSONArray("items")

      db.delete("playlist_items", "manifest_id = ?", arrayOf("active"))
      db.delete("playlist_manifests", "manifest_id = ?", arrayOf("active"))

      val manifestValues = ContentValues().apply {
        put("manifest_id", "active")
        put("playlist_id", root.getString("playlistId"))
        put("playlist_name", root.getString("playlistName"))
        put("playlist_updated_at", root.getString("playlistUpdatedAt"))
        put("total_duration", root.optInt("totalDuration", 0))
        put("synced_at", root.getString("syncedAt"))
      }
      db.insertOrThrow("playlist_manifests", null, manifestValues)

      for (i in 0 until items.length()) {
        val item = items.getJSONObject(i)
        val itemValues = ContentValues().apply {
          put("id", item.getString("id"))
          put("manifest_id", "active")
          put("content_id", item.getString("contentId"))
          put("item_order", item.getInt("order"))
          put("duration", item.optInt("duration", 10))
          put("file_name", item.getString("fileName"))
          put("file_type", item.getString("fileType"))
          put("mime_type", item.getString("mimeType"))
          put("orientation", item.optString("orientation", "landscape"))
          put("local_path", item.getString("localPath"))
          put("file_size", item.optLong("fileSize", 0L))
          put("download_status", item.getString("downloadStatus"))
        }
        db.insertOrThrow("playlist_items", null, itemValues)
      }

      db.setTransactionSuccessful()
      promise.resolve(true)
    } catch (err: Exception) {
      promise.reject("SQLITE_ACTIVATE_ERROR", err.message, err)
    } finally {
      try {
        if (db != null && db.inTransaction()) {
          db.endTransaction()
        }
      } catch (_: Exception) {
      }
    }
  }

  @ReactMethod
  fun clearActiveManifest(promise: Promise) {
    var db: SQLiteDatabase? = null
    try {
      db = dbHelper.writableDatabase
      db.beginTransactionNonExclusive()
      db.delete("playlist_items", "manifest_id = ?", arrayOf("active"))
      db.delete("playlist_manifests", "manifest_id = ?", arrayOf("active"))
      db.setTransactionSuccessful()
      promise.resolve(true)
    } catch (err: Exception) {
      promise.reject("SQLITE_CLEAR_ERROR", err.message, err)
    } finally {
      try {
        if (db != null && db.inTransaction()) {
          db.endTransaction()
        }
      } catch (_: Exception) {
      }
    }
  }

  @ReactMethod
  fun upsertMediaRecord(recordJson: String, promise: Promise) {
    try {
      val db = dbHelper.writableDatabase
      val obj = JSONObject(recordJson)
      val values = ContentValues().apply {
        put("content_id", obj.getString("contentId"))
        put("file_name", obj.getString("fileName"))
        put("file_type", obj.getString("fileType"))
        put("mime_type", obj.getString("mimeType"))
        put("orientation", obj.optString("orientation", "landscape"))
        put("local_path", obj.getString("localPath"))
        put("file_size", obj.optLong("fileSize", 0L))
        put("expected_size", obj.optLong("expectedSize", 0L))
        put("download_status", obj.getString("downloadStatus"))
        if (obj.isNull("errorMessage")) {
          putNull("error_message")
        } else {
          put("error_message", obj.optString("errorMessage"))
        }
        put("downloaded_at", obj.getString("downloadedAt"))
        put("last_verified_at", obj.getString("lastVerifiedAt"))
      }
      db.insertWithOnConflict("cached_media", null, values, SQLiteDatabase.CONFLICT_REPLACE)
      promise.resolve(true)
    } catch (err: Exception) {
      promise.reject("SQLITE_UPSERT_MEDIA_ERROR", err.message, err)
    }
  }

  @ReactMethod
  fun getAllMediaRecords(promise: Promise) {
    try {
      val db = dbHelper.readableDatabase
      val list = Arguments.createArray()
      val cursor =
          db.rawQuery(
              """
              SELECT content_id, file_name, file_type, mime_type, orientation, local_path,
                     file_size, expected_size, download_status, error_message, downloaded_at,
                     last_verified_at
              FROM cached_media
              """.trimIndent(),
              null,
          )
      cursor.use { c ->
        while (c.moveToNext()) {
          val row = Arguments.createMap().apply {
            putString("contentId", c.getString(0))
            putString("fileName", c.getString(1))
            putString("fileType", c.getString(2))
            putString("mimeType", c.getString(3))
            putString("orientation", c.getString(4))
            putString("localPath", c.getString(5))
            putDouble("fileSize", c.getLong(6).toDouble())
            putDouble("expectedSize", c.getLong(7).toDouble())
            putString("downloadStatus", c.getString(8))
            if (c.isNull(9)) {
              putNull("errorMessage")
            } else {
              putString("errorMessage", c.getString(9))
            }
            putString("downloadedAt", c.getString(10))
            putString("lastVerifiedAt", c.getString(11))
          }
          list.pushMap(row)
        }
      }
      promise.resolve(list)
    } catch (err: Exception) {
      promise.reject("SQLITE_GET_MEDIA_ERROR", err.message, err)
    }
  }

  @ReactMethod
  fun deleteMediaRecords(contentIdsJson: String, promise: Promise) {
    var db: SQLiteDatabase? = null
    try {
      db = dbHelper.writableDatabase
      db.beginTransactionNonExclusive()
      val ids = JSONArray(contentIdsJson)
      for (i in 0 until ids.length()) {
        val cid = ids.getString(i)
        db.delete("cached_media", "content_id = ?", arrayOf(cid))
      }
      db.setTransactionSuccessful()
      promise.resolve(true)
    } catch (err: Exception) {
      promise.reject("SQLITE_DELETE_MEDIA_ERROR", err.message, err)
    } finally {
      try {
        if (db != null && db.inTransaction()) {
          db.endTransaction()
        }
      } catch (_: Exception) {
      }
    }
  }

  @ReactMethod
  fun clearAll(promise: Promise) {
    var db: SQLiteDatabase? = null
    try {
      db = dbHelper.writableDatabase
      db.beginTransactionNonExclusive()
      db.delete("playlist_items", null, null)
      db.delete("playlist_manifests", null, null)
      db.delete("cached_media", null, null)
      db.setTransactionSuccessful()
      promise.resolve(true)
    } catch (err: Exception) {
      promise.reject("SQLITE_CLEAR_ALL_ERROR", err.message, err)
    } finally {
      try {
        if (db != null && db.inTransaction()) {
          db.endTransaction()
        }
      } catch (_: Exception) {
      }
    }
  }
}
