# ezyeditor for Android

A small app around the web files. It works fully offline: it does not even ask Android for internet access. Needs Android 10 or newer.

## Build

```
node android/build.mjs
```

This makes `android/out/ezyeditor.apk` from the current web files. Options:

| Option | What it does |
|---|---|
| `--code 2 --name 1.0.1` | Version. Raise both for every update you hand out, or change them at the top of `build.mjs` |
| `--debug` | Makes `ezyeditor-debug.apk`, which Chrome can inspect at `chrome://inspect` |
| `--make-key` | Makes the signing key, once |

### What you need

Windows, Node 20 or newer, and one folder with the tools. The default is `D:/temp/android`; set `ANDROID_TOOLS` for another place.

| Folder | What | From |
|---|---|---|
| `jdk/` | Temurin JDK 21 | adoptium.net |
| `sdk/build-tools/37.0.0/` | Android build tools | dl.google.com |
| `sdk/platforms/android-37.2/` | Android platform | dl.google.com |

## Install on a phone

1. Copy `ezyeditor.apk` to the phone and tap it.
2. Android asks to allow installing from this source. Allow it for the app you opened the file with.
3. If Play Protect warns about an unknown app, choose to install anyway. The app is not from the Play Store, so Google does not know it.

Install a newer version the same way, over the old one. Photos and edits stay. **Removing the app deletes them**, unless you tick "Keep app data".

## Where files go

| What | Where |
|---|---|
| Saved JPG and PNG | `Pictures/ezyeditor`, visible in the gallery at once |
| Saved DNG, XMP and ZIP | `Download/ezyeditor` |
| Photos and edits in the library | Inside the app. Use the backup in the app to keep a copy |

## The signing key

The key is **not** in this repository. It lives in `.ezyeditor` in your Windows user folder: `release.jks` and `release-password.txt`.

**Back up both files.** Android only installs an update that is signed with the same key. Without it you must remove the old app first, and your photos and edits in it are lost.

## For developers: `window.EzyAndroid`

| Call | Result |
|---|---|
| `begin(name, mime)` | Id of a new file, or `''` |
| `write(id, base64)` | Adds one piece (about 512 KB); `false` when it failed |
| `finish(id, 'save')` | Where the file is now, for example `Pictures/ezyeditor/a.jpg`, or `''` |
| `finish(id, 'share')` | The id, ready for `shareFiles`, or `''` |
| `shareFiles('["id","id"]')` | Opens the share sheet; `false` when it failed |
| `cancel(id)` | Drops the file |
| `keepEdges('[[top,bottom]]')` | Rows of the page (CSS pixels) where a swipe from the screen edge moves a slider instead of going back. Android allows 200 px in total |
| `ready()` | The page can now receive photos from other apps |
| `version()` | For example `1.0.0` |

The app calls two functions of the page:

- `window.ezyBack()` for the Back button. Return `true` when the page used it, otherwise the app goes to the background.
- `window.ezyIncoming([{ name, type, url }])` for photos from Share or Open with. Read them with `fetch(url)` and check `ok`.

The page lives at `https://ezyeditor.local/`. Never change that address: Android stores the photos and edits under it.
