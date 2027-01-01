package ps.rasael.sms;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.telephony.SmsManager;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Random;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * خدمة الإرسال الأمامية (dataSync) مع Partial WakeLock.
 * تكمل الإرسال حتى لو خرج المستخدم من التطبيق أو أُطفئت الشاشة.
 */
public class SmsService extends Service {
    public static final String ACTION_START = "start";
    public static final String ACTION_PAUSE = "pause";
    public static final String ACTION_RESUME = "resume";
    public static final String ACTION_CANCEL = "cancel";
    private static final int NOTIF_ID = 7001;

    private static final AtomicInteger REQ = new AtomicInteger((int) (System.currentTimeMillis() & 0xFFFFF));
    private static final Object LOCK = new Object();

    // حالة مشتركة يقرأها الجسر
    public static volatile String cid = null;
    public static volatile String state = "idle"; // running | paused | cancelled | done | idle
    public static volatile int pos = 0, total = 0;
    public static volatile int okCount = 0, failCount = 0;
    private static volatile SmsService instance;

    private Thread worker;
    private PowerManager.WakeLock wakeLock;
    private JSONArray items;
    private JSONArray subIds;
    private long delayMs = 6000;
    private final Random rnd = new Random();
    /** رسائل سُلّمت لنظام الهاتف ولم يصل تأكيد الشبكة لها بعد. لا ننتظر التأكيدات (نظام الهاتف يصفّ الرسائل ويرسلها بنفسه)،
     *  فالسرعة يحددها الفاصل الذي اختاره المستخدم فقط. الحد هنا للأمان فقط حتى لا يتكدس طابور المودم بلا نهاية */
    private static final int MAX_INFLIGHT = 12;
    private long lastPersist = 0;
    private SmsLimit.Pacer pacer;
    private long paceUntil = 0;
    private final java.util.ArrayDeque<SmsStatusReceiver.Track> inflight = new java.util.ArrayDeque<>();

    /** هل توجد حملة أخرى (غير cid) قيد الإرسال أو متوقفة مؤقتًا؟ */
    public static boolean busyWithOther(String other) {
        return isAlive() && cid != null && !cid.equals(other) && ("running".equals(state) || "paused".equals(state));
    }

    /** هل الخدمة تعمل فعليًا (والخيط يرسل)؟ يستخدمه الحارس */
    public static boolean isAlive() {
        SmsService s = instance;
        return s != null && s.worker != null && s.worker.isAlive();
    }

    /** آخر النتائج (true = نجح) لضبط السرعة تلقائيًا */
    private static final java.util.ArrayDeque<Boolean> RECENT = new java.util.ArrayDeque<>();
    /** مستوى التهدئة: 0 = السرعة المختارة، 1..3 = أبطأ مؤقتًا لأن الشبكة بدأت ترفض */
    static volatile int backoff = 0;
    private static int okStreak = 0;

    public static void onResult(String c, boolean ok) {
        if (c == null || !c.equals(cid)) return;
        if (ok) okCount++; else failCount++;
        synchronized (RECENT) {
            RECENT.addLast(ok); while (RECENT.size() > 8) RECENT.pollFirst();
            int fails = 0; for (Boolean b : RECENT) if (!b) fails++;
            if (!ok && fails >= 3 && backoff < 3) { backoff++; RECENT.clear(); okStreak = 0; }
            if (ok && ++okStreak >= 15 && backoff > 0) { backoff--; okStreak = 0; }
        }
        SmsService s = instance;
        if (s != null) s.updateNotification();
    }

    public static JSONObject stateJson() {
        JSONObject o = new JSONObject();
        try {
            o.put("cid", cid == null ? JSONObject.NULL : cid);
            o.put("state", state);
            o.put("pos", pos);
            o.put("total", total);
            o.put("ok", okCount);
            o.put("fail", failCount);
        } catch (Exception ignored) {}
        return o;
    }

