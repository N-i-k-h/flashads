package com.flashads.player

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Log

/**
 * Automatically launches FlashAds MainActivity after Android completes booting
 * when "Start FlashAds app when device boots" is enabled in native SharedPreferences
 * (defaults to ON for newly configured devices).
 *
 * Uses Settings.Global.BOOT_COUNT (API 24+) plus an elapsedRealtime fallback so
 * multiple boot broadcasts (e.g., BOOT_COMPLETED + QUICKBOOT_POWERON) never create
 * duplicate launches for the same boot cycle.
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action ?: return
    if (action != Intent.ACTION_BOOT_COMPLETED &&
        action != "android.intent.action.QUICKBOOT_POWERON" &&
        action != "com.htc.intent.action.QUICKBOOT_POWERON") {
      return
    }

    val prefs =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val autoStartEnabled = prefs.getBoolean(KEY_AUTO_START_ON_BOOT, true)
    if (!autoStartEnabled) {
      Log.i(TAG, "action=$action autoStart=false -> skipped_disabled")
      return
    }

    val bootCount =
        try {
          Settings.Global.getInt(
              context.contentResolver,
              Settings.Global.BOOT_COUNT,
              -1,
          )
        } catch (_: Exception) {
          -1
        }
    val elapsedMs = SystemClock.elapsedRealtime()

    if (bootCount > 0) {
      val lastBootCount = prefs.getInt(KEY_LAST_LAUNCHED_BOOT_COUNT, -1)
      if (lastBootCount == bootCount) {
        Log.i(TAG, "action=$action bootCount=$bootCount -> skipped_duplicate")
        return
      }
      // apply() updates in-memory SharedPreferences immediately and flushes async
      // so boot-time flash I/O never stalls launching MainActivity.
      prefs
          .edit()
          .putInt(KEY_LAST_LAUNCHED_BOOT_COUNT, bootCount)
          .putLong(KEY_LAST_LAUNCH_ELAPSED_MS, elapsedMs)
          .apply()
    } else {
      val lastElapsed = prefs.getLong(KEY_LAST_LAUNCH_ELAPSED_MS, -1L)
      if (lastElapsed >= 0L &&
          elapsedMs >= lastElapsed &&
          elapsedMs - lastElapsed < FALLBACK_DEDUPE_WINDOW_MS) {
        Log.i(TAG, "action=$action elapsedMs=$elapsedMs -> skipped_duplicate_fallback")
        return
      }
      prefs.edit().putLong(KEY_LAST_LAUNCH_ELAPSED_MS, elapsedMs).apply()
    }

    val launchIntent =
        Intent(context, MainActivity::class.java).apply {
          addFlags(
              Intent.FLAG_ACTIVITY_NEW_TASK or
                  Intent.FLAG_ACTIVITY_CLEAR_TOP or
                  Intent.FLAG_ACTIVITY_SINGLE_TOP or
                  Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED)
        }
    val hasOverlayPermission =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(context)
    try {
      context.startActivity(launchIntent)
      if (!hasOverlayPermission && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        Log.w(
            TAG,
            "action=$action bootCount=$bootCount elapsedMs=$elapsedMs autoStart=true canDrawOverlays=false -> launch_requested (Android 10+ may block with BAL_BLOCK)",
        )
      } else {
        Log.i(
            TAG,
            "action=$action bootCount=$bootCount elapsedMs=$elapsedMs autoStart=true canDrawOverlays=$hasOverlayPermission -> launch_requested",
        )
      }
    } catch (err: Exception) {
      // Android 10+ (API 29+) may restrict background activity starts on non-privileged phones
      Log.w(
          TAG,
          "action=$action bootCount=$bootCount -> launch_blocked (${err.javaClass.simpleName}: ${err.message})",
      )
    }
  }

  companion object {
    private const val TAG = "FlashAdsBoot"
    const val PREFS_NAME = "flashads_player_prefs"
    const val KEY_AUTO_START_ON_BOOT = "auto_start_on_boot"
    private const val KEY_LAST_LAUNCHED_BOOT_COUNT = "last_launched_boot_count"
    private const val KEY_LAST_LAUNCH_ELAPSED_MS = "last_launch_elapsed_ms"
    private const val FALLBACK_DEDUPE_WINDOW_MS = 30_000L
  }
}
