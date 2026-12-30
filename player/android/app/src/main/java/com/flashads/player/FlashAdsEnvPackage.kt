package com.flashads.player

import android.app.Activity
import android.app.UiModeManager
import android.content.Context
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.uimanager.ViewManager

object FlashAdsFocusTracker {
  @Volatile var lastFocusedLabel: String? = null
}

object FlashAdsDisplayState {
  @Volatile var keepScreenOn: Boolean = false
  @Volatile var immersiveMode: Boolean = false

  @Suppress("DEPRECATION")
  fun applyToActivity(activity: Activity) {
    val window = activity.window ?: return
    if (keepScreenOn) {
      window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    } else {
      window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val controller = window.insetsController ?: return
      if (immersiveMode) {
        controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
        controller.systemBarsBehavior =
            WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      } else {
        controller.show(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
      }
    } else {
      val decor = window.decorView
      decor.systemUiVisibility =
          if (immersiveMode) {
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                View.SYSTEM_UI_FLAG_FULLSCREEN or
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
          } else {
            View.SYSTEM_UI_FLAG_VISIBLE
          }
    }
  }
}

class FlashAdsDisplayModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "FlashAdsDisplay"

  @ReactMethod
  fun setKeepScreenOn(enabled: Boolean) {
    FlashAdsDisplayState.keepScreenOn = enabled
    UiThreadUtil.runOnUiThread {
      currentActivity?.let { FlashAdsDisplayState.applyToActivity(it) }
    }
  }

  @ReactMethod
  fun setImmersiveMode(enabled: Boolean) {
    FlashAdsDisplayState.immersiveMode = enabled
    UiThreadUtil.runOnUiThread {
      currentActivity?.let { FlashAdsDisplayState.applyToActivity(it) }
    }
  }

  @ReactMethod
  fun setOrientationMode(mode: String) {
    UiThreadUtil.runOnUiThread {
      val activity = currentActivity ?: return@runOnUiThread
      activity.requestedOrientation =
          when (mode.lowercase()) {
            "portrait" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            else -> ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
          }
    }
  }

  @ReactMethod
  fun setAutoStartEnabled(enabled: Boolean, promise: Promise) {
    try {
      val prefs =
          reactContext.getSharedPreferences(BootReceiver.PREFS_NAME, Context.MODE_PRIVATE)
      val committed =
          prefs.edit().putBoolean(BootReceiver.KEY_AUTO_START_ON_BOOT, enabled).commit()
      if (committed) {
        promise.resolve(enabled)
      } else {
        promise.reject("PREFS_ERROR", "Unable to persist auto-start preference.")
      }
    } catch (err: Exception) {
      promise.reject("PREFS_ERROR", err.message, err)
    }
  }

  @ReactMethod
  fun isAutoStartEnabled(promise: Promise) {
    try {
      val prefs =
          reactContext.getSharedPreferences(BootReceiver.PREFS_NAME, Context.MODE_PRIVATE)
      promise.resolve(prefs.getBoolean(BootReceiver.KEY_AUTO_START_ON_BOOT, true))
    } catch (err: Exception) {
      promise.reject("PREFS_ERROR", err.message, err)
    }
  }

  @ReactMethod
  fun canDrawOverlays(promise: Promise) {
    try {
      val granted =
          Build.VERSION.SDK_INT < Build.VERSION_CODES.M ||
              Settings.canDrawOverlays(reactContext)
      promise.resolve(granted)
    } catch (err: Exception) {
      promise.reject("OVERLAY_CHECK_ERROR", err.message, err)
    }
  }

  @ReactMethod
  fun openOverlayPermissionSettings(promise: Promise) {
    try {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
        promise.resolve(false)
        return
      }
      val packageUri = Uri.parse("package:${reactContext.packageName}")
      val overlayIntent =
          Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, packageUri).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
      val pm = reactContext.packageManager
      val targetIntent =
          if (overlayIntent.resolveActivity(pm) != null) {
            overlayIntent
          } else {
            Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri).apply {
              addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
          }
      reactContext.startActivity(targetIntent)
      promise.resolve(true)
    } catch (err: Exception) {
      promise.reject("OVERLAY_SETTINGS_ERROR", err.message, err)
    }
  }
}

class FlashAdsEnvModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "FlashAdsEnv"

  override fun getConstants(): Map<String, Any> {
    val pm = reactContext.packageManager
    val uiModeManager =
        reactContext.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager
    val uiModeType =
        uiModeManager?.currentModeType ?: Configuration.UI_MODE_TYPE_UNDEFINED
    val isUiModeTelevision = uiModeType == Configuration.UI_MODE_TYPE_TELEVISION

    val hasLeanback = pm.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    val hasTelevisionFeature =
        pm.hasSystemFeature("android.hardware.type.television")
    val hasTouchscreen = pm.hasSystemFeature(PackageManager.FEATURE_TOUCHSCREEN)
    val hasTelephony = pm.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)

    val config = reactContext.resources.configuration
    val smallestWidthDp = config.smallestScreenWidthDp
    val screenWidthDp = config.screenWidthDp
    val screenHeightDp = config.screenHeightDp
    val maxScreenDp = maxOf(screenWidthDp, screenHeightDp)

    val isTvOrLeanback =
        isUiModeTelevision || hasTelevisionFeature || hasLeanback

    val runtimeCategory: String
    val runtimeLabel: String
    when {
      isTvOrLeanback && hasLeanback && !hasTelevisionFeature -> {
        runtimeCategory = "android_tv_box"
        runtimeLabel = "Android TV Box"
      }
      isTvOrLeanback -> {
        runtimeCategory = "android_tv"
        runtimeLabel = "Android TV"
      }
      !hasTouchscreen || (!hasTelephony && maxScreenDp >= 900) -> {
        runtimeCategory = "android_signage_display"
        runtimeLabel = "Android Commercial Signage Display"
      }
      else -> {
        runtimeCategory = "android_phone"
        runtimeLabel = "Android Phone"
      }
    }

    return mapOf(
        "isDebug" to BuildConfig.DEBUG,
        "apiBaseUrl" to BuildConfig.FLASHADS_API_URL,
        "runtimeCategory" to runtimeCategory,
        "runtimeLabel" to runtimeLabel,
        "isUiModeTelevision" to isUiModeTelevision,
        "hasLeanback" to hasLeanback,
        "hasTelevisionFeature" to hasTelevisionFeature,
        "hasTouchscreen" to hasTouchscreen,
        "hasTelephony" to hasTelephony,
        "smallestWidthDp" to smallestWidthDp,
        "manufacturer" to (Build.MANUFACTURER ?: "Android"),
        "model" to (Build.MODEL ?: "Device"),
        "initialFocusedLabel" to (FlashAdsFocusTracker.lastFocusedLabel ?: ""),
    )
  }
}

class FlashAdsEnvPackage : ReactPackage {
  override fun createNativeModules(
      reactContext: ReactApplicationContext
  ): List<NativeModule> =
      listOf(
          FlashAdsEnvModule(reactContext),
          FlashAdsManifestDbModule(reactContext),
          FlashAdsDisplayModule(reactContext),
      )

  override fun createViewManagers(
      reactContext: ReactApplicationContext
  ): List<ViewManager<*, *>> = emptyList()
}
