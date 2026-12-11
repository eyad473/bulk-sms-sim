package ps.rasael.sms;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.webkit.ConsoleMessage;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

public class MainActivity extends AppCompatActivity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/www/index.html";
    private static final int REQ_PERMS = 42;
    private static WeakReference<MainActivity> current = new WeakReference<>(null);

    private WebView web;
    private boolean ready = false;
    private volatile File otaDir;
    private ValueCallback<Uri[]> fileCb;
    private ActivityResultLauncher<Intent> filePicker;

    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html"); MIME.put("js", "text/javascript"); MIME.put("mjs", "text/javascript");
        MIME.put("css", "text/css"); MIME.put("json", "application/json"); MIME.put("webmanifest", "application/manifest+json");
        MIME.put("svg", "image/svg+xml"); MIME.put("png", "image/png"); MIME.put("woff2", "font/woff2");
        MIME.put("xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); MIME.put("csv", "text/csv");
    }

    /** إرسال حدث للواجهة: window.__sms(event) */
    public static void dispatch(String json) {
        MainActivity a = current.get();
        if (a == null || a.web == null) return;
        a.runOnUiThread(() -> {
            if (a.web != null && a.ready) a.web.evaluateJavascript("window.__sms&&window.__sms(" + json + ")", null);
        });
    }

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
        splash.setKeepOnScreenCondition(() -> !ready);
        current = new WeakReference<>(this);

        if (Build.VERSION.SDK_INT >= 19) WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        web.setBackgroundColor(isNight() ? Color.parseColor("#061312") : Color.parseColor("#F3F7F6"));
        setContentView(web);
        applyStatusBar(isNight());

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setTextZoom(100);
        s.setSupportZoom(false);

        // نسخة واجهة جديدة لم تؤكد إقلاعها في المرة السابقة؟ ارجع للنسخة السليمة
        Updater.rollbackIfUnconfirmed(this);
        otaDir = Updater.activeDir(this);
        if (Updater.probation(this) > 0) watchBoot(Updater.probation(this));

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .setDomain(HOST)
                .addPathHandler("/assets/", path -> {
                    try {
                        InputStream is = null;
                        // تحديث داخلي للواجهة (إن وُجد) له الأولوية على النسخة المضمّنة
                        if (path.startsWith("www/") && otaDir != null) {
                            File f = new File(otaDir, path.substring(4));
                            if (f.getCanonicalPath().startsWith(otaDir.getCanonicalPath()) && f.isFile()) is = new FileInputStream(f);
                        }
                        if (is == null) is = getAssets().open(path);
                        String ext = path.contains(".") ? path.substring(path.lastIndexOf('.') + 1).toLowerCase(java.util.Locale.ROOT) : "";
                        String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
                        WebResourceResponse r = new WebResourceResponse(mime, "utf-8", is);
                        Map<String, String> h = new HashMap<>();
                        h.put("Cache-Control", "no-cache");
                        r.setResponseHeaders(h);
                        return r;
                    } catch (Exception e) {
                        return null;
                    }
                })
                .build();

        web.addJavascriptInterface(new SmsBridge(this), "AndroidSMS");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                return loader.shouldInterceptRequest(req.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                // الروابط الخارجية (و sms:) تفتح في المتصفح/التطبيق المناسب
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) {}
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                ready = true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        "application/vnd.ms-excel",
                        "application/vnd.ms-excel.sheet.macroEnabled.12",
                        "text/csv", "text/comma-separated-values", "text/tab-separated-values",
                        "text/plain", "application/octet-stream"});
                try {
                    filePicker.launch(Intent.createChooser(i, "اختر ملف Excel"));
                } catch (Exception e) {
                    fileCb = null;
                    return false;
                }
                return true;
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.d("Rasael", m.message() + " @" + m.sourceId() + ":" + m.lineNumber());
                return true;
            }
        });

        filePicker = registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), res -> {
            if (fileCb == null) return;
            Uri[] out = null;
            if (res.getResultCode() == RESULT_OK && res.getData() != null) {
                Uri d = res.getData().getData();
                if (d != null) out = new Uri[]{d};
            }
            fileCb.onReceiveValue(out);
            fileCb = null;
        });

        // زر الرجوع: يسأل الواجهة أولًا قبل إغلاق التطبيق
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                web.evaluateJavascript("(window.__back && window.__back()) ? '1' : '0'", v -> {
                    if (v == null || !v.contains("1")) {
                        setEnabled(false);
                        getOnBackPressedDispatcher().onBackPressed();
                        setEnabled(true);
                    }
                });
            }
        });

        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else web.loadUrl(START);

        // في حال قتل الخدمة أثناء الإرسال: استئناف تلقائي
        JSONObject act = CampaignStore.loadActive(this);
        if (act != null && "running".equals(act.optString("state")) && !SmsService.isAlive()
                && ContextCompat.checkSelfPermission(this, Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED) {
            SmsService.command(this, SmsService.ACTION_RESUME);
        }
    }

    /** تفعيل تحديث الواجهة: إعادة تحميل من المجلد الجديد مع مراقبة الإقلاع */
    void reloadForUpdate() {
        otaDir = Updater.activeDir(this);
        ready = false;
        web.clearCache(false);
        web.loadUrl(START);
        int v = Updater.probation(this);
        if (v > 0) watchBoot(v);
    }

    /** إن لم تؤكد الواجهة الجديدة إقلاعها خلال 20 ثانية → رجوع تلقائي للنسخة السابقة */
    private void watchBoot(int version) {
        web.postDelayed(() -> {
            if (Updater.rollbackNow(this, version)) {
                otaDir = Updater.activeDir(this);
                web.loadUrl(START);
                web.postDelayed(() -> Updater.event(this, "rolled-back", null), 3000);
            }
        }, 20000);
    }

    private boolean isNight() {
        return (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    /** لون شريط الحالة متناسق مع الثيم */
    public void applyStatusBar(boolean dark) {
        int c = dark ? Color.parseColor("#071715") : Color.parseColor("#0B5F58");
        getWindow().setStatusBarColor(c);
        getWindow().setNavigationBarColor(dark ? Color.parseColor("#061312") : Color.parseColor("#F3F7F6"));
        WindowInsetsControllerCompat ic = new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
        ic.setAppearanceLightStatusBars(false);
        ic.setAppearanceLightNavigationBars(!dark);
    }

    public void requestAllPermissions() {
        List<String> p = new ArrayList<>();
        p.add(Manifest.permission.SEND_SMS);
        p.add(Manifest.permission.READ_PHONE_STATE);
        if (Build.VERSION.SDK_INT >= 26) p.add(Manifest.permission.READ_PHONE_NUMBERS);
        if (Build.VERSION.SDK_INT >= 33) p.add(Manifest.permission.POST_NOTIFICATIONS);
        if (Build.VERSION.SDK_INT <= 28) p.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
        ActivityCompat.requestPermissions(this, p.toArray(new String[0]), REQ_PERMS);
    }

    @Override
    public void onRequestPermissionsResult(int code, @NonNull String[] perms, @NonNull int[] results) {
        super.onRequestPermissionsResult(code, perms, results);
        if (code != REQ_PERMS) return;
        try {
            JSONObject o = new JSONObject(new SmsBridge(this).isReady());
            o.put("type", "perm");
            dispatch(o.toString());
        } catch (Exception ignored) {}
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
    }

    @Override
    protected void onSaveInstanceState(@NonNull Bundle out) {
        super.onSaveInstanceState(out);
        if (web != null) web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        if (current.get() == this) current = new WeakReference<>(null);
        if (web != null) {
            web.removeJavascriptInterface("AndroidSMS");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
