package ps.rasael.sms;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.SystemClock;

import org.json.JSONObject;

/**
 * حارس الإرسال في الخلفية:
 * - منبّه دوري كل دقيقتين أثناء الحملة: إن قتل النظام (أو برنامج توفير الطاقة لدى الشركة المصنعة) الخدمة، يعيد تشغيلها من آخر رسالة.
 * - بعد إعادة تشغيل الهاتف أو تحديث التطبيق: يكمل الحملة الجارية تلقائيًا.
 */
public class Watchdog extends BroadcastReceiver {
    static final String ACTION_TICK = "ps.rasael.sms.WATCHDOG";
    private static final long INTERVAL = 2 * 60 * 1000L;

    @Override
    public void onReceive(Context c, Intent intent) {
        String a = intent != null ? intent.getAction() : null;
        if (!ACTION_TICK.equals(a)) Scheduler.rearmAll(c); // إعادة تشغيل الهاتف أو تحديث التطبيق: أعد ضبط الحملات المجدولة
        JSONObject act = CampaignStore.loadActive(c);
        boolean running = act != null && "running".equals(act.optString("state"));
        if (!running) { cancel(c); return; }
        if (ACTION_TICK.equals(a) || Intent.ACTION_BOOT_COMPLETED.equals(a)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a) || "android.intent.action.QUICKBOOT_POWERON".equals(a)
                || Intent.ACTION_LOCKED_BOOT_COMPLETED.equals(a)) {
            if (!SmsService.isAlive()) {
                try {
                    SmsService.command(c, SmsService.ACTION_RESUME);
                } catch (Throwable ignored) {
                    // النظام منع التشغيل من الخلفية الآن — سنحاول في الدورة القادمة
                }
            }
            schedule(c, INTERVAL);
        }
    }

    private static PendingIntent pi(Context c) {
        Intent i = new Intent(c, Watchdog.class).setAction(ACTION_TICK).setPackage(c.getPackageName());
        int f = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 23 ? PendingIntent.FLAG_IMMUTABLE : 0);
        return PendingIntent.getBroadcast(c, 9001, i, f);
    }

    static void schedule(Context c, long delay) {
        try {
            AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
            long at = SystemClock.elapsedRealtime() + delay;
            // المنبّه الدقيق مسموح له بتشغيل خدمة أمامية من الخلفية (أندرويد 12+)
            boolean exact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
            if (Build.VERSION.SDK_INT >= 23) {
                if (exact) am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi(c));
                else am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi(c));
            } else am.setExact(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi(c));
        } catch (Throwable ignored) {}
    }

    static void start(Context c) { schedule(c, INTERVAL); }

    static void cancel(Context c) {
        try { ((AlarmManager) c.getSystemService(Context.ALARM_SERVICE)).cancel(pi(c)); } catch (Throwable ignored) {}
    }
}
