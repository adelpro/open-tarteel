# Run the Android watch companion on emulators

This guide builds and installs the Android phone host and Wear OS companion.
The current debug build was installed and launched on:

- Wear OS emulator: `emulator-5554` (`Wear_OS_XL_Round`)
- Pixel emulator: `emulator-5556` (`Medium_Phone_API_37.0`)

## Build

Requirements: JDK 17 and Android SDK Platforms 36 and 37. Open the `android`
directory in Android Studio, or build from PowerShell at the repository root:

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME

Push-Location android
try {
  .\gradlew.bat assembleDebug
} finally {
  Pop-Location
}
```

The first build downloads Gradle and Android dependencies. The debug APKs are:

- Phone host: `android/phone/build/outputs/apk/debug/phone-debug.apk`
- Wear OS app: `android/wear/build/outputs/apk/debug/wear-debug.apk`

The Wear module compiles against API 37 to meet the Wear Compose library
requirement and targets API 35 at runtime.

## Install and launch

With both emulators running, use PowerShell from the repository root:

```powershell
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
$adb = Join-Path $env:ANDROID_HOME "platform-tools\adb.exe"

& $adb devices -l
& $adb -s emulator-5556 install -r "android/phone/build/outputs/apk/debug/phone-debug.apk"
& $adb -s emulator-5554 install -r "android/wear/build/outputs/apk/debug/wear-debug.apk"

& $adb -s emulator-5556 shell am start -n "us.quran.tarteel/us.quran.tarteel.watchhost.PhoneActivity"
& $adb -s emulator-5554 shell am start -n "us.quran.tarteel/us.quran.tarteel.watch.WatchCompanionActivity"
```

Both apps use the package ID `us.quran.tarteel`; install the phone APK on the
phone emulator and the Wear APK on the watch emulator.

## Pair the emulators

The Wear Data Layer needs a paired phone and watch. In Android Studio, open
**Tools → Device Manager**, open the Pixel emulator's overflow menu, choose
**Pair Wearable**, then select the Wear OS emulator and finish the assistant.
The Pixel AVD needs a Play Store system image. Android Studio saves the pairing
and reconnects the devices when you relaunch them. See the official
[Wear OS emulator pairing guide](https://developer.android.com/training/wearables/get-started/connect-phone).

## Use the companion

1. Forward the phone emulator's local port to the host, then start the PWA dev server from the repository root. The `localhost` URL keeps browser downloads and the Cache API available inside WebView:

   ```powershell
   $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
   $adb = Join-Path $env:ANDROID_HOME "platform-tools\adb.exe"
   & $adb -s emulator-5556 reverse tcp:3000 tcp:3000

   $env:NEXT_PUBLIC_APP_URL = 'http://localhost:3000'
   npm run dev -- --hostname 0.0.0.0
   ```

   Keep the server and reverse port active while using the debug APK. Debug
   builds load `http://localhost:3000/en`; release builds load the production
   site over HTTPS. The dev server allows localhost for Next.js development.

2. Open Open Tarteel on the Pixel and wait for the page to load.
3. Download at least one surah in Open Tarteel's offline downloads. The watch bridge can see files downloaded inside this phone app's WebView; downloads made in Chrome are stored separately.
4. Open **Open Tarteel → Watch library** on the Wear emulator. Select **Send** for a downloaded surah and wait for it to appear in the watch library.
5. Select a saved surah to play it on the watch. Use **Audio output → Choose audio output** to invoke the system output chooser when playback is suppressed; Bluetooth settings are available as a fallback.
6. For phone playback control, open a recitation/player on the Pixel, then choose **Phone playback** on the watch. The watch offers previous, play/pause, and next commands and shows a phone-unavailable message if the paired phone cannot be reached.
7. If a transfer is interrupted, return to **Watch library** and choose **Retry**. Remove a saved track from its player screen to free watch storage.

## Troubleshooting

- **`ERR_CONNECTION_REFUSED` at `http://localhost:3000/en`:** the dev server or the port forward is missing. Start `npm run dev -- --hostname 0.0.0.0`, then re-run `& $adb -s emulator-5556 reverse tcp:3000 tcp:3000` (the forward is lost when the emulator restarts). To reload without restarting the app, tap the refresh icon in the phone app's action bar.
- **Phone unavailable:** Pair the AVDs in Device Manager and leave Open Tarteel running on the Pixel. The library can show its last synced copy while the phone is disconnected.
- **No phone downloads listed:** Download audio inside the Open Tarteel phone app, then return to the watch library. Browser Chrome downloads are not visible to the native WebView.
- **No audio route:** Use a supported Wear OS output in the system chooser, or pair a Bluetooth audio device. Emulator audio routes can differ from a physical watch.
- **Reinstall after code changes:** Re-run `assembleDebug` and the two `adb install -r` commands above. `-r` updates the installed APK while retaining app data.

These are debug builds signed with the local debug key, for emulator development.
