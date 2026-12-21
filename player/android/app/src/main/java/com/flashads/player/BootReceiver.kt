package com.flashads.player

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Automatically relaunches Flash Ads on Android TV / signage displays after reboot
 * when enabled in app preferences (enabled by default). Respects Android background
 * launch restrictions gracefully without crashing if blocked by the OS.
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
      return
    }

    val launchIntent =
        Intent(context, MainActivity::class.java).apply {
          addFlags(
              Intent.FLAG_ACTIVITY_NEW_TASK or
                  Intent.FLAG_ACTIVITY_CLEAR_TOP or
                  Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
    try {
      context.startActivity(launchIntent)
    } catch (_: Exception) {
      // Android 10+ may restrict background activity starts on non-privileged phones
    }
  }

  companion object {
    const val PREFS_NAME = "flashads_player_prefs"
    const val KEY_AUTO_START_ON_BOOT = "auto_start_on_boot"
  }
}
