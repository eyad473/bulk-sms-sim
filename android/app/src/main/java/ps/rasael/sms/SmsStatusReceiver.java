package ps.rasael.sms;

import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.telephony.SmsMessage;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;

/** يستقبل نتائج SENT و DELIVERED لكل جزء، ويحسب الحالة النهائية بعد اكتمال كل الأجزاء */
public class SmsStatusReceiver extends BroadcastReceiver {
    public static final String ACTION_SENT = "ps.rasael.sms.SENT";
    public static final String ACTION_DELIVERED = "ps.rasael.sms.DELIVERED";

    public static final class Track {
        public final String cid; public final int i, a, parts, sub, slot;
        public int sentOk, sentFail, delOk, delFail;
        public String failCode;
        public boolean sentFinal, delFinal;
        public final CountDownLatch latch = new CountDownLatch(1);
        public Track(String cid, int i, int a, int parts, int sub, int slot) { this.cid = cid; this.i = i; this.a = a; this.parts = parts; this.sub = sub; this.slot = slot; }
    }

    public static final ConcurrentHashMap<String, Track> TRACKS = new ConcurrentHashMap<>();
    public static String key(String cid, int i, int a) { return cid + "|" + i + "|" + a; }

    public static Track track(String cid, int i, int a, int parts, int sub, int slot) {
        return TRACKS.computeIfAbsent(key(cid, i, a), k -> new Track(cid, i, a, parts, sub, slot));
    }

    @Override
    public void onReceive(Context ctx, Intent in) {
        String cid = in.getStringExtra("cid");
        if (cid == null) return;
        int i = in.getIntExtra("i", 0), a = in.getIntExtra("a", 0), parts = Math.max(1, in.getIntExtra("parts", 1));
        int sub = in.getIntExtra("sub", -1), slot = in.getIntExtra("slot", -1);
        Track t = track(cid, i, a, parts, sub, slot);
        int rc = getResultCode();
        synchronized (t) {
            if (ACTION_SENT.equals(in.getAction())) {
                if (t.sentFinal) return;
                if (rc == Activity.RESULT_OK) t.sentOk++;
                else {
                    t.sentFail++;
                    if (t.failCode == null) {
                        int ec = rc;
                        t.failCode = SimHelper.errorName(ec);
                    }
                }
                if (t.sentOk + t.sentFail >= t.parts) {
                    t.sentFinal = true;
                    if (t.sentFail > 0) {
                        Events.status(ctx, cid, i, a, "failed", t.failCode, SimHelper.errorText(t.failCode), sub, slot, parts);
                        SmsService.onResult(cid, false);
                    } else {
                        Events.status(ctx, cid, i, a, "sent", null, null, sub, slot, parts);
                        SmsService.onResult(cid, true);
                    }
                    t.latch.countDown();
                }
            } else if (ACTION_DELIVERED.equals(in.getAction())) {
                if (t.delFinal) return;
                boolean ok = rc == Activity.RESULT_OK;
                byte[] pdu = in.getByteArrayExtra("pdu");
                if (pdu != null) {
                    try {
                        SmsMessage m = Build.VERSION.SDK_INT >= 23 ? SmsMessage.createFromPdu(pdu, in.getStringExtra("format")) : SmsMessage.createFromPdu(pdu);
                        if (m != null) { int s = m.getStatus(); ok = s < 0x20 || s == -1; }
                    } catch (Throwable ignored) {}
                }
                if (ok) t.delOk++; else t.delFail++;
                if (t.delOk + t.delFail >= t.parts) {
                    t.delFinal = true;
                    if (t.delFail == 0) Events.status(ctx, cid, i, a, "delivered", null, null, sub, slot, parts);
                    TRACKS.remove(key(cid, i, a));
                }
            }
        }
    }
}
