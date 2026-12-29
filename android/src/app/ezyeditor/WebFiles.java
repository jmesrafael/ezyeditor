package app.ezyeditor;

import android.content.Context;
import android.net.Uri;
import android.util.Log;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/** Answers every request of the page from inside the app. Nothing goes to a network. */
final class WebFiles {
    /** Photos and edits belong to this address: changing it would hide them from the app. */
    static final String HOST = "ezyeditor.local";
    static final String HOME = "https://" + HOST + "/";

    /** Same rules as vercel.json, with the page's own address as the only place to connect to. */
    private static final String POLICY = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; "
            + "style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self' blob: data:; "
            + "worker-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

    private final Context context;
    private final Incoming incoming;

    WebFiles(Context context, Incoming incoming) {
        this.context = context;
        this.incoming = incoming;
    }

    static boolean isOwn(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getAuthority());
    }

    /** Runs on a background thread. */
    WebResourceResponse answer(Uri uri, String method) {
        if (!isOwn(uri)) return reply(403, "Blocked", "text/plain", null);
        if (!"GET".equals(method)) return reply(405, "Not allowed", "text/plain", null);
        try {
            List<String> path = uri.getPathSegments();
            if (!path.isEmpty() && "incoming".equals(path.get(0))) {
                Incoming.Item item = path.size() == 3 ? incoming.find(path.get(1), path.get(2)) : null;
                if (item == null) return reply(404, "Not found", "text/plain", null);
                return reply(200, "OK", item.type, context.getContentResolver().openInputStream(item.uri));
            }
            for (String part : path) {
                if (part.startsWith(".") || part.contains("/") || part.contains("\\")) return reply(404, "Not found", "text/plain", null);
            }
            String file = path.isEmpty() ? "index.html" : String.join("/", path);
            return reply(200, "OK", Names.mime(file), context.getAssets().open("www/" + file));
        } catch (IOException | RuntimeException e) {
            Log.w("ezyeditor", "Not found: " + uri.getPath());
            return reply(404, "Not found", "text/plain", null);
        }
    }

    private static WebResourceResponse reply(int status, String reason, String type, InputStream body) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-cache");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Referrer-Policy", "no-referrer");
        headers.put("Content-Security-Policy", POLICY);
        boolean text = type.startsWith("text/") || type.contains("json");
        return new WebResourceResponse(type, text ? "utf-8" : null, status, reason, headers,
                body != null ? body : new ByteArrayInputStream(new byte[0]));
    }
}
