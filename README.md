# ezyeditor

Photo editor for phone, tablet and desktop, laid out like Lightroom Mobile. It runs in the browser, on your own device: photos are never uploaded.

## What works now

| Menu | Functions |
|---|---|
| **Crop** | Original, Custom, 1:1, 4:5, 3:2, 16:9, 9:16, Straighten, Rotate 90° |
| **Geometry** | Auto, Level, Vertical, Full, Guided, and all manual sliders |
| **Light** | Exposure, Contrast, Highlights, Shadows, Whites, Blacks, Light Curve |
| **Masking** | Subject, Sky, Background, Object, Brush, Linear Gradient, Radial Gradient, Color Range, Luminance Range, Depth Range; Add, Subtract, Intersect, Invert; 15 sliders per mask, up to 8 masks |
| **Color** | 10 profiles; White Balance presets, Auto and picker; Temp, Tint, Vibrance, Saturation, Color Mix (8 colors), Color Grading |
| **Effects** | Texture, Clarity, Dehaze, Glow, Vignette, Grain |
| **Detail** | Sharpening, Noise Reduction, Color Noise Reduction, Lens Blur |
| **Optics** | Remove Chromatic Aberration, Lens Distortion, Lens Vignetting |
| **Presets** | 14 starter looks, Recommended, Favorites, Yours, Amount, Create, Import (`.dng`, `.xmp`, `.lrtemplate`), Export as DNG image or `.xmp` |
| **Reuse** | Copy settings (choose groups), paste to one or many photos, versions (create, rename, delete), undo, redo, reset |
| **Save** | JPG, PNG, DNG; sRGB; Original, Custom, Instagram and Facebook sizes; Smart compression; many photos at once |
| **Library** | Albums, ratings, filters, select many, backup and restore (one `.zip`) |

**Not included:** AI Denoise (the free networks tested were too slow or no better than Noise Reduction), automatic lens profiles (phones and most cameras already correct their JPG files; use the manual sliders in Optics) and camera RAW files. See [PLAN.md](PLAN.md).

## Paste one edit to many photos

1. Edit a photo, then **••• > Copy settings** and choose the groups.
2. Go back to the library and tap **Select**.
3. Choose the photos and tap **Paste edits**. **Undo** appears afterwards.

## AI tools

Subject, Sky, Background, Object, Depth Range and Lens Blur run on the device. Each network is downloaded once, on first use, from Hugging Face; after that it works offline. The photo itself is never sent.

| Used for | Network | Licence | Download |
|---|---|---|---|
| Subject, Background | BiRefNet lite | MIT | 47 MB |
| Sky | PP-MobileSeg base | Apache-2.0 | 24 MB |
| Object | SlimSAM-77 | Apache-2.0 | 40 MB |
| Depth, Lens Blur | Depth Anything V2 Small | Apache-2.0 | 27 MB |

Files are pinned and checked in `js/ai/models.js`. Some training photos behind the subject and sky networks have their own terms; check this before selling the app.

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
| `js/ai` | Subject, sky, object and depth detection on the device |
| `js/tools` | Automatic perspective, white balance |
| `js/store` | Photos and presets on the device |
| `vendor` | MozJPEG, Oxipng, ONNX Runtime (licences inside) |

## Notices

This product includes DNG technology under license by Adobe.
ezyeditor is not affiliated with Adobe. Lightroom is a trademark of Adobe.
