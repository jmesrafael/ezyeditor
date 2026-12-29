# ezyeditor

Photo editor for phone, tablet and desktop, laid out like Lightroom Mobile. It runs in the browser, on your own device: photos are never uploaded.

## What works now

| Menu | Functions |
|---|---|
| **Crop** | Original, Custom, 1:1, 4:5, 3:2, 16:9, 9:16, Straighten, Rotate 90° |
| **Geometry** | Auto, Level, Vertical, Full, Guided, and all manual sliders |
| **Light** | Exposure, Contrast, Highlights, Shadows, Whites, Blacks, Light Curve |
| **Color** | Temp, Tint, Vibrance, Saturation, Color Mix (8 colors), Color Grading |
| **Effects** | Texture, Clarity, Dehaze, Glow, Vignette, Grain |
| **Detail** | Sharpening, Noise Reduction, Color Noise Reduction |
| **Optics** | Remove Chromatic Aberration, Lens Distortion, Lens Vignetting |
| **Presets** | 14 starter looks, Recommended, Favorites, Yours, Amount, Create, Import (`.dng`, `.xmp`, `.lrtemplate`), Export as DNG image or `.xmp` |
| **Reuse** | Copy settings (choose groups), paste to one or many photos, versions, undo, redo, reset |
| **Save** | JPG, PNG, DNG; sRGB; Original, Custom, Instagram and Facebook sizes; Smart compression; many photos at once |
| **Library** | Albums, ratings, filters, select many |

**Not built yet:** Masking, Lens Blur, AI Denoise, color profiles, white balance presets and picker, automatic lens profiles, camera RAW files. See [PLAN.md](PLAN.md).

## Paste one edit to many photos

1. Edit a photo, then **••• > Copy settings** and choose the groups.
2. Go back to the library and tap **Select**.
3. Choose the photos and tap **Paste edits**. **Undo** appears afterwards.

## DNG

- **Save > DNG** keeps the original photo and stores the edit as Lightroom settings.
- **Adding a DNG made here** opens it again with its edit.
- **Adding a DNG from Lightroom** turns its settings into a preset under **Yours**.
- Glow, Remove Chromatic Aberration and the crop ratio name have no Lightroom counterpart, so Lightroom ignores them.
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
| `js/tools` | Automatic perspective |
| `js/store` | Photos and presets on the device |
| `vendor` | MozJPEG and Oxipng (licences inside) |

## Notices

This product includes DNG technology under license by Adobe.
ezyeditor is not affiliated with Adobe. Lightroom is a trademark of Adobe.
