# Sago Notes ProGuard / R8 release keep rules
-keepattributes *Annotation*,JavascriptInterface
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class app.sagonotes.notes.** { *; }
-keep class com.getcapacitor.** { *; }
-dontwarn com.getcapacitor.**
