package app.ezyeditor;

import java.util.Locale;
import java.util.Map;

/** File names and types. */
final class Names {
    private static final Map<String, String> TYPES = Map.ofEntries(
            Map.entry("html", "text/html"), Map.entry("js", "text/javascript"), Map.entry("mjs", "text/javascript"),
            Map.entry("css", "text/css"), Map.entry("json", "application/json"), Map.entry("webmanifest", "application/manifest+json"),
            Map.entry("wasm", "application/wasm"), Map.entry("svg", "image/svg+xml"), Map.entry("png", "image/png"),
            Map.entry("jpg", "image/jpeg"), Map.entry("jpeg", "image/jpeg"), Map.entry("webp", "image/webp"),
            Map.entry("avif", "image/avif"), Map.entry("gif", "image/gif"), Map.entry("ico", "image/x-icon"),
            Map.entry("heic", "image/heic"), Map.entry("heif", "image/heif"), Map.entry("dng", "image/x-adobe-dng"),
            Map.entry("woff2", "font/woff2"), Map.entry("woff", "font/woff"), Map.entry("ttf", "font/ttf"),
            Map.entry("txt", "text/plain"), Map.entry("md", "text/plain"), Map.entry("zip", "application/zip"),
            Map.entry("xmp", "application/octet-stream"));

    private Names() {}

    static String extension(String name) {
        int dot = name == null ? -1 : name.lastIndexOf('.');
        return dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    static String mime(String name) {
        return TYPES.getOrDefault(extension(name), "application/octet-stream");
    }

    /** A plain file name: no folders, no control characters, not hidden, not too long. */
    static String clean(String name) {
        String s = name == null ? "" : name.replaceAll("[\\\\/:*?\"<>|\\p{Cc}\\p{Cf}]", "_").trim();
        s = s.replaceAll("^\\.+", "");
        if (s.length() > 120) {
            String ext = extension(s);
            s = ext.isEmpty() || ext.length() > 12 ? s.substring(0, 120) : s.substring(0, 119 - ext.length()) + "." + ext;
        }
        return s.isEmpty() ? "photo" : s;
    }
}