    public static void command(Context c, String action) {
        Intent i = new Intent(c, SmsService.class).setAction(action);
        if (ACTION_START.equals(action)) ContextCompat.startForegroundService(c, i);
        else if (instance != null) c.startService(i);
        else if (ACTION_CANCEL.equals(action) || ACTION_PAUSE.equals(action)) {
            // الخدمة غير شغالة: حدّث الحالة المخزنة فقط
            JSONObject act = CampaignStore.loadActive(c);
            if (act != null) {
                try {
                    String st = ACTION_CANCEL.equals(action) ? "cancelled" : "paused";
                    act.put("state", st);
                    CampaignStore.saveActive(c, act);
                    Events.campaign(c, act.getString("cid"), st, act.optInt("pos"), act.optInt("total"));
                } catch (Exception ignored) {}
            }
        } else if (ACTION_RESUME.equals(action)) {
            ContextCompat.startForegroundService(c, new Intent(c, SmsService.class).setAction(ACTION_RESUME));
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (action == null) action = "restore"; // إعادة تشغيل بعد قتل العملية (START_STICKY) — يكمل من آخر موضع

        switch (action) {
            case ACTION_PAUSE:
                setState("paused");
                updateNotification();
                return START_STICKY;
            case ACTION_CANCEL:
                Watchdog.cancel(this);
                setState("cancelled");
                synchronized (LOCK) { LOCK.notifyAll(); }
                if (worker == null || !worker.isAlive()) finish();
                return START_NOT_STICKY;
            case ACTION_RESUME:
            case ACTION_START:
            default:
                if (!load()) { stopSelf(); return START_NOT_STICKY; }
                goForeground();
                if (ACTION_RESUME.equals(action) || ACTION_START.equals(action)) {
                    if (!"running".equals(state)) setState("running");
                    synchronized (LOCK) { LOCK.notifyAll(); }
                }
                if (worker == null || !worker.isAlive()) {
                    worker = new Thread(this::loop, "rasael-sender");
                    worker.start();
                }
                Watchdog.start(this);
                return START_STICKY;
        }
    }

    /** تحميل الحملة النشطة من التخزين */
    private boolean load() {
        JSONObject act = CampaignStore.loadActive(this);
        if (act == null) return false;
        try {
            String c = act.getString("cid");
            String st = act.optString("state", "running");
            if ("done".equals(st) || "cancelled".equals(st)) return false;
            if (worker != null && worker.isAlive() && c.equals(cid)) return true;
            String it = CampaignStore.loadItems(this, c);
            if (it == null) return false;
            items = new JSONArray(it);
            subIds = act.optJSONArray("subIds");
            if (subIds == null) subIds = new JSONArray();
            delayMs = act.optLong("delayMs", 6000);
            cid = c;
            pos = act.optInt("pos", 0);
            total = items.length();
            boolean fresh = act.optBoolean("fresh", false);
            if (fresh) { okCount = 0; failCount = 0; backoff = 0; act.put("fresh", false); CampaignStore.saveActive(this, act); }
            state = st;
            // بداية جديدة (فورية أو مجدولة): نسجّل حدث "قيد الإرسال" ليصل للواجهة حتى لو كانت مغلقة
            if (fresh) Events.campaign(this, cid, st, pos, total);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void setState(String st) {
        state = st;
        persist();
        if (cid != null) Events.campaign(this, cid, st, pos, total);
    }

    private void persist() {
        JSONObject act = CampaignStore.loadActive(this);
        if (act == null || cid == null) return;
        try {
            act.put("pos", pos);
            act.put("state", state);
            act.put("total", total);
            CampaignStore.saveActive(this, act);
        } catch (Exception ignored) {}
    }

    private void goForeground() {
        Notification n = buildNotification();
        // أندرويد 14+: نوع specialUse بلا حد زمني (dataSync محدود بـ 6 ساعات يوميًا في أندرويد 15)
        if (Build.VERSION.SDK_INT >= 34) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        else startForeground(NOTIF_ID, n);
        if (wakeLock == null) {
            PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rasael:sender");
            wakeLock.setReferenceCounted(false);
        }
        keepAwake();
    }

    /** تجديد قفل المعالج: يُستدعى قبل كل رسالة حتى لا تنتهي مهلته في الحملات الطويلة */
    private void keepAwake() {
        try { if (wakeLock != null) wakeLock.acquire(TimeUnit.MINUTES.toMillis(30)); } catch (Throwable ignored) {}
    }

    private void loop() {
        while (true) {
            // انتظار أثناء الإيقاف المؤقت
            synchronized (LOCK) {
                while ("paused".equals(state)) {
                    try { LOCK.wait(1000); } catch (InterruptedException e) { return; }
                }
            }
            if ("cancelled".equals(state)) break;
            if (pos >= total) break;
            keepAwake();
            JSONObject item = items.optJSONObject(pos);
            if (item != null && !paceFor(item)) break;
            long started = System.currentTimeMillis();
            if (item != null) {
                SmsStatusReceiver.Track t = sendOne(item, pos);
                if (t != null) inflight.add(t);
            }
            pos++;
            // حفظ الموضع كل ثانية تقريبًا بدل كل رسالة (أخف وأسرع، والاستئناف بعد قتل التطبيق يبقى دقيقًا)
            long now = System.currentTimeMillis();
            if (now - lastPersist > 1000 || pos >= total) { persist(); lastPersist = now; }
            updateNotification();
            if (pos >= total) break;
            // الفاصل يُحسب من لحظة إرسال الرسالة (لا بعد وصول تأكيدها) مع تذبذب بسيط ±15% لحماية الشريحة
            long until = started + waitFor();
            synchronized (LOCK) {
                while (System.currentTimeMillis() < until && !"cancelled".equals(state)) {
                    try { LOCK.wait(Math.max(1, until - System.currentTimeMillis())); } catch (InterruptedException e) { return; }
                }
            }
            // لا ننتظر تأكيد الشبكة أبدًا: نرسل ونكمل، والنتائج تصل وحدها في الخلفية
            while (!inflight.isEmpty() && inflight.peek().latch.getCount() == 0) inflight.poll();
        }
        persist();
        // مهلة قصيرة فقط حتى تظهر نتائج آخر الرسائل في التقرير (لا تؤخر الإرسال نفسه)
        if (!"cancelled".equals(state)) awaitBriefly(8000);
        if ("cancelled".equals(state)) {
            Events.campaign(this, cid, "cancelled", pos, total);
        } else {
            state = "done";
            persist();
            Watchdog.cancel(this);
            Events.campaign(this, cid, "done", pos, total);
            notifyDone();
        }
        finish();
        // حملات مجدولة حان وقتها أثناء هذه الحملة: ابدأ التالية
        Scheduler.kickOverdue(getApplicationContext());
    }

    /** ينتظر إن لزم حتى لا نتجاوز حد أندرويد للرسائل (فلا تظهر نافذة السماح ولا يتوقف الإرسال). false = أُلغيت الحملة */
    private boolean paceFor(JSONObject item) {
        if (pacer == null) { SmsLimit.raiseIfPossible(this); pacer = new SmsLimit.Pacer(this); }
        int parts = 1;
        try {
            int sub = item.has("sub") ? item.optInt("sub") : pickSub(pos);
            parts = Math.max(1, SimHelper.manager(this, sub).divideMessage(item.optString("text")).size());
        } catch (Throwable ignored) {}
        while (true) {
            synchronized (LOCK) {
                while ("paused".equals(state)) {
                    try { LOCK.wait(1000); } catch (InterruptedException e) { return false; }
                }
            }
            if ("cancelled".equals(state)) return false;
            long at = pacer.readyAt(parts);
            if (at <= System.currentTimeMillis()) break;
            if (at - System.currentTimeMillis() > 2500 && at != paceUntil) {
                paceUntil = at;
                try {
                    JSONObject ev = new JSONObject();
                    ev.put("type", "pace"); ev.put("cid", cid); ev.put("until", at); ev.put("parts", parts);
                    ev.put("gap", pacer.gapPerPart());
                    MainActivity.dispatch(ev.toString());
                } catch (Exception ignored) {}
            }
            keepAwake();
            if (!sleepUntil(Math.min(at, System.currentTimeMillis() + 2000))) return false;
        }
        pacer.record(parts);
        return true;
    }

    private int pickSub(int k) {
        int n = subIds.length();
        if (n == 0) return -1;
        return subIds.optInt(k % n, -1);
    }

    /** الفاصل الفعلي: 0 = فوري (فقط بقدر ما تسمح الشبكة)، وإلا الفاصل مع تذبذب بسيط ±15%.
     *  وإن بدأت الشبكة ترفض الرسائل (فشل متكرر) نبطّئ تلقائيًا (2ث ← 4ث ← 8ث) ثم نعود للسرعة المختارة بعد نجاحات متتالية */
    private long waitFor() {
        long base = delayMs;
        if (base <= 0) return 0;
        long jitter = (long) (base * (rnd.nextDouble() * 0.3 - 0.15));
        return Math.max(300, base + jitter);
    }

    private boolean sleepUntil(long until) {
        synchronized (LOCK) {
            while (System.currentTimeMillis() < until && !"cancelled".equals(state)) {
                try { LOCK.wait(Math.max(1, until - System.currentTimeMillis())); } catch (InterruptedException e) { return false; }
            }
        }
        return !"cancelled".equals(state);
    }

    /** يعيد إرسال الرسائل التي فشلت في هذه الجولة مرة واحدة تلقائيًا */
    private void retryPass() {
        java.util.ArrayList<JSONObject> again = new java.util.ArrayList<>();
        for (int k = 0; k < items.length(); k++) {
            JSONObject it = items.optJSONObject(k);
            if (it == null) continue;
            int i = it.optInt("i", k), a = it.optInt("a", 0);
            SmsStatusReceiver.Track t = SmsStatusReceiver.TRACKS.get(SmsStatusReceiver.key(cid, i, a));
            if (t == null || t.sentFail == 0) continue;
            try {
                JSONObject c = new JSONObject(it.toString());
                c.put("i", i); c.put("a", a + 1); c.put("sub", t.sub);
                again.add(c);
            } catch (Exception ignored) {}
        }
        if (again.isEmpty()) return;
        retrying = again.size();
        updateNotification();
        // مهلة قصيرة لتستعيد الشبكة/المودم حالتها
        if (!sleepUntil(System.currentTimeMillis() + 5000)) return;
        for (JSONObject it : again) {
            synchronized (LOCK) {
                while ("paused".equals(state)) {
                    try { LOCK.wait(1000); } catch (InterruptedException e) { return; }
                }
            }
            if ("cancelled".equals(state)) return;
            keepAwake();
            if (!paceFor(it)) return;
            long started = System.currentTimeMillis();
            SmsStatusReceiver.Track t = sendOne(it, it.optInt("i"));
            if (t != null) inflight.add(t);
            retrying--;
            updateNotification();
            if (!sleepUntil(started + Math.max(waitFor(), 500))) return;
            awaitInflight(MAX_INFLIGHT - 1);
        }
        awaitInflight(0);
        retrying = 0;
    }
    private int retrying = 0;

    /** ينتظر نتائج ما تبقى بحد أقصى ms ثم يكمل مهما كان */
    private void awaitBriefly(long ms) {
        long end = System.currentTimeMillis() + ms;
        while (!inflight.isEmpty() && System.currentTimeMillis() < end) {
            SmsStatusReceiver.Track o = inflight.peek();
            try { if (!o.latch.await(Math.max(1, end - System.currentTimeMillis()), TimeUnit.MILLISECONDS)) break; } catch (InterruptedException e) { return; }
            inflight.poll();
        }
        inflight.clear();
    }

    private void awaitInflight(int keep) {
        while (inflight.size() > keep) {
            SmsStatusReceiver.Track o = inflight.peek();
            if (o.latch.getCount() > 0) {
                try { o.latch.await(20, TimeUnit.SECONDS); } catch (InterruptedException e) { return; }
            }
            inflight.poll();
        }
        // تنظيف ما اكتمل
        while (!inflight.isEmpty() && inflight.peek().latch.getCount() == 0) inflight.poll();
    }

    private SmsStatusReceiver.Track sendOne(JSONObject item, int k) {
        int i = item.optInt("i", k);
        int a = item.optInt("a", 0);
        String to = item.optString("to");
        String text = item.optString("text");
        int sub = item.has("sub") ? item.optInt("sub") : pickSub(k);
        int slot = SimHelper.slotOf(this, sub);
        return sendSms(this, cid, i, a, to, text, sub, slot);
    }

    /** إرسال رسالة (طويلة أو قصيرة) مع PendingIntent لكل جزء */
    public static SmsStatusReceiver.Track sendSms(Context c, String cid, int i, int a, String to, String text, int sub, int slot) {
        if (!SimHelper.has(c, android.Manifest.permission.SEND_SMS)) {
            Events.status(c, cid, i, a, "failed", "NO_PERMISSION", "No permission", sub, slot, 0);
            onResult(cid, false);
            return null;
        }
        try {
            SmsManager sm = SimHelper.manager(c, sub);
            ArrayList<String> parts = sm.divideMessage(text);
            int n = Math.max(1, parts.size());
            SmsStatusReceiver.Track t = SmsStatusReceiver.track(cid, i, a, n, sub, slot);
            Events.status(c, cid, i, a, "sending", null, null, sub, slot, n);
            ArrayList<PendingIntent> sent = new ArrayList<>(), del = new ArrayList<>();
            for (int p = 0; p < n; p++) {
                sent.add(pi(c, SmsStatusReceiver.ACTION_SENT, cid, i, a, p, n, sub, slot));
                del.add(pi(c, SmsStatusReceiver.ACTION_DELIVERED, cid, i, a, p, n, sub, slot));
            }
            if (n == 1) sm.sendTextMessage(to, null, text, sent.get(0), del.get(0));
            else sm.sendMultipartTextMessage(to, null, parts, sent, del);
            return t;
        } catch (Throwable e) {
            String code = e instanceof IllegalArgumentException ? "INVALID_ARGUMENTS" : e instanceof SecurityException ? "NO_PERMISSION" : "EXCEPTION";
            Events.status(c, cid, i, a, "failed", code, String.valueOf(e.getMessage()), sub, slot, 0);
            onResult(cid, false);
            return null;
        }
    }

    private static PendingIntent pi(Context c, String action, String cid, int i, int a, int part, int parts, int sub, int slot) {
        Intent in = new Intent(c, SmsStatusReceiver.class).setAction(action)
                .setData(Uri.parse("rasael://sms/" + cid + "/" + i + "/" + a + "/" + part + "/" + action.hashCode()))
                .putExtra("cid", cid).putExtra("i", i).putExtra("a", a).putExtra("part", part).putExtra("parts", parts)
                .putExtra("sub", sub).putExtra("slot", slot);
        in.setPackage(c.getPackageName());
        // نتائج الإرسال تصل فورًا عبر طابور البث الأمامي بدل الطابور الخلفي البطيء (قد يتأخر ثواني عندما يكون التطبيق بالخلفية)
        in.addFlags(Intent.FLAG_RECEIVER_FOREGROUND);
        int flags = PendingIntent.FLAG_ONE_SHOT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(c, REQ.incrementAndGet(), in, flags);
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int f = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
        PendingIntent content = PendingIntent.getActivity(this, 1, open, f | PendingIntent.FLAG_UPDATE_CURRENT);
        PendingIntent stop = PendingIntent.getService(this, 2, new Intent(this, SmsService.class).setAction(ACTION_CANCEL), f);
        boolean paused = "paused".equals(state);
        PendingIntent toggle = PendingIntent.getService(this, 3, new Intent(this, SmsService.class).setAction(paused ? ACTION_RESUME : ACTION_PAUSE), f | PendingIntent.FLAG_UPDATE_CURRENT);
        String title = paused ? "الإرسال متوقف مؤقتًا" : "جارٍ إرسال الرسائل";
        String text = retrying > 0 ? "إعادة إرسال الفاشل تلقائيًا · باقي " + retrying
                : "تم " + pos + " من " + total + (failCount > 0 ? " · فشل " + failCount : "");
        return new NotificationCompat.Builder(this, App.CH_SENDING)
                .setSmallIcon(R.drawable.ic_stat_sms)
                .setColor(0xFF0B6A60)
                .setContentTitle(title)
                .setContentText(text)
                .setSubText("رسائل")
                .setProgress(Math.max(1, total), pos, false)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setContentIntent(content)
                .addAction(0, paused ? "استئناف" : "إيقاف مؤقت", toggle)
                .addAction(0, "إيقاف", stop)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .build();
    }

    private long lastNotif = 0;
    void updateNotification() {
        long now = System.currentTimeMillis();
        if (now - lastNotif < 400 && pos < total) return;
        lastNotif = now;
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            nm.notify(NOTIF_ID, buildNotification());
        } catch (Throwable ignored) {}
    }

    private void notifyDone() {
        try {
            Intent open = new Intent(this, MainActivity.class);
            int f = Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0;
            Notification n = new NotificationCompat.Builder(this, App.CH_DONE)
                    .setSmallIcon(R.drawable.ic_stat_sms)
                    .setColor(0xFF0B6A60)
                    .setContentTitle("اكتملت الحملة")
                    .setContentText("أُرسلت " + okCount + " · فشلت " + failCount + " من " + total)
                    .setAutoCancel(true)
                    .setContentIntent(PendingIntent.getActivity(this, 4, open, f))
                    .build();
            ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NOTIF_ID + 1, n);
        } catch (Throwable ignored) {}
    }

    private void finish() {
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Throwable ignored) {}
        if (Build.VERSION.SDK_INT >= 24) stopForeground(STOP_FOREGROUND_REMOVE); else stopForeground(true);
        stopSelf();
    }

    /** المستخدم أغلق التطبيق من قائمة التطبيقات الأخيرة: بعض الشركات تقتل الخدمة معه، فنجهّز إعادة تشغيل سريعة */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if ("running".equals(state)) { persist(); Watchdog.schedule(this, 5000); }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        instance = null;
        if ("running".equals(state)) { persist(); Watchdog.schedule(this, 10000); }
        try { if (wakeLock != null && wakeLock.isHeld()) wakeLock.release(); } catch (Throwable ignored) {}
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
