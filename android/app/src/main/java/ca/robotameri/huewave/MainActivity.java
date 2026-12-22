package ca.robotameri.huewave;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {
    private static final String HOST = "huewave.app.local";
    private static final String FEED = "https://robotamerica.github.io/huewave/data.json";
    private static WeakReference<MainActivity> live = new WeakReference<>(null);
    private WebView web;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        live = new WeakReference<>(this);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(11, 11, 12));
        setContentView(web);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "Huewave");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        if (state == null || web.restoreState(state) == null) web.loadUrl("https://" + HOST + "/studio/index.html");
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    protected void onDestroy() {
        stopService(new Intent(this, PlayService.class));
        web.destroy();
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("!!(window.huewaveBack && huewaveBack())", v -> {
            if ("true".equals(v)) return;
            if (web.canGoBack()) web.goBack();
            else moveTaskToBack(true);
        });
    }

    static void stopSound() {
        MainActivity a = live.get();
        if (a != null) a.runOnUiThread(() -> a.web.evaluateJavascript("window.huewaveStop && huewaveStop()", null));
    }

    private static String mime(String p) {
        if (p.endsWith(".html")) return "text/html";
        if (p.endsWith(".js")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        return "application/octet-stream";
    }

    private WebResourceResponse feed() throws IOException {
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-store");
        try {
            HttpURLConnection c = (HttpURLConnection) new URL(FEED + "?v=" + System.currentTimeMillis()).openConnection();
            c.setConnectTimeout(6000);
            c.setReadTimeout(9000);
            c.setUseCaches(false);
            if (c.getResponseCode() == 200) {
                String tag = c.getHeaderField("Last-Modified");
                h.put("ETag", tag == null ? "live" : tag);
                return new WebResourceResponse("application/json", "utf-8", 200, "OK", h, c.getInputStream());
            }
        } catch (IOException ignored) {
        }
        h.put("ETag", "bundled");
        return new WebResourceResponse("application/json", "utf-8", 200, "OK", h, getAssets().open("www/data.json"));
    }

    private class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (!HOST.equals(u.getHost())) return null;
            String p = u.getPath() == null ? "/" : u.getPath();
            if (p.endsWith("/")) p += "index.html";
            try {
                if (p.equals("/data.json")) return feed();
                InputStream in = getAssets().open("www" + p);
                return new WebResourceResponse(mime(p), "utf-8", in);
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new java.io.ByteArrayInputStream(new byte[0]));
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (HOST.equals(r.getUrl().getHost())) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl()));
            } catch (Exception ignored) {
            }
            return true;
        }
    }

    private class Chrome extends WebChromeClient {
        @Override
        public boolean onJsConfirm(WebView v, String url, String msg, JsResult res) {
            new AlertDialog.Builder(MainActivity.this)
                    .setMessage(msg)
                    .setPositiveButton("yes", (d, w) -> res.confirm())
                    .setNegativeButton("no", (d, w) -> res.cancel())
                    .setOnCancelListener(d -> res.cancel())
                    .show();
            return true;
        }
    }

    private class Bridge {
        private Uri uri;
        private OutputStream out;

        @JavascriptInterface
        public void tint(String hex) {
            runOnUiThread(() -> {
                try {
                    int c = Color.parseColor(hex);
                    getWindow().setStatusBarColor(c);
                    View d = getWindow().getDecorView();
                    int f = d.getSystemUiVisibility();
                    d.setSystemUiVisibility(Color.luminance(c) > .18 ? f | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR : f & ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
                } catch (IllegalArgumentException ignored) {
                }
            });
        }

        @JavascriptInterface
        public void playing(boolean on, String hex) {
            runOnUiThread(() -> {
                Intent i = new Intent(MainActivity.this, PlayService.class).putExtra("hex", hex);
                try {
                    if (on) startForegroundService(i);
                    else stopService(i);
                } catch (RuntimeException ignored) {
                }
            });
        }

        @JavascriptInterface
        public void begin(String name) {
            try {
                ContentValues v = new ContentValues();
                v.put(MediaStore.Audio.Media.DISPLAY_NAME, name);
                v.put(MediaStore.Audio.Media.MIME_TYPE, "audio/x-wav");
                v.put(MediaStore.Audio.Media.RELATIVE_PATH, "Music/huewave");
                v.put(MediaStore.Audio.Media.IS_PENDING, 1);
                uri = getContentResolver().insert(MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, v);
                out = uri == null ? null : getContentResolver().openOutputStream(uri);
            } catch (Exception e) {
                out = null;
            }
        }

        @JavascriptInterface
        public void chunk(String b64) {
            try {
                if (out != null) out.write(Base64.decode(b64, Base64.DEFAULT));
            } catch (IOException e) {
                out = null;
            }
        }

        @JavascriptInterface
        public boolean finish() {
            if (out == null) {
                if (uri != null) getContentResolver().delete(uri, null, null);
                uri = null;
                return false;
            }
            try {
                out.close();
                ContentValues v = new ContentValues();
                v.put(MediaStore.Audio.Media.IS_PENDING, 0);
                getContentResolver().update(uri, v, null, null);
                return true;
            } catch (Exception e) {
                return false;
            } finally {
                out = null;
                uri = null;
            }
        }
    }
}
