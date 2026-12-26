# الإبقاء على جسر JavaScript
-keepclassmembers class ps.rasael.sms.SmsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keepattributes JavascriptInterface
-keep class ps.rasael.sms.** { *; }
# نستدعي Shizuku.newProcess بالانعكاس
-keep class rikka.shizuku.** { *; }
-keep class moe.shizuku.server.** { *; }
