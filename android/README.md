# WAYORA Android

Standalone Android Studio/Gradle project for the WAYORA Android app.

## Build

- Open this `android` folder in Android Studio, or
- On Windows, run `.gradlew.bat assembleDebug`

Requires JDK 17 and Android SDK 36. The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`.

## Website assets

The Android build script first builds the website, then Gradle syncs the generated `dist` contents into `app/src/main/assets/www`. APK files are kept in Android's local build output and are not copied into the website's public download directory.

## Navigation updates

Active navigation uses an Android foreground location service. Android 16+ requests the native Live Updates presentation; Android 8–15 use WAYORA's custom ongoing notification. The system may decide whether to promote a Live Update based on device support and user settings.
