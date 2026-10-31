# Building the Diablo APK

The APK is self-contained: after install, open **Menu > Model & API**, paste your
OpenRouter key and tap **Save**. No server is needed. The key stays in Android secure
storage on the phone and is never put in the source code or the APK.

## Option A: GitHub Actions (no tools to install)

1. Create a free GitHub account and a new **private** repository.
2. Upload every file and folder from this project (drag the folder contents into the
   repository page on a computer, or use GitHub Desktop). Keep the `.github` folder.
3. Open the **Actions** tab > **Build Diablo APK** > **Run workflow**.
4. After roughly 10-20 minutes, open the finished run and download **diablo-apk**
   (a zip containing `app-release.apk`). Unzip it and copy the APK to the phone.
5. On the phone allow "Install unknown apps" for your file manager or browser, then
   tap the APK. If an older Diablo is installed, uninstall it first (different
   signing key).

## Option B: Expo EAS (from a computer with Node.js)

    pnpm install
    npx eas-cli login
    npx eas-cli build --platform android --profile preview

EAS prints a download link for the APK when it finishes.

## Option C: Local build (Android Studio / SDK + JDK 17)

    pnpm install
    pnpm exec expo prebuild --platform android --clean
    cd android && ./gradlew assembleRelease

The APK is at `android/app/build/outputs/apk/release/app-release.apk`.
