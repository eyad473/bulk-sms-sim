package ps.rasael.sms;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

import org.json.JSONObject;

/** نتيجة تثبيت التحديث: طلب تأكيد المستخدم عند الحاجة، أو إبلاغ الواجهة بالخطأ */
public class InstallReceiver extends BroadcastReceiver {
    static final String ACTION = "ps.rasael.sms.INSTALL_RESULT";

    @Override
    @SuppressWarnings("deprecation")
    public void onReceive(Context c, Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirm != null) {
                confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                try { c.startActivity(confirm); } catch (Exception ignored) {}
            }
            Updater.event(c, "confirm", null);
            return;
        }
        if (status == PackageInstaller.STATUS_SUCCESS) { Updater.event(c, "installed", null); return; }
        String msg = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE);
        JSONObject o = new JSONObject();
        try {
            o.put("error", status == PackageInstaller.STATUS_FAILURE_ABORTED ? "أُلغي التثبيت"
                    : status == PackageInstaller.STATUS_FAILURE_CONFLICT ? "تعارض مع النسخة المثبتة (توقيع مختلف؟)"
                    : status == PackageInstaller.STATUS_FAILURE_STORAGE ? "لا توجد مساحة كافية"
                    : "تعذر التثبيت" + (msg != null ? ": " + msg : ""));
        } catch (Exception ignored) {}
        Updater.event(c, "error", o);
    }
}
