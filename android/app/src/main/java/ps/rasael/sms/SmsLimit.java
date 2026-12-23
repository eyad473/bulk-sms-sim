package ps.rasael.sms;

import android.content.ContentResolver;
import android.content.Context;
import android.content.pm.PackageManager;
import android.provider.Settings;

import org.json.JSONObject;

import java.util.ArrayDeque;

/**
 * حد أندرويد للرسائل: النظام يسمح لأي تطبيق (غير تطبيق الرسائل الافتراضي) بعدد محدد من أجزاء الرسائل
 * خلال فترة زمنية (عادة 30 جزءًا كل دقيقة)، وإن تجاوزه أوقف الإرسال وأظهر نافذة «يرسل عددًا كبيرًا من الرسائل».
 * هنا نقرأ الحد الفعلي من الجوال، ونوزّع الإرسال تلقائيًا تحته بهامش بسيط فلا تظهر النافذة ولا يتوقف الإرسال.
 * وإن مُنح التطبيق صلاحية WRITE_SECURE_SETTINGS (مرة واحدة عبر ADB) يرفع الحد بنفسه فيصير الإرسال بأقصى سرعة.
 */
public final class SmsLimit {
    private SmsLimit() {}

    static final String KEY_MAX = "sms_outgoing_check_max_count";
    static final String KEY_PERIOD = "sms_outgoing_check_interval_ms";
    static final int DEF_MAX = 30;
    static final long DEF_PERIOD = 60_000L;
    static final int RAISED = 100_000;

    public static int max(Context c) {
        try { return Math.max(1, Settings.Global.getInt(c.getContentResolver(), KEY_MAX, DEF_MAX)); } catch (Throwable t) { return DEF_MAX; }
    }

    public static long period(Context c) {
        try { return Math.max(1000L, Settings.Global.getLong(c.getContentResolver(), KEY_PERIOD, DEF_PERIOD)); } catch (Throwable t) { return DEF_PERIOD; }
    }

    public static boolean canRaise(Context c) {
        return c.checkSelfPermission("android.permission.WRITE_SECURE_SETTINGS") == PackageManager.PERMISSION_GRANTED;
    }

    /** يرفع حد النظام إن كانت الصلاحية ممنوحة. يرجع true إن صار الحد مرفوعًا */
    public static boolean raiseIfPossible(Context c) {
        if (max(c) >= RAISED) return true;
        if (!canRaise(c)) return false;
        try {
            ContentResolver cr = c.getContentResolver();
            Settings.Global.putInt(cr, KEY_MAX, RAISED);
            return true;
        } catch (Throwable t) { return false; }
    }

    public static JSONObject info(Context c) {
        JSONObject o = new JSONObject();
        try {
            int m = max(c);
            o.put("max", m);
            o.put("periodMs", period(c));
            o.put("raised", m >= RAISED);
            o.put("canRaise", canRaise(c));
        } catch (Exception ignored) {}
        return o;
    }

    /** موزّع الإرسال: نافذة زمنية منزلقة تعدّ الأجزاء المرسلة، ولا تسمح بتجاوز (الحد - هامش) */
    static final class Pacer {
        private final ArrayDeque<long[]> sent = new ArrayDeque<>(); // {وقت, أجزاء}
        private final Context c;
        private int allowed; private long window; private long lastRead = 0;
        private long lastAt = 0; private int lastParts = 0;
        Pacer(Context c) { this.c = c; refresh(); }

        private void refresh() {
            int m = max(c);
            allowed = m >= RAISED ? Integer.MAX_VALUE : Math.max(1, m - 2);
            window = period(c) + 1500; // هامش لاختلاف التوقيت بين التطبيق والنظام
            lastRead = System.currentTimeMillis();
        }

        /** الفاصل الثابت لكل جزء حتى يبقى الإرسال منتظمًا تحت الحد (بلا دفعات ثم توقف) */
        long gapPerPart() { return allowed == Integer.MAX_VALUE ? 0 : window / allowed; }

        /** متى يمكن إرسال رسالة بعدد الأجزاء هذا؟ (0 = الآن) */
        long readyAt(int parts) {
            long now = System.currentTimeMillis();
            if (now - lastRead > 30_000) refresh();
            if (allowed == Integer.MAX_VALUE) return 0;
            long steady = lastAt + gapPerPart() * lastParts;
            long w = windowReady(parts, now);
            long at = Math.max(steady, w);
            return at <= now ? 0 : at;
        }

        private long windowReady(int parts, long now) {
            while (!sent.isEmpty() && sent.peekFirst()[0] <= now - window) sent.pollFirst();
            int used = 0; for (long[] e : sent) used += (int) e[1];
            if (used + parts <= allowed) return 0;
            // ننتظر حتى يخرج من النافذة ما يكفي من الرسائل القديمة
            int need = used + parts - allowed;
            for (long[] e : sent) { need -= (int) e[1]; if (need <= 0) return e[0] + window; }
            return now + window;
        }

        void record(int parts) {
            lastAt = System.currentTimeMillis(); lastParts = Math.max(1, parts);
            sent.addLast(new long[]{lastAt, lastParts});
        }
    }
}
