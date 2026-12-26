package ps.rasael.sms;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/** جسر JavaScript باسم AndroidSMS */
public class SmsBridge {
    private final MainActivity act;

    public SmsBridge(MainActivity act) { this.act = act; }

    private static String ok() { return "{\"ok\":true}"; }
    private static String err(String m) {
        try { return new JSONObject().put("ok", false).put("error", m).toString(); } catch (Exception e) { return "{\"ok\":false}"; }
    }

    @JavascriptInterface
    public String isReady() {
        JSONObject o = new JSONObject();
        try {
            o.put("sms", SimHelper.has(act, Manifest.permission.SEND_SMS));
            o.put("phone", SimHelper.has(act, Manifest.permission.READ_PHONE_STATE));
            o.put("numbers", Build.VERSION.SDK_INT < 26 || SimHelper.has(act, Manifest.permission.READ_PHONE_NUMBERS));
            o.put("notif", NotificationManagerCompat.from(act).areNotificationsEnabled());
            PowerManager pm = (PowerManager) act.getSystemService(android.content.Context.POWER_SERVICE);
            o.put("battery", Build.VERSION.SDK_INT < 23 || pm.isIgnoringBatteryOptimizations(act.getPackageName()));
            o.put("sims", SimHelper.sims(act).length());
        } catch (Exception ignored) {}
        return o.toString();
    }

    @JavascriptInterface
    public void requestPermissions() { act.runOnUiThread(act::requestAllPermissions); }

    @JavascriptInterface
    public String getSims() { return SimHelper.sims(act).toString(); }

    @JavascriptInterface
    public String startCampaign(String cid, String itemsJson, String subIdsJson, int delayMs) {
        try {
            if ("running".equals(SmsService.state) && SmsService.cid != null && !SmsService.cid.equals(cid)) {
                return err("توجد حملة أخرى قيد الإرسال — أوقفها أولًا");
            }
            JSONArray items = new JSONArray(itemsJson);
            if (items.length() == 0) return err("لا توجد رسائل");
            CampaignStore.saveItems(act, cid, itemsJson);
            JSONObject st = new JSONObject();
            st.put("cid", cid);
            st.put("pos", 0);
            st.put("total", items.length());
            st.put("state", "running");
            st.put("delayMs", Math.max(0, delayMs));
            st.put("subIds", new JSONArray(subIdsJson == null || subIdsJson.isEmpty() ? "[]" : subIdsJson));
            st.put("fresh", true);
            CampaignStore.saveActive(act, st);
            SmsService.command(act, SmsService.ACTION_START);
            return ok();
        } catch (Exception e) {
            return err(String.valueOf(e.getMessage()));
        }
    }

    @JavascriptInterface public void pause() { SmsService.command(act, SmsService.ACTION_PAUSE); }
    @JavascriptInterface public void resume() { SmsService.command(act, SmsService.ACTION_RESUME); }
    @JavascriptInterface public void cancel() { SmsService.command(act, SmsService.ACTION_CANCEL); }

    @JavascriptInterface
    public String state() {
        if (SmsService.cid == null) {
            JSONObject a = CampaignStore.loadActive(act);
            if (a != null) {
                JSONObject o = new JSONObject();
                try {
                    o.put("cid", a.optString("cid"));
                    String st = a.optString("state", "idle");
                    // حملة "قيد الإرسال" بدون خدمة شغالة → ستُستأنف عند فتح الخدمة
                    o.put("state", st);
                    o.put("pos", a.optInt("pos"));
                    o.put("total", a.optInt("total"));
                } catch (Exception ignored) {}
                return o.toString();
            }
        }
        return SmsService.stateJson().toString();
    }

    @JavascriptInterface
    public String sendTest(String phone, String text, int subId) {
        new Thread(() -> SmsService.sendSms(act, "test", 0, 0, phone, text, subId, SimHelper.slotOf(act, subId))).start();
        return ok();
    }

    @JavascriptInterface
    public String readLog(String cid, int offset) { return CampaignStore.read(act, cid, Math.max(0, offset)).toString(); }

