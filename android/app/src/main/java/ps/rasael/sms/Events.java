package ps.rasael.sms;

import android.content.Context;

import org.json.JSONObject;

/** كل تغيير حالة يُكتب في سجل الحملة ثم يُرسل فورًا للواجهة عبر window.__sms(event) */
public final class Events {
    private Events() {}

    public static void status(Context c, String cid, int i, int a, String st, String code, String err, int sub, int slot, int parts) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("type", "status");
            ev.put("cid", cid);
            ev.put("i", i);
            ev.put("a", a);
            ev.put("st", st);
            if (code != null) ev.put("code", code);
            if (err != null) ev.put("err", err);
            if (sub >= 0) ev.put("sim", sub);
            if (slot >= 0) ev.put("slot", slot);
            if (parts > 0) ev.put("parts", parts);
            ev.put("t", System.currentTimeMillis());
            emit(c, cid, ev);
        } catch (Exception ignored) {}
    }

    public static void campaign(Context c, String cid, String state, int pos, int total) {
        try {
            JSONObject ev = new JSONObject();
            ev.put("type", "campaign");
            ev.put("cid", cid);
            ev.put("state", state);
            ev.put("pos", pos);
            ev.put("total", total);
            ev.put("t", System.currentTimeMillis());
            emit(c, cid, ev);
        } catch (Exception ignored) {}
    }

    public static void emit(Context c, String cid, JSONObject ev) {
        try {
            if (!"test".equals(cid)) {
                int off = CampaignStore.append(c, cid, ev);
                ev.put("off", off);
            }
        } catch (Exception ignored) {}
        MainActivity.dispatch(ev.toString());
    }
}
