# ezyeditor

Photo editor for phone, tablet and desktop, laid out like Lightroom Mobile. It works offline, on your own device: photos are never uploaded.

## [Download the latest Android app (APK)](https://github.com/jmesrafael/ezyeditor/raw/main/dist/ezyeditor.apk)

0.4 MB, for Android 10 or newer. This link always gives the newest version. Install it over the old one: your photos and edits stay.

## What works now

| Menu | Functions |
|---|---|
| **Crop** | Original, Custom, 1:1, 4:5, 3:2, 16:9, 9:16, Straighten, Rotate 90° |
| **Geometry** | Auto, Level, Vertical, Full, Guided, and all manual sliders |
| **Light** | Exposure, Contrast, Highlights, Shadows, Whites, Blacks, Light Curve |
| **Masking** | Brush, Linear Gradient, Radial Gradient, Color Range, Luminance Range; Add, Subtract, Intersect, Invert; 15 sliders per mask, up to 8 masks |
| **Color** | 10 profiles; White Balance presets, Auto and picker; Temp, Tint, Vibrance, Saturation, Color Mix (8 colors), Color Grading |
| **Effects** | Texture, Clarity, Dehaze, Glow, Vignette, Grain |
| **Detail** | Sharpening, Noise Reduction, Color Noise Reduction, Lens Blur |
| **Optics** | Remove Chromatic Aberration, Lens Distortion, Lens Vignetting |
| **Presets** | 14 starter looks, Recommended, Favorites, Yours, Amount, Create, Import (`.dng`, `.xmp`, `.lrtemplate`), Export as DNG image or `.xmp` |
| **Reuse** | Copy settings (choose groups), paste to one or many photos, versions (create, rename, delete), undo, redo, reset |
| **Save** | JPG, PNG, DNG; sRGB; Original, Custom, Instagram and Facebook sizes; Smart compression; many photos at once |
| **Library** | Albums, ratings, filters, select many, backup and restore (one `.zip`) |

**Not included, to keep it light and offline:** AI tools, automatic lens profiles and camera RAW files.

## Android app

[Download the APK](https://github.com/jmesrafael/ezyeditor/raw/main/dist/ezyeditor.apk) on the phone and open it. Android asks once to allow installing from the browser or file app. The app has no internet permission. How it is built: [android/README.md](android/README.md).

- **Tap a tool again** to close its sliders and see more of the photo.
- **Double-tap a slider** to reset it. **Hold the photo** to see the original.
- **Hold a photo in the library** to select several.

## Paste one edit to many photos

1. Edit a photo, then **⋮ > Copy settings** and choose the groups.
2. Go back to the library and hold a photo, or tap the check icon.
3. Choose the photos and tap **Paste edits**. **Undo** appears afterwards.

## DNG

- **Save > DNG** keeps the original photo and stores the edit as Lightroom settings.
- **Adding a DNG made here** opens it again with its edit.
- **Adding a DNG from Lightroom** turns its settings into a preset under **Yours**.
- Glow, Remove Chromatic Aberration, Lens Blur and the crop ratio name are not passed on to Lightroom.
- Of the masks, Linear Gradient, Radial Gradient and Luminance Range are written for Lightroom. The others only work here.
- Slider values carry over, but the look will not be identical: Adobe's processing is private.

## Run it

```
npm run dev     # http://localhost:5180
npm test
```

No build step and no packages to install; Node 20 or newer. To publish, import the repo in Vercel with no framework and no build command.

## Folders

| Folder | Contents |
|---|---|
| `js/engine` | Image processing (WebGL2) and crop maths |
| `js/ui` | Screens, panels, save sheet |
| `js/save` | Resizing, compression, sRGB profile, social sizes |
| `js/presets` | DNG and XMP reading and writing |
| `js/tools` | Automatic perspective, white balance |
| `android` | Android app around the same files |
| `js/store` | Photos and presets on the device |
| `vendor` | MozJPEG and Oxipng (licences inside) |

## Notices

This product includes DNG technology under license by Adobe.
ezyeditor is not affiliated with Adobe. Lightroom is a trademark of Adobe.