    /** يحفظ في مجلد Downloads عبر MediaStore ويعيد المسار */
    @JavascriptInterface
    public String saveFile(String base64, String name, String mime) {
        try {
            byte[] data = Base64.decode(base64, Base64.DEFAULT);
            String safe = name.replaceAll("[\\\\/:*?\"<>|]", "-");
            if (Build.VERSION.SDK_INT >= 29) {
                ContentResolver cr = act.getContentResolver();
                ContentValues v = new ContentValues();
                v.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                v.put(MediaStore.Downloads.MIME_TYPE, mime);
                v.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Rasael");
                v.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
                if (uri == null) throw new IllegalStateException("MediaStore insert failed");
                try (OutputStream os = cr.openOutputStream(uri)) { os.write(data); }
                v.clear();
                v.put(MediaStore.Downloads.IS_PENDING, 0);
                cr.update(uri, v, null, null);
                return "Download/Rasael/" + safe;
            } else {
                File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), "Rasael");
                if (!dir.exists()) dir.mkdirs();
                File f = new File(dir, safe);
                try (FileOutputStream os = new FileOutputStream(f)) { os.write(data); }
                return f.getAbsolutePath();
            }
        } catch (Exception e) {
            return "خطأ: " + e.getMessage();
        }
    }

    @JavascriptInterface
    public String appVersion() {
        try {
            return act.getPackageManager().getPackageInfo(act.getPackageName(), 0).versionName;
        } catch (Exception e) { return "1.0"; }
    }

    @JavascriptInterface
    public void setStatusBar(String mode) { act.runOnUiThread(() -> act.applyStatusBar("dark".equals(mode))); }

    @JavascriptInterface
    public void openExternal(String url) {
        act.runOnUiThread(() -> {
            try { act.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) {}
        });
    }

    /** فتح إعداد تعطيل توفير البطارية للتطبيق */
    @JavascriptInterface
    public void openBatterySettings() {
        act.runOnUiThread(() -> {
            try {
                Intent i = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + act.getPackageName()));
                act.startActivity(i);
            } catch (Exception e) {
                try { act.startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)); } catch (Exception ignored) {}
            }
        });
    }

    /* ───────── الجدولة ───────── */
    @JavascriptInterface
    public String scheduleCampaign(String cid, String itemsJson, String subIdsJson, int delayMs, double atMs) {
        try {
            if (new JSONArray(itemsJson).length() == 0) return err("لا توجد رسائل");
            if ((long) atMs < System.currentTimeMillis() - 60000) return err("الوقت المحدد مضى");
            Scheduler.schedule(act, cid, itemsJson, new JSONArray(subIdsJson == null || subIdsJson.isEmpty() ? "[]" : subIdsJson), delayMs, (long) atMs);
            return ok();
        } catch (Exception e) { return err(String.valueOf(e.getMessage())); }
    }

    @JavascriptInterface public String cancelSchedule(String cid) { return Scheduler.cancel(act, cid) ? ok() : err("الحملة غير مجدولة"); }

    @JavascriptInterface
    public String startScheduledNow(String cid) { String e = Scheduler.startNow(act, cid); return e == null ? ok() : err(e); }

    @JavascriptInterface public String scheduled() { return Scheduler.list(act).toString(); }

    /* ───────── التحديثات الداخلية ───────── */
    @JavascriptInterface public int bridgeApi() { return Updater.BRIDGE_API; }

    /** حد أندرويد للرسائل على هذا الجوال {max, periodMs, raised, canRaise} */
    @JavascriptInterface public String smsLimit() { SmsLimit.raiseIfPossible(act); return ShizukuHelper.status(act).toString(); }

    /** رفع الحد بلمسة عبر Shizuku؛ النتيجة حدث {type:'limit'} */
    @JavascriptInterface public void raiseLimit() { ShizukuHelper.raise(act); }

    @JavascriptInterface public String updateState() { return Updater.state(act).toString(); }

    @JavascriptInterface public void checkUpdate(boolean autoWeb) { Updater.check(act, autoWeb); }

    @JavascriptInterface
    public String applyWebUpdate() {
        if (!Updater.applyPending(act)) return err("لا يوجد تحديث جاهز");
        act.runOnUiThread(act::reloadForUpdate);
        return ok();
    }

    @JavascriptInterface public void installUpdate() { Updater.downloadAndInstallApk(act); }

    @JavascriptInterface
    public void openInstallPermission() {
        act.runOnUiThread(() -> { try { act.startActivity(Updater.installPermissionIntent(act)); } catch (Exception ignored) {} });
    }

    /** الواجهة أقلعت بنجاح بهذه النسخة */
    @JavascriptInterface public void webReady(int version) { Updater.confirmBoot(act, version); }
}
