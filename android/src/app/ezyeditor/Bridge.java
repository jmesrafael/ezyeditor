package app.ezyeditor;

import android.content.ClipData;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Environment;
import android.os.FileUtils;
import android.provider.MediaStore;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONException;

/**
 * window.EzyAndroid in the page. The page calls these from its own thread, not the screen's thread.
 * A file goes: begin, write (many times), finish. See README.md.
 */
final class Bridge {
    private static final class Out {
        File file;
        OutputStream stream;
        String mime;
    }

    private final MainActivity app;
    private final Map<String, Out> open = new ConcurrentHashMap<>();
    private final Map<String, Out> shared = new ConcurrentHashMap<>();

    Bridge(MainActivity app) {
        this.app = app;
    }

    @JavascriptInterface public String version() {
        return app.version();
    }

    /** The page is ready to receive photos from other apps. */
    @JavascriptInterface public void ready() {
        app.runOnUiThread(app::pageReady);
    }

    /** Rows, '[[top,bottom],...]' in page pixels, where a finger at the screen edge moves a slider instead of going back. */
    @JavascriptInterface public void keepEdges(String rowsJson) {
        try {
            JSONArray rows = new JSONArray(rowsJson);
            float[][] list = new float[Math.min(rows.length(), 20)][];
            for (int i = 0; i < list.length; i++) {
                list[i] = new float[] {(float) rows.getJSONArray(i).getDouble(0), (float) rows.getJSONArray(i).getDouble(1)};
            }
            app.runOnUiThread(() -> app.keepEdges(list));
        } catch (JSONException | RuntimeException e) {
            Log.w("ezyeditor", "keepEdges failed", e);
        }
    }

    /** Starts a file. Returns its id, or '' when that failed. */
    @JavascriptInterface public String begin(String name, String mime) {
        try {
            Out o = new Out();
            o.file = OwnFiles.create(app, OwnFiles.OUT, name);
            o.mime = mime != null && mime.matches("[\\w.+-]+/[\\w.+-]+") ? mime : Names.mime(name);
            o.stream = new FileOutputStream(o.file);
            String id = o.file.getParentFile().getName();
            open.put(id, o);
            return id;
        } catch (IOException | RuntimeException e) {
            Log.w("ezyeditor", "begin failed", e);
            return "";
        }
    }

    /** Adds one piece. False means it did not fit or the id is wrong: call cancel. */
    @JavascriptInterface public boolean write(String id, String base64) {
        Out o = id == null ? null : open.get(id);
        if (o == null || base64 == null) return false;
        try {
            byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
            synchronized (o) {
                o.stream.write(bytes);
            }
            return true;
        } catch (IOException | RuntimeException e) {
            Log.w("ezyeditor", "write failed", e);
            return false;
        }
    }

    /** 'save': returns where the file is now. 'share': returns the id for shareFiles. '' when it failed. */
    @JavascriptInterface public String finish(String id, String action) {
        Out o = id == null ? null : open.remove(id);
        if (o == null) return "";
        try {
            synchronized (o) {
                o.stream.close();
            }
            if ("share".equals(action)) {
                File to = OwnFiles.create(app, OwnFiles.SHARE, o.file.getName());
                if (!o.file.renameTo(to)) throw new IOException("Could not keep the file");
                OwnFiles.delete(o.file);
                o.file = to;
                shared.put(id, o);
                return id;
            }
            if (!"save".equals(action)) throw new IOException("Unknown action");
            String place = store(o);
            OwnFiles.delete(o.file);
            return place;
        } catch (IOException | RuntimeException e) {
            Log.w("ezyeditor", "finish failed", e);
            OwnFiles.delete(o.file);
            return "";
        }
    }

    /** Drops a file that was started or that waits to be shared. */
    @JavascriptInterface public void cancel(String id) {
        if (id == null) return;
        Out o = open.remove(id);
        if (o == null) o = shared.remove(id);
        if (o == null) return;
        try {
            synchronized (o) {
                o.stream.close();
            }
        } catch (IOException e) {
            // It is deleted anyway.
        }
        OwnFiles.delete(o.file);
    }

    /** The page was loaded again: nobody will finish what it had started. */
    void dropUnfinished() {
        for (String id : open.keySet()) cancel(id);
    }

    /** Opens the share sheet with one or many finished files: '["id","id"]'. */
    @JavascriptInterface public boolean shareFiles(String idsJson) {
        try {
            JSONArray ids = new JSONArray(idsJson);
            ArrayList<Uri> uris = new ArrayList<>();
            String type = null;
            for (int i = 0; i < ids.length(); i++) {
                Out o = shared.get(ids.getString(i));
                if (o == null) return false;
                uris.add(OwnFiles.uri(o.file));
                type = type == null || type.equals(o.mime) ? o.mime
                        : type.startsWith("image/") && o.mime.startsWith("image/") ? "image/*" : "*/*";
            }
            if (uris.isEmpty()) return false;
            for (int i = 0; i < ids.length(); i++) shared.remove(ids.getString(i));

            Intent send = new Intent(uris.size() == 1 ? Intent.ACTION_SEND : Intent.ACTION_SEND_MULTIPLE).setType(type);
            if (uris.size() == 1) send.putExtra(Intent.EXTRA_STREAM, uris.get(0));
            else send.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
            ClipData clip = ClipData.newRawUri("", uris.get(0));
            for (int i = 1; i < uris.size(); i++) clip.addItem(new ClipData.Item(uris.get(i)));
            send.setClipData(clip);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent sheet = Intent.createChooser(send, null)
                    .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[] {app.getComponentName()});
            app.runOnUiThread(() -> app.startActivity(sheet));
            return true;
        } catch (Exception e) {
            Log.w("ezyeditor", "shareFiles failed", e);
            return false;
        }
    }

    /** Photos go to Pictures/ezyeditor and show in the gallery, everything else to Download/ezyeditor. */
    private String store(Out o) throws IOException {
        boolean photo = "image/jpeg".equals(o.mime) || "image/png".equals(o.mime);
        String folder = (photo ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS) + "/ezyeditor";
        ContentResolver media = app.getContentResolver();
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, o.file.getName());
        v.put(MediaStore.MediaColumns.MIME_TYPE, photo ? o.mime : Names.mime(o.file.getName()));
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, folder);
        v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri uri = media.insert(photo ? MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
                : MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), v);
        if (uri == null) throw new IOException("No place to save");
        try {
            try (InputStream in = new FileInputStream(o.file); OutputStream out = media.openOutputStream(uri, "w")) {
                FileUtils.copy(in, out);
            }
            v.clear();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            media.update(uri, v, null, null);
        } catch (IOException | RuntimeException e) {
            media.delete(uri, null, null);
            throw e;
        }
        String name = o.file.getName(); // Android adds (1) when the name was taken
        try (Cursor c = media.query(uri, new String[] {MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) name = c.getString(0);
        }
        return folder + "/" + name;
    }
}
