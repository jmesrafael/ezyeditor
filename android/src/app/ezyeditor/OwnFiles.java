package app.ezyeditor;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileNotFoundException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Temporary files in the cache folder, and the provider that lends them to other apps.
 * Other apps only get the single file they were given: content://app.ezyeditor.files/[kind]/[id]/[name]
 */
public final class OwnFiles extends ContentProvider {
    static final String AUTHORITY = "app.ezyeditor.files";
    /** Being written by the page; never lent out. */
    static final String OUT = "out";
    /** Lent to the share sheet, read only. */
    static final String SHARE = "share";
    /** The camera app writes its photo here. */
    static final String CAMERA = "camera";

    /** Photos from the photo picker, passed on under a better name. Only this app can open them. */
    static final String PICKED = "picked";

    private static final class Picked {
        Uri source;
        String name;
        long size;
        long time;
    }

    private static final Map<String, Picked> PICKS = new ConcurrentHashMap<>();
    private static final long KEEP_MS = 24L * 60 * 60 * 1000;

    /** A new empty folder holds each file, so two files may have the same name. */
    static File create(Context c, String kind, String name) {
        File dir = new File(new File(c.getCacheDir(), kind), UUID.randomUUID().toString());
        dir.mkdirs();
        return new File(dir, Names.clean(name));
    }

    static Uri uri(File f) {
        File dir = f.getParentFile();
        return new Uri.Builder().scheme("content").authority(AUTHORITY)
                .appendPath(dir.getParentFile().getName()).appendPath(dir.getName()).appendPath(f.getName()).build();
    }

    /** The photo picker calls every photo "1000012345.jpg". This makes it IMG_[date]_[time].jpg; other files stay as they are. */
    static Uri withName(Context c, Uri source) {
        String[] columns = {MediaStore.MediaColumns.DISPLAY_NAME, MediaStore.MediaColumns.SIZE, MediaStore.MediaColumns.DATE_TAKEN};
        try (Cursor q = c.getContentResolver().query(source, columns, null, null, null)) {
            if (q == null || !q.moveToFirst() || q.isNull(0) || q.isNull(1) || q.isNull(2)) return source;
            String name = q.getString(0);
            if (!name.matches("\\d+\\.\\w+") || q.getLong(2) <= 0) return source;
            Picked p = new Picked();
            p.source = source;
            p.size = q.getLong(1);
            p.time = q.getLong(2);
            p.name = "IMG_" + new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.ROOT).format(new Date(p.time)) + "." + Names.extension(name);
            String id = UUID.randomUUID().toString();
            PICKS.put(id, p);
            return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(PICKED).appendPath(id).appendPath(p.name).build();
        } catch (RuntimeException e) {
            return source;
        }
    }

    private static Picked picked(Uri uri) {
        List<String> p = uri.getPathSegments();
        return p.size() == 3 && PICKED.equals(p.get(0)) ? PICKS.get(p.get(1)) : null;
    }

    static void delete(File f) {
        f.delete();
        f.getParentFile().delete();
    }

    /** Unfinished files of an earlier run go at once; lent files stay a day, another app may still read them. */
    static void cleanUp(Context c) {
        long now = System.currentTimeMillis();
        for (String kind : new String[] {OUT, SHARE, CAMERA}) {
            File[] dirs = new File(c.getCacheDir(), kind).listFiles();
            if (dirs == null) continue;
            for (File dir : dirs) {
                if (!OUT.equals(kind) && now - dir.lastModified() < KEEP_MS) continue;
                File[] files = dir.listFiles();
                if (files != null) for (File f : files) f.delete();
                dir.delete();
            }
        }
    }

    private File find(Uri uri) throws FileNotFoundException {
        List<String> p = uri.getPathSegments();
        if (p.size() == 3 && (SHARE.equals(p.get(0)) || CAMERA.equals(p.get(0)))
                && p.get(1).matches("[0-9a-f-]{36}") && p.get(2).equals(Names.clean(p.get(2)))) {
            File f = new File(new File(new File(getContext().getCacheDir(), p.get(0)), p.get(1)), p.get(2));
            if (f.getParentFile().isDirectory()) return f;
        }
        throw new FileNotFoundException("No such file");
    }

    @Override public boolean onCreate() {
        return true;
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        Picked p = picked(uri);
        if (p != null) return getContext().getContentResolver().openFileDescriptor(p.source, "r");
        File f = find(uri);
        boolean camera = CAMERA.equals(uri.getPathSegments().get(0));
        return ParcelFileDescriptor.open(f, camera ? ParcelFileDescriptor.parseMode(mode) : ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public String getType(Uri uri) {
        return Names.mime(uri.getLastPathSegment());
    }

    @Override public Cursor query(Uri uri, String[] columns, String where, String[] args, String order) {
        String name;
        long size, time;
        Picked p = picked(uri);
        if (p != null) {
            name = p.name;
            size = p.size;
            time = p.time;
        } else {
            try {
                File f = find(uri);
                name = f.getName();
                size = f.length();
                time = f.lastModified();
            } catch (FileNotFoundException e) {
                return null;
            }
        }
        if (columns == null) {
            columns = new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED};
        }
        Object[] row = new Object[columns.length];
        for (int i = 0; i < columns.length; i++) {
            if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) row[i] = name;
            else if (OpenableColumns.SIZE.equals(columns[i])) row[i] = size;
            else if (DocumentsContract.Document.COLUMN_LAST_MODIFIED.equals(columns[i])) row[i] = time;
            else if (MediaStore.MediaColumns.DATE_MODIFIED.equals(columns[i])) row[i] = time / 1000;
        }
        MatrixCursor c = new MatrixCursor(columns, 1);
        c.addRow(row);
        return c;
    }

    @Override public Uri insert(Uri uri, ContentValues v) {
        throw new UnsupportedOperationException();
    }

    @Override public int update(Uri uri, ContentValues v, String where, String[] args) {
        throw new UnsupportedOperationException();
    }

    @Override public int delete(Uri uri, String where, String[] args) {
        throw new UnsupportedOperationException();
    }
}
