package ps.rasael.sms;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** تخزين الحملات: عناصر الإرسال، حالة التقدم، وسجل الأحداث (سطر JSON لكل تغيير حالة) */
public final class CampaignStore {
    private static final Map<String, Integer> LINES = new HashMap<>();

    private CampaignStore() {}

    private static File dir(Context c) {
        File d = new File(c.getFilesDir(), "campaigns");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private static String safe(String cid) { return cid.replaceAll("[^A-Za-z0-9_-]", "_"); }

    public static File logFile(Context c, String cid) { return new File(dir(c), safe(cid) + ".log"); }

    /** يضيف سطرًا للسجل ويعيد عدد الأسطر بعده (يُستخدم كإزاحة للمزامنة) */
    public static synchronized int append(Context c, String cid, JSONObject ev) {
        File f = logFile(c, cid);
        Integer n = LINES.get(cid);
        if (n == null) n = countLines(f);
        try (Writer w = new OutputStreamWriter(new FileOutputStream(f, true), StandardCharsets.UTF_8)) {
            w.write(ev.toString());
            w.write('\n');
        } catch (Exception ignored) {}
        n = n + 1;
        LINES.put(cid, n);
        return n;
    }

    private static int countLines(File f) {
        if (!f.exists()) return 0;
        int n = 0;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            while (r.readLine() != null) n++;
        } catch (Exception ignored) {}
        return n;
    }

    /** قراءة السجل بدءًا من سطر معيّن (حتى 3000 سطر لكل استدعاء) */
    public static synchronized JSONObject read(Context c, String cid, int offset) {
        JSONObject out = new JSONObject();
        JSONArray events = new JSONArray();
        int line = 0;
        File f = logFile(c, cid);
        if (f.exists()) {
            try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
                String s;
                while ((s = r.readLine()) != null) {
                    if (line >= offset) {
                        if (events.length() >= 3000) break;
                        try { events.put(new JSONObject(s)); } catch (Exception ignored) {}
                    }
                    line++;
                }
            } catch (Exception ignored) {}
        }
        try {
            out.put("events", events);
            out.put("next", offset + events.length());
        } catch (Exception ignored) {}
        return out;
    }

    public static void writeJson(Context c, String name, String json) {
        File tmp = new File(dir(c), name + ".tmp");
        try (Writer w = new OutputStreamWriter(new FileOutputStream(tmp), StandardCharsets.UTF_8)) {
            w.write(json);
        } catch (Exception e) { return; }
        tmp.renameTo(new File(dir(c), name));
    }

    public static String readJson(Context c, String name) {
        File f = new File(dir(c), name);
        if (!f.exists()) return null;
        StringBuilder sb = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(new FileInputStream(f), StandardCharsets.UTF_8))) {
            char[] buf = new char[8192];
            int k;
            while ((k = r.read(buf)) > 0) sb.append(buf, 0, k);
        } catch (Exception e) { return null; }
        return sb.toString();
    }

    public static void saveItems(Context c, String cid, String itemsJson) { writeJson(c, safe(cid) + ".items.json", itemsJson); }
    public static String loadItems(Context c, String cid) { return readJson(c, safe(cid) + ".items.json"); }

    /** حالة الحملة النشطة: cid, pos, state, delayMs, subIds */
    public static void saveActive(Context c, JSONObject st) { writeJson(c, "active.json", st.toString()); }
    public static JSONObject loadActive(Context c) {
        String s = readJson(c, "active.json");
        if (s == null) return null;
        try { return new JSONObject(s); } catch (Exception e) { return null; }
    }
}
