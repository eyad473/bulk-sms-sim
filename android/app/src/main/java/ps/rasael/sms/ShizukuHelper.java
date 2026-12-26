package ps.rasael.sms;

import android.content.Context;
import android.content.pm.PackageManager;

import org.json.JSONObject;

import java.io.InputStream;
import java.lang.reflect.Method;

import rikka.shizuku.Shizuku;

/**
 * رفع حد أندرويد للرسائل بلمسة عبر تطبيق Shizuku (مفتوح المصدر):
 * Shizuku يعطي التطبيق صلاحيات سطر أوامر ADB من الجوال نفسه بلا كمبيوتر.
 * نستخدمه مرة واحدة لمنح التطبيق صلاحية WRITE_SECURE_SETTINGS، وبعدها يرفع التطبيق الحد بنفسه دائمًا
 * (حتى لو أُعيد الحد بعد تحديث النظام) دون الحاجة لـ Shizuku مرة أخرى.
 */
public final class ShizukuHelper {
    private ShizukuHelper() {}

    public static final String PKG = "moe.shizuku.privileged.api";
    private static final int REQ = 7311;
    private static volatile boolean waiting = false;

    static boolean installed(Context c) {
        try { c.getPackageManager().getPackageInfo(PKG, 0); return true; } catch (Throwable t) { return false; }
    }

    static boolean running() {
        try { return Shizuku.pingBinder(); } catch (Throwable t) { return false; }
    }

    static boolean permitted() {
        try { return !Shizuku.isPreV11() && Shizuku.checkSelfPermission() == PackageManager.PERMISSION_GRANTED; } catch (Throwable t) { return false; }
    }

    /** يبدأ عملية الرفع، والنتيجة تصل للواجهة كحدث {type:'limit', ok, code} */
    public static void raise(Context c) {
        new Thread(() -> {
            String code = run(c);
            report(c, code);
        }, "rasael-limit").start();
    }

    private static String run(Context c) {
        if (SmsLimit.raiseIfPossible(c)) return "ok";
        if (!installed(c)) return "not_installed";
        if (!running()) return "not_running";
        if (!permitted()) {
            if (waiting) return "asking";
            try {
                waiting = true;
                Shizuku.addRequestPermissionResultListener(new Shizuku.OnRequestPermissionResultListener() {
                    @Override public void onRequestPermissionResult(int requestCode, int grantResult) {
                        if (requestCode != REQ) return;
                        waiting = false;
                        try { Shizuku.removeRequestPermissionResultListener(this); } catch (Throwable ignored) {}
                        if (grantResult == PackageManager.PERMISSION_GRANTED) raise(c);
                        else report(c, "denied");
                    }
                });
                Shizuku.requestPermission(REQ);
                return "asking";
            } catch (Throwable t) { waiting = false; return "error"; }
        }
        // صلاحية دائمة للتطبيق: بعدها لا يحتاج Shizuku أبدًا
        exec(new String[]{"pm", "grant", c.getPackageName(), "android.permission.WRITE_SECURE_SETTINGS"});
        if (SmsLimit.raiseIfPossible(c)) return "ok";
        // بديل: رفع الحد مباشرة
        exec(new String[]{"settings", "put", "global", SmsLimit.KEY_MAX, String.valueOf(SmsLimit.RAISED)});
        return SmsLimit.max(c) >= SmsLimit.RAISED ? "ok" : "error";
    }

    /** تشغيل أمر بصلاحية shell عبر Shizuku */
    private static void exec(String[] cmd) {
        try {
            Method m = Shizuku.class.getDeclaredMethod("newProcess", String[].class, String[].class, String.class);
            m.setAccessible(true);
            Process p = (Process) m.invoke(null, cmd, null, null);
            if (p == null) return;
            try (InputStream in = p.getInputStream(); InputStream er = p.getErrorStream()) {
                byte[] b = new byte[512]; while (in.read(b) > 0) {} while (er.read(b) > 0) {}
            }
            p.waitFor();
        } catch (Throwable ignored) {}
    }

    private static void report(Context c, String code) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("type", "limit");
            ev.put("ok", "ok".equals(code));
            ev.put("code", code);
            ev.put("info", SmsLimit.info(c));
            MainActivity.dispatch(ev.toString());
        } catch (Exception ignored) {}
    }

    public static JSONObject status(Context c) {
        JSONObject o = SmsLimit.info(c);
        try {
            o.put("shizukuInstalled", installed(c));
            o.put("shizukuRunning", running());
        } catch (Exception ignored) {}
        return o;
    }
}
