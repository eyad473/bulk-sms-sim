package ps.rasael.sms;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * التحديثات الداخلية:
 * 1) تحديث الواجهة (web.zip) بدون إعادة تثبيت — موقّع بنفس مفتاح التطبيق ويُتحقق منه قبل التطبيق، مع رجوع تلقائي إن فشل الإقلاع.
 * 2) تحديث التطبيق (APK) من داخل التطبيق عبر PackageInstaller — يُتحقق من أن الملف موقّع بنفس مفتاح النسخة المثبتة.
 */
public final class Updater {
    /** نسخة واجهة الجسر الأصلي: تُرفع عند إضافة دوال جديدة في SmsBridge. تحديث الواجهة يتطلب جسرًا >= ما بُني عليه */
    public static final int BRIDGE_API = 3;
    static final String MANIFEST_URL = "https://github.com/eyad473/bulk-sms-sim/releases/latest/download/update.json";
    private static final String PREFS = "updater";
    private static final AtomicBoolean busy = new AtomicBoolean(false);
    private static volatile JSONObject lastManifest;
    private static volatile String lastError = "";
    private static volatile long lastCheck = 0;

    private Updater() {}

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    /* ───────── نسخ الواجهة ───────── */

    /** نسخة الواجهة المضمّنة داخل الـ APK (assets/www/version.json) */
    public static int embeddedWeb(Context c) {
        try (InputStream is = c.getAssets().open("www/version.json")) {
            return new JSONObject(new String(readAll(is), StandardCharsets.UTF_8)).optInt("web", 0);
        } catch (Exception e) { return 0; }
    }

    static File otaRoot(Context c) { return new File(c.getFilesDir(), "ota"); }

    /** مجلد الواجهة النشطة (تحديث داخلي) أو null لاستخدام المضمّنة */
    public static File activeDir(Context c) {
        SharedPreferences p = prefs(c);
        int v = p.getInt("active", 0);
        if (v <= embeddedWeb(c)) return null; // نسخة الـ APK أحدث أو مساوية
        if (badSet(c).contains(String.valueOf(v))) return null;
        File d = new File(otaRoot(c), String.valueOf(v));
        return new File(d, "index.html").exists() ? d : null;
    }

    public static int currentWeb(Context c) {
        File d = activeDir(c);
        return d != null ? Integer.parseInt(d.getName()) : embeddedWeb(c);
    }

    private static Set<String> badSet(Context c) { return new HashSet<>(prefs(c).getStringSet("bad", new HashSet<>())); }

    /** يُستدعى من الواجهة بعد إقلاع ناجح: تثبيت النسخة الجديدة نهائيًا */
    public static void confirmBoot(Context c, int version) {
        SharedPreferences p = prefs(c);
        if (p.getInt("probation", 0) == version) p.edit().remove("probation").putInt("lastGood", version).apply();
    }

    /** يُستدعى عند فتح التطبيق: إن بقيت نسخة "تحت التجربة" بدون تأكيد فهي معطوبة → رجوع */
    public static boolean rollbackIfUnconfirmed(Context c) {
        SharedPreferences p = prefs(c);
        int prob = p.getInt("probation", 0);
        if (prob == 0) return false;
        int tries = p.getInt("probationTries", 0);
        if (tries < 1) { p.edit().putInt("probationTries", tries + 1).apply(); return false; } // فرصة واحدة إضافية
        Set<String> bad = badSet(c);
        bad.add(String.valueOf(prob));
        p.edit().putStringSet("bad", bad).putInt("active", p.getInt("lastGood", 0)).remove("probation").remove("probationTries").apply();
        return true;
    }

    /** رجوع فوري عن نسخة لم تُقلع (تستدعيه الواجهة الأصلية بعد مهلة) */
    public static boolean rollbackNow(Context c, int version) {
        SharedPreferences p = prefs(c);
        if (p.getInt("probation", 0) != version) return false;
        Set<String> bad = badSet(c);
        bad.add(String.valueOf(version));
        p.edit().putStringSet("bad", bad).putInt("active", p.getInt("lastGood", 0)).remove("probation").remove("probationTries").apply();
        return true;
    }

    public static int probation(Context c) { return prefs(c).getInt("probation", 0); }

    /** تفعيل النسخة الجاهزة (تُستدعى عند ضغط "تحديث الآن") */
    public static boolean applyPending(Context c) {
        SharedPreferences p = prefs(c);
        int v = p.getInt("pending", 0);
        if (v == 0 || !new File(new File(otaRoot(c), String.valueOf(v)), "index.html").exists()) return false;
        p.edit().putInt("lastGood", currentWeb(c) > embeddedWeb(c) ? currentWeb(c) : 0)
                .putInt("active", v).putInt("probation", v).putInt("probationTries", 0).remove("pending").apply();
        cleanup(c, v);
        return true;
    }

