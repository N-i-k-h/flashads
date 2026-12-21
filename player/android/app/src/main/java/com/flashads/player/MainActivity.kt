package com.flashads.player

import android.os.Bundle
import android.view.KeyEvent
import android.view.ViewTreeObserver
import android.widget.EditText
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.ReactApplication
import com.facebook.react.bridge.Arguments
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.facebook.react.modules.core.DeviceEventManagerModule

class MainActivity : ReactActivity() {

  private var focusListener: ViewTreeObserver.OnGlobalFocusChangeListener? = null

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "FlashAds"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled)

  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme)
    super.onCreate(savedInstanceState)

    val listener =
        ViewTreeObserver.OnGlobalFocusChangeListener { _, newFocus ->
          val label =
              if (newFocus != null &&
                  !newFocus.isInTouchMode &&
                  newFocus !is EditText) {
                newFocus.contentDescription?.toString()?.trim().orEmpty()
              } else {
                ""
              }
          FlashAdsFocusTracker.lastFocusedLabel = label
          emitEvent("FlashAdsFocusChange") { putString("label", label) }
        }

    focusListener = listener
    window?.decorView?.viewTreeObserver?.addOnGlobalFocusChangeListener(listener)
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (event.action == KeyEvent.ACTION_UP &&
        !event.isCtrlPressed &&
        !event.isAltPressed &&
        !event.isMetaPressed &&
        currentFocus !is EditText) {
      val digit = keyCodeToDigit(event.keyCode)
      if (digit != null) {
        emitEvent("FlashAdsHardwareKey") {
          putString("type", "digit")
          putString("digit", digit)
        }
        return true
      }
      if (event.keyCode == KeyEvent.KEYCODE_DEL) {
        emitEvent("FlashAdsHardwareKey") { putString("type", "backspace") }
        return true
      }
    }
    return super.dispatchKeyEvent(event)
  }

  private fun keyCodeToDigit(keyCode: Int): String? =
      when (keyCode) {
        in KeyEvent.KEYCODE_0..KeyEvent.KEYCODE_9 ->
            (keyCode - KeyEvent.KEYCODE_0).toString()
        in KeyEvent.KEYCODE_NUMPAD_0..KeyEvent.KEYCODE_NUMPAD_9 ->
            (keyCode - KeyEvent.KEYCODE_NUMPAD_0).toString()
        else -> null
      }

  private fun emitEvent(
      eventName: String,
      fill: com.facebook.react.bridge.WritableMap.() -> Unit,
  ) {
    val reactContext =
        (application as? ReactApplication)?.reactHost?.currentReactContext
    if (reactContext != null && reactContext.hasActiveReactInstance()) {
      val payload = Arguments.createMap().apply(fill)
      reactContext
          .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
          .emit(eventName, payload)
    }
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) {
      FlashAdsDisplayState.applyToActivity(this)
    }
  }

  override fun onDestroy() {
    FlashAdsDisplayState.keepScreenOn = false
    FlashAdsDisplayState.immersiveMode = false
    focusListener?.let { listener ->
      val observer = window?.decorView?.viewTreeObserver
      if (observer != null && observer.isAlive) {
        observer.removeOnGlobalFocusChangeListener(listener)
      }
    }
    focusListener = null
    super.onDestroy()
  }
}
