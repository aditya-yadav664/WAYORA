# WAYORA Android

Standalone Android Studio/Gradle project for the WAYORA Android app.

## Build

- Open this `android` folder in Android Studio, or
- On Windows, run `.gradlew.bat assembleDebug`

Requires JDK 17 and Android SDK 36. The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`.

## Website assets

The app includes a snapshot of WAYORA's web client in `app/src/main/assets/www`. Gradle uses this checked-in snapshot and does not read or overwrite files from the website repository. This keeps Android builds independent from future website commits.

To intentionally bring a website release into the app, build the website there and copy the generated `dist` contents into `app/src/main/assets/www`, then commit that update here.

## Navigation updates

Active navigation uses an Android foreground location service. Android 16+ requests the native Live Updates presentation; Android 8–15 use WAYORA's custom ongoing notification. The system may decide whether to promote a Live Update based on device support and user settings.