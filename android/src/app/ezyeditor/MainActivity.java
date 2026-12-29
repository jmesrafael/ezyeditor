package app.ezyeditor;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.os.ext.SdkExtensions;
import android.provider.MediaStore;
import android.view.Gravity;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.window.OnBackInvokedDispatcher;
import java.io.File;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** The one screen of the app: a web view between the system bars. */
public final class MainActivity extends Activity {
    private static final int PICK = 1;
    private static final int CAMERA = 2;
    /** Older web engines cannot start the page. They are updated through the Play Store. */
    private static final int OLDEST_ENGINE = 90;

    private static boolean cleaned;

    private final ExecutorService background = Executors.newSingleThreadExecutor();
    private final List<JSONObject> waiting = new ArrayList<>();
    private FrameLayout frame;
    private WebView web;
    private Bridge bridge;
    private Incoming incoming;
    private WebFiles files;
    private boolean ready;
    private long lastCrash;
    private ValueCallback<Uri[]> picking;
    private Uri photo;

    @SuppressWarnings("deprecation")
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (!cleaned) {
            cleaned = true;
            OwnFiles.cleanUp(this);
        }
        frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.BLACK);
        setContentView(frame);
        if (Build.VERSION.SDK_INT >= 30) {
            // The page never lies under the bars, the camera hole or the keyboard.
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((v, all) -> {
                Insets i = all.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(i.left, i.top, i.right, i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }
        incoming = new Incoming(this);
        files = new WebFiles(this, incoming);
        bridge = new Bridge(this);
        if (state != null) photo = state.getParcelable("photo");
        openPage();
        if (state == null) receive(getIntent());
    }

    private void openPage() {
        PackageInfo engine = WebView.getCurrentWebViewPackage();
        if (engine == null || major(engine.versionName) < OLDEST_ENGINE) {
            say("ezyeditor needs a newer web engine.\n\nOpen the Play Store, update \"Android System WebView\" and \"Chrome\", then tap here.");
            return;
        }
        ready = false;
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        web.setOverScrollMode(WebView.OVER_SCROLL_NEVER);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSupportZoom(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setMediaPlaybackRequiresUserGesture(true);
        fitText(getResources().getConfiguration());
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        web.addJavascriptInterface(bridge, "EzyAndroid");
        // A service worker would ask for its files outside the web view; the app has no use for one.
        ServiceWorkerController.getInstance().setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest r) {
                return files.answer(r.getUrl(), r.getMethod());
            }
        });
        frame.removeAllViews();
        frame.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(WebFiles.HOME);
    }

    private static int major(String version) {
        try {
            return Integer.parseInt(version.split("\\.")[0]);
        } catch (RuntimeException e) {
            return Integer.MAX_VALUE; // Unknown numbering: just try.
        }
    }

    private void say(String text) {
        TextView t = new TextView(this);
        t.setText(text);
        t.setTextColor(Color.WHITE);
        t.setTextSize(17);
        t.setGravity(Gravity.CENTER);
        t.setPadding(64, 64, 64, 64);
        t.setOnClickListener(v -> openPage());
        frame.removeAllViews();
        frame.addView(t);
    }

    /** Follows the phone's text size a little; very large text would push the tools off the screen. */
    private void fitText(Configuration c) {
        if (web != null) web.getSettings().setTextZoom(Math.round(100 * Math.max(0.9f, Math.min(1.15f, c.fontScale))));
    }

    String version() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    // ---- Back ----

    /** The page may use it, for example to close a panel. Otherwise the app goes to the background. */
    private void back() {
        if (web == null) {
            finish();
            return;
        }
        web.evaluateJavascript("(function(){try{return !!(window.ezyBack&&window.ezyBack())}catch(e){return false}})()",
                used -> { if (!"true".equals(used)) moveTaskToBack(true); });
    }

    /** Android allows 200 dp of these rows on each side and ignores the rest. */
    void keepEdges(float[][] rows) {
        if (web == null) return;
        float dp = getResources().getDisplayMetrics().density;
        int width = Math.round(48 * dp);
        List<Rect> list = new ArrayList<>();
        for (float[] r : rows) {
            int top = Math.round(r[0] * dp), bottom = Math.round(r[1] * dp);
            list.add(new Rect(0, top, width, bottom));
            list.add(new Rect(web.getWidth() - width, top, web.getWidth(), bottom));
        }
        web.setSystemGestureExclusionRects(list);
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { // Before Android 13
        back();
    }

    // ---- Photos from other apps ----

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        receive(intent);
    }

    private void receive(Intent intent) {
        List<Uri> uris = Incoming.uris(intent);
        if (!uris.isEmpty()) take(uris, intent.getType(), false);
    }

    private void take(List<Uri> uris, String type, boolean fromUs) {
        background.execute(() -> {
            List<JSONObject> found = new ArrayList<>();
            for (Uri u : uris) {
                JSONObject o = incoming.add(u, type, fromUs);
                if (o != null) found.add(o);
            }
            runOnUiThread(() -> {
                waiting.addAll(found);
                deliver();
            });
        });
    }

    void pageReady() {
        ready = true;
        deliver();
    }

    private void deliver() {
        if (!ready || web == null || waiting.isEmpty()) return;
        String list = new JSONArray(waiting).toString();
        waiting.clear();
        web.evaluateJavascript("window.ezyIncoming&&window.ezyIncoming(" + list + ")", null);
    }

    // ---- Choosing files ----

    private static boolean photosOnly(String[] accept) {
        boolean some = false;
        for (String group : accept) {
            for (String a : group.split(",")) {
                String t = a.trim().toLowerCase(Locale.ROOT);
                if (t.isEmpty()) continue;
                if (!t.startsWith("image/") && !(t.startsWith(".") && Names.mime(t).startsWith("image/"))) return false;
                some = true;
            }
        }
        return some;
    }

    private static boolean hasPhotoPicker() {
        return Build.VERSION.SDK_INT >= 33
                || Build.VERSION.SDK_INT >= 30 && SdkExtensions.getExtensionVersion(Build.VERSION_CODES.R) >= 2;
    }

    private boolean choose(WebChromeClient.FileChooserParams p) {
        boolean many = p.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE;
        boolean photos = photosOnly(p.getAcceptTypes());
        if (photos && p.isCaptureEnabled() && takePhoto()) return true;
        if (photos && hasPhotoPicker()) {
            Intent i = new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*");
            if (many) i.putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, MediaStore.getPickImagesMaxLimit());
            if (open(i, PICK)) return true;
        }
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType(photos ? "image/*" : "*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many);
        return open(i, PICK);
    }

    private boolean takePhoto() {
        String name = "IMG_" + new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.ROOT).format(new Date()) + ".jpg";
        photo = OwnFiles.uri(OwnFiles.create(this, OwnFiles.CAMERA, name));
        Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo)
                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        i.setClipData(ClipData.newRawUri("", photo));
        return open(i, CAMERA);
    }

    private boolean open(Intent i, int code) {
        try {
            startActivityForResult(i, code);
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        List<Uri> uris = new ArrayList<>();
        if (result == RESULT_OK && code == PICK) uris = Incoming.picked(data);
        if (result == RESULT_OK && code == CAMERA && photo != null) uris.add(photo);
        ValueCallback<Uri[]> answer = picking;
        picking = null;
        if (uris.isEmpty()) {
            if (answer != null) answer.onReceiveValue(null);
            return;
        }
        List<Uri> chosen = uris;
        background.execute(() -> {
            for (int i = 0; i < chosen.size(); i++) chosen.set(i, OwnFiles.withName(this, chosen.get(i)));
            runOnUiThread(() -> {
                if (answer != null) answer.onReceiveValue(chosen.toArray(new Uri[0]));
                // Android closed the app while the picker was open: hand the photos over as if they were shared.
                else take(chosen, null, true);
            });
        });
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putParcelable("photo", photo);
    }

    // ---- Life cycle ----

    @Override public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        fitText(c);
    }

    @Override protected void onPause() {
        super.onPause();
        if (web != null) web.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override protected void onDestroy() {
        if (web != null) {
            frame.removeAllViews();
            web.destroy();
            web = null;
        }
        background.shutdown();
        super.onDestroy();
    }

    private final class Client extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            String scheme = r.getUrl().getScheme();
            return "blob".equals(scheme) || "data".equals(scheme) ? null : files.answer(r.getUrl(), r.getMethod());
        }

        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if (WebFiles.isOwn(u)) return false;
            if (r.isForMainFrame() && r.hasGesture() && ("https".equals(u.getScheme()) || "mailto".equals(u.getScheme()))) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
                } catch (ActivityNotFoundException e) {
                    // No browser on this phone.
                }
            }
            return true;
        }

        @Override public void onPageStarted(WebView v, String url, android.graphics.Bitmap icon) {
            ready = false;
            bridge.dropUnfinished();
        }

        /** The phone ran out of memory for the page: start it again instead of closing the app. */
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            frame.removeAllViews();
            v.destroy();
            web = null;
            picking = null;
            long now = SystemClock.elapsedRealtime();
            boolean again = lastCrash != 0 && now - lastCrash < 10_000;
            lastCrash = now;
            if (again) say("ezyeditor ran out of memory.\n\nYour photos are safe. Close other apps, then tap here to start again.");
            else openPage();
            return true;
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> answer, FileChooserParams p) {
            if (picking != null) picking.onReceiveValue(null);
            picking = answer;
            // Every pick gets an answer, otherwise the next one would not open.
            if (!choose(p)) {
                picking = null;
                answer.onReceiveValue(null);
            }
            return true;
        }
    }
}
