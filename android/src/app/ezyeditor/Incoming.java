package app.ezyeditor;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import org.json.JSONException;
import org.json.JSONObject;

/** Photos that other apps send to ezyeditor. The page reads them at /incoming/[n]/[name]. */
final class Incoming {
    static final class Item {
        Uri uri;
        String name;
        String type;
    }

    private final Context context;
    private final Map<String, Item> items = new ConcurrentHashMap<>();
    private final AtomicInteger count = new AtomicInteger();

    Incoming(Context context) {
        this.context = context;
    }

    /** The addresses inside a Share or Open with request. */
    @SuppressWarnings("deprecation")
    static List<Uri> uris(Intent intent) {
        List<Uri> list = new ArrayList<>();
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return list;
        try {
            if (Intent.ACTION_VIEW.equals(intent.getAction())) {
                list.add(intent.getData());
            } else if (Intent.ACTION_SEND.equals(intent.getAction())) {
                list.add(intent.getParcelableExtra(Intent.EXTRA_STREAM));
            } else if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
                List<Uri> many = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (many != null) list.addAll(many);
            }
        } catch (RuntimeException e) {
            list.clear(); // Another app sent something broken.
        }
        return list;
    }

    /** All addresses in the answer of a picker. */
    static List<Uri> picked(Intent data) {
        List<Uri> list = new ArrayList<>();
        if (data == null) return list;
        ClipData clip = data.getClipData();
        if (clip != null) for (int i = 0; i < clip.getItemCount(); i++) list.add(clip.getItemAt(i).getUri());
        else list.add(data.getData());
        list.removeIf(u -> u == null);
        return list;
    }

    /** Asks for name and type, so not on the screen's thread. Returns what the page gets, or null if it is no photo. */
    JSONObject add(Uri uri, String typeHint, boolean fromUs) {
        // Other apps may lend us their files, never point at ours.
        if (uri == null || !ContentResolver.SCHEME_CONTENT.equals(uri.getScheme()) || !fromUs && OwnFiles.AUTHORITY.equals(uri.getAuthority())) return null;
        try {
            Item item = new Item();
            item.uri = uri;
            item.type = context.getContentResolver().getType(uri);
            if (item.type == null) item.type = typeHint;
            try (Cursor c = context.getContentResolver().query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (c != null && c.moveToFirst()) item.name = c.getString(0);
            } catch (RuntimeException e) {
                item.name = null; // The name is only nice to have.
            }
            if (item.name == null || item.name.isEmpty()) item.name = uri.getLastPathSegment();
            item.name = Names.clean(item.name);
            if (item.type == null || item.type.endsWith("/*")) item.type = Names.mime(item.name);
            if (!item.type.matches("image/[\\w.+-]+")) return null;
            if (Names.extension(item.name).isEmpty()) item.name += item.type.equals("image/png") ? ".png" : item.type.equals("image/webp") ? ".webp" : item.type.equals("image/heic") ? ".heic" : ".jpg";
            String n = Integer.toString(count.incrementAndGet());
            items.put(n, item);
            return new JSONObject().put("name", item.name).put("type", item.type)
                    .put("url", WebFiles.HOME + "incoming/" + n + "/" + Uri.encode(item.name));
        } catch (JSONException | RuntimeException e) {
            return null;
        }
    }

    Item find(String n, String name) {
        Item item = items.get(n);
        return item != null && item.name.equals(name) ? item : null;
    }
}