    private static void cleanup(Context c, int keep) {
        File[] fs = otaRoot(c).listFiles();
        if (fs == null) return;
        int good = prefs(c).getInt("lastGood", 0);
        for (File f : fs) {
            String n = f.getName();
            if (n.equals(String.valueOf(keep)) || n.equals(String.valueOf(good))) continue;
            deleteTree(f);
        }
    }

    /* ───────── الحالة للواجهة ───────── */

    public static JSONObject state(Context c) {
        JSONObject o = new JSONObject();
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            o.put("versionName", pi.versionName);
            o.put("versionCode", Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode);
            o.put("bridge", BRIDGE_API);
            o.put("web", currentWeb(c));
            o.put("embeddedWeb", embeddedWeb(c));
            o.put("pending", prefs(c).getInt("pending", 0));
            o.put("busy", busy.get());
            o.put("lastCheck", lastCheck);
            o.put("error", lastError);
            o.put("canInstall", Build.VERSION.SDK_INT < 26 || c.getPackageManager().canRequestPackageInstalls());
            if (lastManifest != null) o.put("manifest", lastManifest);
            File apk = apkFile(c, lastManifest);
            o.put("apkReady", apk != null && apk.exists() && prefs(c).getBoolean("apkVerified:" + apk.getName(), false));
        } catch (Exception ignored) {}
        return o;
    }

    private static long versionCode(Context c) {
        try {
            PackageInfo pi = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) { return 0; }
    }

    /* ───────── الفحص والتنزيل ───────── */

    /** فحص التحديثات في الخلفية. autoWeb: تنزيل وتجهيز تحديث الواجهة تلقائيًا */
    public static void check(Context ctx, boolean autoWeb) {
        final Context c = ctx.getApplicationContext();
        if (!busy.compareAndSet(false, true)) return;
        new Thread(() -> {
            try {
                event(c, "checking", null);
                JSONObject m = new JSONObject(new String(get(MANIFEST_URL + "?t=" + System.currentTimeMillis(), 256 * 1024, null), StandardCharsets.UTF_8));
                lastManifest = m;
                lastCheck = System.currentTimeMillis();
                lastError = "";
                long code = m.optLong("versionCode", 0);
                JSONObject web = m.optJSONObject("web");
                boolean apkNewer = code > versionCode(c);
                int pending = prefs(c).getInt("pending", 0);
                if (web != null) {
                    int wv = web.optInt("version", 0);
                    int need = web.optInt("bridge", 99);
                    boolean newer = wv > currentWeb(c) && wv != pending && !badSet(c).contains(String.valueOf(wv));
                    if (newer && need <= BRIDGE_API && autoWeb) {
                        downloadWeb(c, web);
                        pending = prefs(c).getInt("pending", 0);
                    } else if (newer && need > BRIDGE_API) {
                        // الواجهة الجديدة تحتاج نسخة تطبيق أحدث
                        apkNewer = apkNewer || code > 0;
                    }
                }
                JSONObject ev = new JSONObject();
                ev.put("manifest", m);
                ev.put("webReady", pending > currentWeb(c) ? pending : 0);
                ev.put("apkNewer", apkNewer);
                event(c, "checked", ev);
            } catch (Exception e) {
                lastError = String.valueOf(e.getMessage());
                lastCheck = System.currentTimeMillis();
                JSONObject ev = new JSONObject();
                try { ev.put("error", lastError); } catch (Exception ignored) {}
                event(c, "error", ev);
            } finally {
                busy.set(false);
            }
        }, "rasael-update").start();
    }

    private static void downloadWeb(Context c, JSONObject web) throws Exception {
        int v = web.getInt("version");
        event(c, "web-downloading", new JSONObject().put("version", v));
        byte[] zip = get(web.getString("url"), 30 * 1024 * 1024, null);
        String sha = hex(MessageDigest.getInstance("SHA-256").digest(zip));
        if (!sha.equalsIgnoreCase(web.optString("sha256"))) throw new Exception("بصمة ملف التحديث غير مطابقة");
        if (!verifySignature(c, zip, Base64.decode(web.optString("sig"), Base64.DEFAULT))) throw new Exception("توقيع التحديث غير صالح — رُفض");
        File tmp = new File(otaRoot(c), v + ".tmp");
        deleteTree(tmp);
        unzip(zip, tmp);
        if (!new File(tmp, "index.html").exists()) { deleteTree(tmp); throw new Exception("حزمة التحديث ناقصة"); }
        File dst = new File(otaRoot(c), String.valueOf(v));
        deleteTree(dst);
        if (!tmp.renameTo(dst)) throw new Exception("تعذر تجهيز التحديث");
        prefs(c).edit().putInt("pending", v).apply();
        event(c, "web-ready", new JSONObject().put("version", v));
    }

    /** التحقق من توقيع الحزمة بالمفتاح العام لشهادة توقيع التطبيق نفسه */
    static boolean verifySignature(Context c, byte[] data, byte[] sig) {
        try {
            for (X509Certificate cert : ownCerts(c)) {
                java.security.Signature v = java.security.Signature.getInstance("SHA256withRSA");
                v.initVerify(cert.getPublicKey());
                v.update(data);
                if (v.verify(sig)) return true;
            }
        } catch (Exception ignored) {}
        return false;
    }

    @SuppressWarnings("deprecation")
    private static X509Certificate[] ownCerts(Context c) throws Exception {
        PackageManager pm = c.getPackageManager();
        Signature[] sigs;
        if (Build.VERSION.SDK_INT >= 28) {
            PackageInfo pi = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
            sigs = pi.signingInfo.hasMultipleSigners() ? pi.signingInfo.getApkContentsSigners() : pi.signingInfo.getSigningCertificateHistory();
        } else {
            sigs = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES).signatures;
        }
        CertificateFactory cf = CertificateFactory.getInstance("X.509");
        X509Certificate[] out = new X509Certificate[sigs.length];
        for (int i = 0; i < sigs.length; i++) out[i] = (X509Certificate) cf.generateCertificate(new ByteArrayInputStream(sigs[i].toByteArray()));
        return out;
    }

    /* ───────── تحديث التطبيق (APK) ───────── */

    private static File apkFile(Context c, JSONObject m) {
        if (m == null) return null;
        return new File(new File(c.getFilesDir(), "apk"), "rasael-" + m.optLong("versionCode") + ".apk");
    }

    public static void downloadAndInstallApk(Context ctx) {
        final Context c = ctx.getApplicationContext();
        if (lastManifest == null) { event(c, "error", obj("error", "افحص التحديثات أولًا")); return; }
        if (!busy.compareAndSet(false, true)) return;
        new Thread(() -> {
            try {
                JSONObject apk = lastManifest.getJSONObject("apk");
                File f = apkFile(c, lastManifest);
                boolean ok = f.exists() && prefs(c).getBoolean("apkVerified:" + f.getName(), false);
                if (!ok) {
                    File dir = f.getParentFile();
                    File[] old = dir != null ? dir.listFiles() : null;
                    if (old != null) for (File o : old) o.delete();
                    if (dir != null) dir.mkdirs();
                    final long size = apk.optLong("size", 0);
                    try (OutputStream os = new FileOutputStream(f)) {
                        stream(apk.getString("url"), os, 200L * 1024 * 1024, (done) -> {
                            JSONObject p = new JSONObject();
                            try { p.put("done", done); p.put("size", size); } catch (Exception ignored) {}
                            event(c, "apk-progress", p);
                        });
                    }
                    String sha = hex(sha256(f));
                    if (!sha.equalsIgnoreCase(apk.optString("sha256"))) { f.delete(); throw new Exception("بصمة ملف التطبيق غير مطابقة"); }
                    if (!sameSigner(c, f)) { f.delete(); throw new Exception("ملف التطبيق غير موقّع بمفتاحك — رُفض"); }
                    prefs(c).edit().putBoolean("apkVerified:" + f.getName(), true).apply();
                }
                event(c, "apk-ready", null);
                install(c, f);
            } catch (Exception e) {
                lastError = String.valueOf(e.getMessage());
                event(c, "error", obj("error", lastError));
            } finally {
                busy.set(false);
            }
        }, "rasael-apk").start();
    }

    @SuppressWarnings("deprecation")
    private static boolean sameSigner(Context c, File apk) {
        try {
            PackageManager pm = c.getPackageManager();
            int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
            PackageInfo pi = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
            if (pi == null || !c.getPackageName().equals(pi.packageName)) return false;
            Signature[] theirs = Build.VERSION.SDK_INT >= 28 ? (pi.signingInfo == null ? null : pi.signingInfo.getApkContentsSigners()) : pi.signatures;
            if (theirs == null || theirs.length == 0) return false;
            Set<String> mine = new HashSet<>();
            for (X509Certificate x : ownCerts(c)) mine.add(hex(MessageDigest.getInstance("SHA-256").digest(x.getEncoded())));
            CertificateFactory cf = CertificateFactory.getInstance("X.509");
            for (Signature s : theirs) {
                X509Certificate x = (X509Certificate) cf.generateCertificate(new ByteArrayInputStream(s.toByteArray()));
                if (!mine.contains(hex(MessageDigest.getInstance("SHA-256").digest(x.getEncoded())))) return false;
            }
            return true;
        } catch (Exception e) { return false; }
    }

    private static void install(Context c, File apk) throws Exception {
        if (Build.VERSION.SDK_INT >= 26 && !c.getPackageManager().canRequestPackageInstalls()) {
            event(c, "need-install-permission", null);
            return;
        }
        PackageInstaller pi = c.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(c.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int sid = pi.createSession(params);
        try (PackageInstaller.Session s = pi.openSession(sid)) {
            try (InputStream in = new FileInputStream(apk); OutputStream out = s.openWrite("rasael.apk", 0, apk.length())) {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                s.fsync(out);
            }
            Intent i = new Intent(c, InstallReceiver.class).setAction(InstallReceiver.ACTION).setPackage(c.getPackageName());
            int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            s.commit(PendingIntent.getBroadcast(c, 7100, i, f).getIntentSender());
        }
        event(c, "installing", null);
    }

    public static Intent installPermissionIntent(Context c) {
        if (Build.VERSION.SDK_INT >= 26) return new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + c.getPackageName()));
        return new Intent(Settings.ACTION_SECURITY_SETTINGS);
    }

    /* ───────── أدوات ───────── */

    static void event(Context c, String kind, JSONObject data) {
        try {
            JSONObject ev = data != null ? new JSONObject(data.toString()) : new JSONObject();
            ev.put("type", "update");
            ev.put("kind", kind);
            MainActivity.dispatch(ev.toString());
        } catch (Exception ignored) {}
    }

    private static JSONObject obj(String k, String v) {
        JSONObject o = new JSONObject();
        try { o.put(k, v); } catch (Exception ignored) {}
        return o;
    }

    interface Progress { void on(long done); }

    private static HttpURLConnection open(String url) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(15000);
        h.setReadTimeout(30000);
        h.setInstanceFollowRedirects(true);
        h.setRequestProperty("User-Agent", "Rasael-Updater");
        h.setRequestProperty("Cache-Control", "no-cache");
        int code = h.getResponseCode();
        // اتباع التحويلات يدويًا إن لزم (github → objects.githubusercontent)
        for (int hop = 0; hop < 5 && code >= 300 && code < 400; hop++) {
            String loc = h.getHeaderField("Location");
            h.disconnect();
            if (loc == null || !loc.startsWith("https://")) throw new Exception("تحويل غير آمن");
            h = (HttpURLConnection) new URL(loc).openConnection();
            h.setConnectTimeout(15000);
            h.setReadTimeout(30000);
            h.setRequestProperty("User-Agent", "Rasael-Updater");
            code = h.getResponseCode();
        }
        if (code != 200) { h.disconnect(); throw new Exception(code == 404 ? "لا يوجد إصدار منشور بعد" : "خطأ من الخادم (" + code + ")"); }
        return h;
    }

    private static byte[] get(String url, long max, Progress pr) throws Exception {
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        stream(url, bos, max, pr);
        return bos.toByteArray();
    }

    private static void stream(String url, OutputStream out, long max, Progress pr) throws Exception {
        if (!url.startsWith("https://")) throw new Exception("رابط غير آمن");
        HttpURLConnection h = open(url);
        try (InputStream in = h.getInputStream()) {
            byte[] buf = new byte[65536];
            long total = 0, lastReport = 0;
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > max) throw new Exception("الملف أكبر من المتوقع");
                out.write(buf, 0, n);
                if (pr != null && total - lastReport > 128 * 1024) { lastReport = total; pr.on(total); }
            }
            if (pr != null) pr.on(total);
        } finally { h.disconnect(); }
    }

    private static void unzip(byte[] zip, File dir) throws Exception {
        String root = dir.getCanonicalPath() + File.separator;
        dir.mkdirs();
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zip))) {
            ZipEntry e;
            byte[] buf = new byte[65536];
            while ((e = zis.getNextEntry()) != null) {
                File f = new File(dir, e.getName());
                if (!f.getCanonicalPath().startsWith(root)) throw new Exception("مسار غير آمن في الحزمة"); // حماية Zip Slip
                if (e.isDirectory()) { f.mkdirs(); continue; }
                File p = f.getParentFile();
                if (p != null) p.mkdirs();
                try (OutputStream os = new FileOutputStream(f)) { int n; while ((n = zis.read(buf)) > 0) os.write(buf, 0, n); }
            }
        }
    }

    private static byte[] sha256(File f) throws Exception {
        MessageDigest md = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(f)) { byte[] b = new byte[65536]; int n; while ((n = in.read(b)) > 0) md.update(b, 0, n); }
        return md.digest();
    }

    private static byte[] readAll(InputStream is) throws Exception {
        java.io.ByteArrayOutputStream bos = new java.io.ByteArrayOutputStream();
        byte[] b = new byte[8192]; int n;
        while ((n = is.read(b)) > 0) bos.write(b, 0, n);
        return bos.toByteArray();
    }

    static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format(java.util.Locale.ROOT, "%02x", x));
        return sb.toString();
    }

    static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

}
