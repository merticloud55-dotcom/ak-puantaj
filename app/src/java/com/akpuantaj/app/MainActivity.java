package com.akpuantaj.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;

public class MainActivity extends Activity {
    private static final int REQ_SAVE = 11;
    private static final int REQ_OPEN = 12;
    private static final int PRIMARY = 0xFF1E3A8A;
    // Uygulama dosyaları güvenli (https) bir adresten sunulur; Firebase oturumu ve çevrimdışı önbellek bunu gerektirir
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/index.html";

    private WebView web;
    private View statusBg;
    private LinearLayout root;
    private String pendingContent;
    private Object backCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try { setupEdgeToEdge(); } catch (Throwable t) { App.writeCrash(this, t, "setupEdgeToEdge (devam edildi)"); }

        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.WHITE);

        statusBg = new View(this);
        statusBg.setBackgroundColor(PRIMARY);
        root.addView(statusBg, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0));

        try {
            web = new WebView(this);
        } catch (Throwable t) {
            // WebView güncelleniyor / devre dışı olabilir
            App.writeCrash(this, t, "WebView oluşturulamadı");
            android.widget.TextView tv = new android.widget.TextView(this);
            tv.setPadding(48, 160, 48, 48);
            tv.setTextSize(16);
            tv.setText("Uygulama açılamadı: telefonunuzdaki \"Android System WebView\" bileşeni çalışmıyor.\n\n"
                    + "Play Store'dan \"Android System WebView\" ve \"Chrome\" uygulamalarını güncelleyip tekrar deneyin.\n\nHata: " + t);
            setContentView(tv);
            return;
        }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (!HOST.equals(u.getHost()) || u.getPath() == null || !u.getPath().startsWith("/assets/")) return null;
                String path = u.getPath().substring("/assets/".length());
                try {
                    InputStream in = getAssets().open(path);
                    WebResourceResponse r = new WebResourceResponse(mime(path), "UTF-8", in);
                    java.util.Map<String, String> h = new java.util.HashMap<String, String>();
                    h.put("Cache-Control", "no-cache");
                    r.setResponseHeaders(h);
                    return r;
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
                }
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                // WebView işlemi çökerse uygulamayı kapatma; kaydet ve yeniden başlat
                App.writeCrash(MainActivity.this, null, "WebView renderer gone (crash=" + (detail != null && detail.didCrash()) + ")");
                try {
                    if (root != null && web != null) root.removeView(web);
                    if (web != null) web.destroy();
                } catch (Throwable ignored) { }
                web = null;
                recreate();
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (HOST.equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Bridge(), "AndroidApp");
        root.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f));

        root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
            @Override
            public WindowInsets onApplyWindowInsets(View v, WindowInsets insets) {
                try { applyInsets(v, insets); } catch (Throwable t) { App.writeCrash(MainActivity.this, t, "insets (devam edildi)"); }
                return insets;
            }
        });
        setContentView(root);
        try { registerBack(); } catch (Throwable t) { App.writeCrash(this, t, "registerBack (devam edildi)"); }

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
        } else {
            web.loadUrl(START_URL);
        }
        showLastCrash();
    }

    private void applyInsets(View v, WindowInsets insets) {
                int top, bottom, left, right;
                if (Build.VERSION.SDK_INT >= 30) {
                    android.graphics.Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                    top = bars.top; left = bars.left; right = bars.right;
                    bottom = Math.max(bars.bottom, ime.bottom);
                } else {
                    top = insets.getSystemWindowInsetTop();
                    bottom = insets.getSystemWindowInsetBottom();
                    left = insets.getSystemWindowInsetLeft();
                    right = insets.getSystemWindowInsetRight();
                }
                ViewGroup.LayoutParams lp = statusBg.getLayoutParams();
                if (lp.height != top) { lp.height = top; statusBg.setLayoutParams(lp); }
                v.setPadding(left, 0, right, bottom);
    }

    /** Bir önceki açılışta hata olduysa ekranda göster (kullanıcı ekran görüntüsü alıp gönderebilsin). */
    private void showLastCrash() {
        try {
            final java.io.File f = new java.io.File(getFilesDir(), App.CRASH_FILE);
            if (!f.exists()) return;
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            ByteArrayOutputStream bos = new ByteArrayOutputStream();
            byte[] buf = new byte[4096]; int n;
            while ((n = in.read(buf)) > 0) bos.write(buf, 0, n);
            in.close();
            f.delete();
            final String text = bos.toString("UTF-8");
            android.widget.TextView tv = new android.widget.TextView(this);
            tv.setText(text);
            tv.setTextSize(11);
            tv.setTextIsSelectable(true);
            tv.setPadding(40, 20, 40, 20);
            android.widget.ScrollView sv = new android.widget.ScrollView(this);
            sv.addView(tv);
            new android.app.AlertDialog.Builder(this)
                .setTitle("Önceki açılışta hata oluştu")
                .setView(sv)
                .setPositiveButton("Paylaş", new android.content.DialogInterface.OnClickListener() {
                    @Override public void onClick(android.content.DialogInterface d, int w) {
                        Intent i = new Intent(Intent.ACTION_SEND);
                        i.setType("text/plain");
                        i.putExtra(Intent.EXTRA_TEXT, text);
                        startActivity(Intent.createChooser(i, "Hata raporunu gönder"));
                    }
                })
                .setNegativeButton("Kapat", null)
                .show();
        } catch (Throwable ignored) { }
    }

    /** Draws behind system bars on every Android version, so layout is the same as Android 15+ (enforced edge-to-edge). */
    @SuppressWarnings("deprecation")
    private void setupEdgeToEdge() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
        } else {
            int flags = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION;
            if (Build.VERSION.SDK_INT >= 26) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            w.getDecorView().setSystemUiVisibility(flags);
        }
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Build.VERSION.SDK_INT >= 26 ? Color.TRANSPARENT : Color.BLACK);
        if (Build.VERSION.SDK_INT >= 29) w.setNavigationBarContrastEnforced(false);
        if (Build.VERSION.SDK_INT >= 30) {
            final WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                // white status-bar icons (on blue), dark navigation icons (on white)
                c.setSystemBarsAppearance(WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS,
                        WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS | WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS);
            }
        }
    }

    /** Android 13+ (and required on Android 16 targets): back gesture goes through OnBackInvokedDispatcher. */
    private void registerBack() {
        if (Build.VERSION.SDK_INT >= 33) {
            OnBackInvokedCallback cb = new OnBackInvokedCallback() {
                @Override
                public void onBackInvoked() { handleBack(); }
            };
            backCallback = cb;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb);
        }
    }

    @Override
    protected void onDestroy() {
        try {
            if (Build.VERSION.SDK_INT >= 33 && backCallback != null) {
                getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) backCallback);
            }
        } catch (Throwable ignored) { }
        super.onDestroy();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        if (web == null) { moveTaskToBack(true); return; }
        web.evaluateJavascript("window.appBack ? window.appBack() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                if (!"true".equals(value)) {
                    // leave app to background instead of destroying it
                    moveTaskToBack(true);
                }
            }
        });
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (web != null) web.saveState(outState);
    }

    private static String mime(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "application/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    private void toast(String msg) {
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            pendingContent = null;
            return;
        }
        Uri uri = data.getData();
        try {
            if (requestCode == REQ_SAVE && pendingContent != null) {
                OutputStream os = getContentResolver().openOutputStream(uri, "wt");
                os.write(pendingContent.getBytes("UTF-8"));
                os.close();
                pendingContent = null;
                toast("Dosya kaydedildi");
            } else if (requestCode == REQ_OPEN) {
                InputStream is = getContentResolver().openInputStream(uri);
                ByteArrayOutputStream bos = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
                is.close();
                String quoted = org.json.JSONObject.quote(bos.toString("UTF-8"));
                web.evaluateJavascript("window.onFileImported(" + quoted + ")", null);
            }
        } catch (Exception e) {
            toast("Hata: " + e.getMessage());
        }
    }

    class Bridge {
        @JavascriptInterface
        public void saveFile(final String name, final String mime, final String content) {
            runOnUiThread(new Runnable() { @Override public void run() {
                pendingContent = content;
                Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType(mime);
                i.putExtra(Intent.EXTRA_TITLE, name);
                startActivityForResult(i, REQ_SAVE);
            }});
        }

        @JavascriptInterface
        public void openFile() {
            runOnUiThread(new Runnable() { @Override public void run() {
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                i.addCategory(Intent.CATEGORY_OPENABLE);
                i.setType("*/*");
                startActivityForResult(i, REQ_OPEN);
            }});
        }

        @JavascriptInterface
        public void shareText(final String title, final String text) {
            runOnUiThread(new Runnable() { @Override public void run() {
                Intent i = new Intent(Intent.ACTION_SEND);
                i.setType("text/plain");
                i.putExtra(Intent.EXTRA_SUBJECT, title);
                i.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(i, title));
            }});
        }

        @JavascriptInterface
        public void print(final String jobName) {
            runOnUiThread(new Runnable() { @Override public void run() {
                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                PrintDocumentAdapter adapter = web.createPrintDocumentAdapter(jobName);
                pm.print(jobName, adapter, new PrintAttributes.Builder().build());
            }});
        }

        @JavascriptInterface
        public void call(final String phone) {
            runOnUiThread(new Runnable() { @Override public void run() {
                startActivity(new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone)));
            }});
        }
    }
}
