package ps.rasael.sms;

import android.app.Application;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.os.Build;

public class App extends Application {
    public static final String CH_SENDING = "sending";
    public static final String CH_DONE = "done";

    @Override
    public void onCreate() {
        super.onCreate();
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = getSystemService(NotificationManager.class);
            NotificationChannel a = new NotificationChannel(CH_SENDING, getString(R.string.channel_sending), NotificationManager.IMPORTANCE_LOW);
            a.setShowBadge(false);
            NotificationChannel b = new NotificationChannel(CH_DONE, getString(R.string.channel_done), NotificationManager.IMPORTANCE_DEFAULT);
            nm.createNotificationChannel(a);
            nm.createNotificationChannel(b);
        }
    }
}
