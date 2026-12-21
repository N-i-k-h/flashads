# Flash Ads Player ProGuard / R8 Keep Rules

# Keep custom React Native native modules and package registration
-keep class com.flashads.player.BuildConfig { *; }
-keep class com.flashads.player.FlashAdsEnvPackage { *; }
-keep class com.flashads.player.FlashAdsEnvModule { *; }
-keep class com.flashads.player.FlashAdsDisplayModule { *; }
-keep class com.flashads.player.FlashAdsManifestDbModule { *; }
-keep class com.flashads.player.BootReceiver { *; }
-keep class com.flashads.player.** extends com.facebook.react.bridge.ReactContextBaseJavaModule {
    public *;
}
-keep class com.flashads.player.** implements com.facebook.react.ReactPackage {
    public *;
}
-keepclassmembers class * {
    @com.facebook.react.bridge.ReactMethod <methods>;
}

# React Native Keychain (Android Keystore)
-keep class com.oblador.keychain.** { *; }
-dontwarn com.oblador.keychain.**

# React Native FS
-keep class com.drpogodin.reactnativefs.** { *; }

# React Native Video / Media3 ExoPlayer
-keep class com.brentvatne.** { *; }
-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**

# React Native Community NetInfo
-keep class com.reactnativecommunity.netinfo.** { *; }

# Keep OkHttp / Retrofit attributes safely if used by media or fetch stack
-dontwarn okhttp3.**
-dontwarn okio.**
