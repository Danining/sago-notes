/**
 * Capacitor configuration for packaging Sago Notes as an Android APK.
 *
 * Strictly minimal AndroidManifest.xml permissions required:
 *   <uses-permission android:name="android.permission.RECORD_AUDIO" />
 *   <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
 * (No camera, location, contacts, or Google account permissions are requested.)
 */
const config = {
  appId: 'app.sagonotes.notes',
  appName: 'Sago Notes',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
