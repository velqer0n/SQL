package kz.moneta.app;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

public class MainActivity extends Activity {
    static final String BASE = "https://appassets.androidplatform.net/assets/www/index.html";
    private static final int REQ_FILE = 1, REQ_VOICE = 2, REQ_SAVE = 3;

    static WeakReference<MainActivity> instance = new WeakReference<>(null);
    static boolean resumed = false;

    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private Uri cameraUri;
    private String pendingSaveText;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        instance = new WeakReference<>(this);

        final WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        web = new WebView(this);
        web.setBackgroundColor(0xFF111713);
        setContentView(web);

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return loader.shouldInterceptRequest(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri u = request.getUrl();
                if ("appassets.androidplatform.net".equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                return openChooser(params);
            }
        });

        web.addJavascriptInterface(new Bridge(), "MonetaAndroid");
        web.loadUrl(urlFor(getIntent()));
    }

    // ---------- запуск: «Поделиться», виджет, ярлыки ----------
    private String urlFor(Intent intent) {
        String q = "";
        try {
            if (intent != null && Intent.ACTION_SEND.equals(intent.getAction())) {
                String text = intent.getStringExtra(Intent.EXTRA_TEXT);
                if (text != null) q = "?text=" + URLEncoder.encode(text, "UTF-8");
            } else if (intent != null && intent.getStringExtra("action") != null) {
                q = "?action=" + URLEncoder.encode(intent.getStringExtra("action"), "UTF-8");
            }
        } catch (Exception ignored) { }
        return BASE + q;
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String url = urlFor(intent);
        if (!url.equals(BASE)) web.loadUrl(url);
    }

    @Override
    protected void onResume() {
        super.onResume();
        resumed = true;
        web.onResume();
    }

    @Override
    protected void onPause() {
        resumed = false;
        web.onPause();
        super.onPause();
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    // Вызывается сервисом уведомлений, когда приложение открыто.
    static void notifyNew() {
        final MainActivity a = instance.get();
        if (a == null || !resumed) return;
        a.runOnUiThread(() -> a.web.evaluateJavascript("window.Moneta && Moneta.pull && Moneta.pull()", null));
    }

    // ---------- выбор файла / камера ----------
    private boolean openChooser(WebChromeClient.FileChooserParams params) {
        String[] types = params.getAcceptTypes();
        String mime = "*/*";
        if (types != null && types.length > 0 && types[0] != null && types[0].contains("/")) mime = types[0];
        boolean imageOnly = mime.startsWith("image/");
        Intent camera = null;
        if (imageOnly) {
            try {
                File dir = new File(getCacheDir(), "camera");
                dir.mkdirs();
                File f = new File(dir, "receipt_" + System.currentTimeMillis() + ".jpg");
                cameraUri = FileProvider.getUriForFile(this, getPackageName() + ".files", f);
                camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                camera.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
                camera.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            } catch (Exception e) {
                camera = null;
            }
        }
        Intent target;
        if (camera != null && params.isCaptureEnabled()) {
            target = camera;
        } else {
            Intent pick = new Intent(Intent.ACTION_GET_CONTENT);
            pick.addCategory(Intent.CATEGORY_OPENABLE);
            pick.setType(mime);
            target = Intent.createChooser(pick, imageOnly ? "Фото чека" : "Файл");
            if (camera != null) target.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
        }
        try {
            startActivityForResult(target, REQ_FILE);
            return true;
        } catch (ActivityNotFoundException e) {
            fileCallback = null;
            return false;
        }
    }

    @Override
    protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == REQ_FILE) {
            if (fileCallback == null) return;
            Uri[] result = null;
            if (res == RESULT_OK) {
                if (data != null && data.getData() != null) result = new Uri[]{data.getData()};
                else if (cameraUri != null) result = new Uri[]{cameraUri};
            }
            fileCallback.onReceiveValue(result);
            fileCallback = null;
        } else if (req == REQ_VOICE) {
            String text = "";
            if (res == RESULT_OK && data != null) {
                ArrayList<String> list = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (list != null && !list.isEmpty()) text = list.get(0);
            }
            web.evaluateJavascript("window.Moneta && Moneta.onVoice && Moneta.onVoice(" + JSONObject.quote(text) + ")", null);
        } else if (req == REQ_SAVE) {
            if (res == RESULT_OK && data != null && data.getData() != null && pendingSaveText != null) {
                try (OutputStream os = getContentResolver().openOutputStream(data.getData())) {
                    os.write(pendingSaveText.getBytes(StandardCharsets.UTF_8));
                    Toast.makeText(this, "Файл сохранён", Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(this, "Не удалось сохранить: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            }
            pendingSaveText = null;
        }
    }

    static boolean listenerEnabled(Context c) {
        String flat = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        return flat != null && flat.contains(c.getPackageName());
    }

    // ---------- мост для JavaScript: window.MonetaAndroid ----------
    class Bridge {
        private SharedPreferences prefs() { return getSharedPreferences(BankNotificationListener.PREFS, MODE_PRIVATE); }

        @JavascriptInterface
        public String takePending() {
            return BankNotificationListener.takePending(MainActivity.this);
        }

        @JavascriptInterface
        public boolean isListenerEnabled() { return listenerEnabled(MainActivity.this); }

        @JavascriptInterface
        public void openNotificationSettings() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
                    Toast.makeText(MainActivity.this, "Найдите «Монета» и включите доступ", Toast.LENGTH_LONG).show();
                } catch (Exception e) {
                    startActivity(new Intent(Settings.ACTION_SETTINGS));
                }
            });
        }

        @JavascriptInterface
        public String getInstalledApps() {
            PackageManager pm = getPackageManager();
            Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> list = pm.queryIntentActivities(main, 0);
            List<JSONObject> out = new ArrayList<>();
            List<String> seen = new ArrayList<>();
            for (ResolveInfo ri : list) {
                String pkg = ri.activityInfo.packageName;
                if (seen.contains(pkg) || pkg.equals(getPackageName())) continue;
                seen.add(pkg);
                ApplicationInfo ai = ri.activityInfo.applicationInfo;
                String label = String.valueOf(ri.loadLabel(pm));
                try {
                    JSONObject o = new JSONObject();
                    o.put("pkg", pkg);
                    o.put("label", label);
                    o.put("bank", BankNotificationListener.looksLikeBank(pkg, label));
                    out.add(o);
                } catch (Exception ignored) { }
            }
            Collections.sort(out, (a, b) -> {
                boolean ba = a.optBoolean("bank"), bb = b.optBoolean("bank");
                if (ba != bb) return ba ? -1 : 1;
                return a.optString("label").toLowerCase(Locale.ROOT).compareTo(b.optString("label").toLowerCase(Locale.ROOT));
            });
            return new JSONArray(out).toString();
        }

        @JavascriptInterface
        public void setWatchedApps(String json) {
            prefs().edit().putString("watched", json == null ? "[]" : json).apply();
        }

        @JavascriptInterface
        public void startVoice() {
            runOnUiThread(() -> {
                Intent i = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                i.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ru-RU");
                i.putExtra(RecognizerIntent.EXTRA_PROMPT, "Например: кофе 1500, такси 2000");
                try {
                    startActivityForResult(i, REQ_VOICE);
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this, "Нет голосового ввода Google на телефоне", Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void saveFile(String name, String text, String mime) {
            runOnUiThread(() -> {
                pendingSaveText = text;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime.split(";")[0]);
                i.putExtra(Intent.EXTRA_TITLE, name);
                try { startActivityForResult(i, REQ_SAVE); } catch (Exception e) { pendingSaveText = null; }
            });
        }

        @JavascriptInterface
        public void updateWidget(String day, String month) {
            prefs().edit().putString("w_day", day).putString("w_month", month).apply();
            AppWidgetManager m = AppWidgetManager.getInstance(MainActivity.this);
            int[] ids = m.getAppWidgetIds(new ComponentName(MainActivity.this, MonetaWidget.class));
            if (ids.length > 0) MonetaWidget.updateAll(MainActivity.this, m, ids);
        }

        // Страница чека ОФД по ссылке из QR (без ограничений CORS браузера).
        @JavascriptInterface
        public String httpGet(String url) {
            try {
                String current = url;
                for (int i = 0; i < 5; i++) {
                    HttpURLConnection c = (HttpURLConnection) new URL(current).openConnection();
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(10000);
                    c.setInstanceFollowRedirects(false);
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36");
                    c.setRequestProperty("Accept-Language", "ru,kk;q=0.8,en;q=0.5");
                    int code = c.getResponseCode();
                    if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                        current = new URL(new URL(current), c.getHeaderField("Location")).toString();
                        c.disconnect();
                        continue;
                    }
                    try (InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream()) {
                        if (is == null) return "";
                        ByteArrayOutputStream bos = new ByteArrayOutputStream();
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = is.read(buf)) > 0 && bos.size() < 3_000_000) bos.write(buf, 0, n);
                        return bos.toString("UTF-8");
                    }
                }
            } catch (Exception e) {
                return "";
            }
            return "";
        }
    }
}
