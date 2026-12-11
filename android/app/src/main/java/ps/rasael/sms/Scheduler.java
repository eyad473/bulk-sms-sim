package ps.rasael.sms;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * جدولة الحملات: تبدأ الحملة تلقائيًا في الوقت المحدد (منبّه دقيق يعمل حتى والهاتف في وضع السكون).
 * إن كانت حملة أخرى قيد الإرسال وقتها، تنتظر وتبدأ بعد انتهائها.
 */
public class Scheduler extends BroadcastReceiver {
    static final String ACTION_FIRE = "ps.rasael.sms.SCHEDULE_FIRE";
    private static final String FILE = "scheduled.json";
    private static final Object LOCK = new Object();

    /* ───────── التخزين ───────── */
    static JSONArray list(Context c) {
        synchronized (LOCK) {
            try { String s = CampaignStore.readJson(c, FILE); return s == null ? new JSONArray() : new JSONArray(s); }
            catch (Exception e) { return new JSONArray(); }
        }
    }

    private static void save(Context c, JSONArray a) { synchronized (LOCK) { CampaignStore.writeJson(c, FILE, a.toString()); } }

    private static JSONObject find(JSONArray a, String cid) {
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && cid.equals(o.optString("cid"))) return o; }
        return null;
    }

    private static JSONArray without(JSONArray a, String cid) {
        JSONArray out = new JSONArray();
        for (int i = 0; i < a.length(); i++) { JSONObject o = a.optJSONObject(i); if (o != null && !cid.equals(o.optString("cid"))) out.put(o); }
        return out;
    }

    /* ───────── الواجهة العامة ───────── */
    public static void schedule(Context c, String cid, String itemsJson, JSONArray subIds, long delayMs, long at) throws Exception {
        CampaignStore.saveItems(c, cid, itemsJson);
        JSONObject e = new JSONObject();
        e.put("cid", cid);
        e.put("at", at);
        e.put("subIds", subIds);
        e.put("delayMs", Math.max(1000, delayMs));
        e.put("total", new JSONArray(itemsJson).length());
        JSONArray a = without(list(c), cid);
        a.put(e);
        save(c, a);
        arm(c, cid, at);
        Events.campaign(c, cid, "scheduled", 0, e.optInt("total"));
    }

    public static boolean cancel(Context c, String cid) {
        JSONArray a = list(c);
        if (find(a, cid) == null) return false;
        save(c, without(a, cid));
        disarm(c, cid);
        Events.campaign(c, cid, "cancelled", 0, 0);
        return true;
    }

    /** بدء حملة مجدولة الآن. يعيد رسالة خطأ أو null */
    public static String startNow(Context c, String cid) {
        JSONArray a = list(c);
        JSONObject e = find(a, cid);
        if (e == null) return "الحملة غير مجدولة";
        if (SmsService.busyWithOther(cid)) return "توجد حملة أخرى قيد الإرسال — ستبدأ هذه بعد انتهائها";
        try {
            JSONObject st = new JSONObject();
            st.put("cid", cid);
            st.put("pos", 0);
            st.put("total", e.optInt("total"));
            st.put("state", "running");
            st.put("delayMs", e.optLong("delayMs", 6000));
            st.put("subIds", e.optJSONArray("subIds") == null ? new JSONArray() : e.getJSONArray("subIds"));
            st.put("fresh", true);
            CampaignStore.saveActive(c, st);
            save(c, without(list(c), cid));
            disarm(c, cid);
            SmsService.command(c, SmsService.ACTION_START);
            return null;
        } catch (Exception ex) {
            return String.valueOf(ex.getMessage());
        }
    }

    /** بدء أقدم حملة مجدولة فات موعدها (بعد انتهاء حملة كانت تشغل الشرائح) */
    static void kickOverdue(Context c) {
        JSONArray a = list(c);
        JSONObject best = null;
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null && o.optLong("at") <= System.currentTimeMillis() && (best == null || o.optLong("at") < best.optLong("at"))) best = o;
        }
        if (best != null) startNow(c, best.optString("cid"));
    }

    /** بعد إعادة تشغيل الهاتف: إعادة ضبط كل المنبّهات */
    static void rearmAll(Context c) {
        JSONArray a = list(c);
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null) arm(c, o.optString("cid"), Math.max(System.currentTimeMillis() + 15000, o.optLong("at")));
        }
    }

    @Override
    public void onReceive(Context c, Intent intent) {
        if (!ACTION_FIRE.equals(intent.getAction())) return;
        String cid = intent.getStringExtra("cid");
        if (cid == null || find(list(c), cid) == null) return;
        String err = startNow(c, cid);
        if (err != null) arm(c, cid, System.currentTimeMillis() + 2 * 60 * 1000L); // حملة أخرى شغالة: أعد المحاولة بعد دقيقتين
    }

    /* ───────── المنبّهات ───────── */
    private static PendingIntent pi(Context c, String cid) {
        Intent i = new Intent(c, Scheduler.class).setAction(ACTION_FIRE).setPackage(c.getPackageName()).putExtra("cid", cid);
        i.setData(android.net.Uri.parse("rasael://schedule/" + cid));
        int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(c, cid.hashCode(), i, f);
    }

    private static void arm(Context c, String cid, long at) {
        try {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            boolean exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
            if (exact && Build.VERSION.SDK_INT >= 23) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(c, cid));
            else if (Build.VERSION.SDK_INT >= 23) am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi(c, cid));
            else am.setExact(AlarmManager.RTC_WAKEUP, at, pi(c, cid));
        } catch (Throwable ignored) {}
    }

    private static void disarm(Context c, String cid) {
        try { ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(pi(c, cid)); } catch (Throwable ignored) {}
    }
}
