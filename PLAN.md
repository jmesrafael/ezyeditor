# ezyeditor: development plan

Builds the features in [FEATURE-LIST.md](FEATURE-LIST.md) as an app that looks and works like Lightroom Mobile.

## Status (December 29, 2026)

| Phase | State |
|---|---|
| 0. Risk tests | Sliders work live. DNG passes checks in independent software; **the test in Lightroom itself is still open** |
| 1. Shell and Light | Done |
| 2. Crop and Color | Done, except white balance presets and picker, and color profiles |
| 3. Save | Done |
| 4. Presets and reuse | Done, except renaming versions |
| 5. Effects, Detail, Optics | Done, except AI Denoise and automatic lens profiles |
| 6. Masking and Lens Blur | Not started |
| 7. Library and polish | Albums, ratings, batch paste and save, and offline use are done. Backup is open |

## 1. What we build

| Decision | Choice | Why |
|---|---|---|
| Type of app | Web app you can install (PWA) | One app for iPhone, iPad, Android and PC. No app store needed. It can be wrapped as a store app later |
| Where editing runs | On the device | Private, free to run, no upload wait |
| Code | Plain JavaScript modules, no build step | Same style as `news` and `ledger`; also avoids build tools on the network drive |
| Image engine | WebGL2 (graphics chip) | Sliders respond live, and it works on current phones and browsers |
| Storage | On the device (IndexedDB) | No account or server needed |
| Hosting | Vercel, in its own git repo | Same as your other sites |

## 2. Screen layout

Same layout as Lightroom: black background, photo in the center, tools at the bottom, blue highlight on the active tool.

**Phone**

```
┌──────────────────────────────────┐
│ ‹  ⓘ            ↶  ↷  ⟲  ⇪  ••• │  top bar
│                                  │
│                                  │
│              PHOTO               │  pinch to zoom,
│                                  │  hold to see the original
│                                  │
├──────────────────────────────────┤
│ Exposure  ────────●──────  +0.35 │  sliders of the open panel
│ Contrast  ──────●────────   -10  │
├──────────────────────────────────┤
│ Light  Color  Effects  Detail  Optics │  Edit panels
├──────────────────────────────────┤
│   Crop     Edit    Masking   Presets  │  main toolbar
└──────────────────────────────────┘
```

**Tablet and PC:** same parts, with sliders in a panel on the right and the toolbar on the right edge.

**Where each menu from the feature list goes**

| Place | Contains |
|---|---|
| Crop | Crop, Geometry |
| Edit | Light, Color (with Color Mix and Color Grading), Effects, Detail (with Lens Blur), Optics |
| Masking | All mask tools |
| Presets | Recommended, Premium, Yours, Favorites |
| Top bar | Undo, Redo, Versions, Save |
| More (•••) | Copy settings, Paste settings, Create preset, Rating, Organize, Reset |

**Screens:** Library (photo grid and albums), Editor, Save.

**Copy the layout, not Adobe's property.** Layout and slider behavior can match. The name, logo, icons and presets must be our own. "Premium" will therefore be a preset pack we make.

## 3. How the engine works

The original photo is never changed. Every edit is a small list of settings, so undo, versions, presets and copy/paste all use the same data.

```
Photo → Denoise → Optics → Geometry and Crop → White balance → Light → Curve
      → Color Mix → Vibrance/Saturation → Color Grading → Texture/Clarity/Dehaze
      → Masks → Lens Blur → Sharpening → Glow, Vignette, Grain → sRGB → Save
```

- While editing: works on a screen-size copy, so sliders stay fast.
- When saving: runs the same steps on the full-size photo, in tiles if it is large.

## 4. Building blocks

| Need | Plan | Licence |
|---|---|---|
| Small JPG | MozJPEG (`@jsquash/jpeg`) | Check at install |
| Smaller PNG, no loss | Oxipng (`@jsquash/oxipng`) | Apache-2.0 |
| Subject and Background masks | BiRefNet lite | MIT |
| Depth mask and Lens Blur | Depth Anything V2 **Small only** | Apache-2.0. The larger sizes are non-commercial |
| Sky and Objects masks | Model still to choose | Must be checked first |
| DNG export | Our own writer from Adobe's public DNG specification | Royalty-free; needs Adobe's notice in the code and documentation |

Avoid RMBG-2.0 for background masks: its licence is non-commercial.
AI models download once, on first use, and then work offline.

## 5. Phases

Each phase ends with something you can use.

| Phase | What gets built | Done when |
|---|---|---|
| **0. Risk tests** | Tiny tests of the hard parts: a DNG preset file, live sliders on your phone, one AI mask | Lightroom opens our DNG and shows the edits; sliders feel smooth |
| **1. Shell and Light** | Lightroom-style screen, open photo, zoom, compare, all Light sliders, Light Curve, undo/redo/reset | You can brighten a photo on your phone |
| **2. Crop and Color** | Crop, Straighten, Rotate, all of Geometry; Temp, Tint, Vibrance, Color Mix, Color Grading | Most everyday edits are possible |
| **3. Save** | JPG, PNG, sRGB, sizes, social templates, Smart compression, before/after preview | You can post to Instagram and Facebook. **First useful version** |
| **4. Presets and reuse** | Create, favorites, amount, copy/paste settings, versions, import, DNG export | A look can be reused and shared |
| **5. Effects, Detail, Optics** | Texture, Clarity, Dehaze, Glow, Vignette, Grain, Sharpening, Noise Reduction, lens fixes | All whole-photo tools work |
| **6. Masking** | Brush, gradients and ranges first; then Subject, Background, Depth, Lens Blur, Sky, Objects | You can edit one area only |
| **7. Library and polish** | Albums, ratings, batch paste and save, install, offline, backup, starter presets | Ready for daily use |

## 6. Save screen

| Step | What happens |
|---|---|
| 1. Pick a size | Original, Custom, or a social template |
| 2. Fit (Stories) | **Fill** crops the photo; **Fit** keeps it whole on a blurred background |
| 3. Convert | Resize once, light sharpening for the new size, convert to sRGB |
| 4. Compress | JPG: tries several quality levels and keeps the smallest that still looks the same. PNG: lossless |
| 5. Clean | Removes camera and location data |
| 6. Preview | Before/after with both file sizes, then Save or Share |

Instagram and Facebook still recompress uploads. This keeps the visible loss small but cannot stop it.

## 7. Risks

| Risk | What we do |
|---|---|
| Our DNG does not load in Lightroom | Tested in Phase 0. Fallback: export an `.xmp` preset, which Lightroom also imports |
| Presets look a little different in Lightroom | Expected: Adobe's exact maths is private. Values carry over, and we tune ours to be close |
| AI masks are slow on older phones | Smaller models; brush and gradients always work |
| Very large photos run out of memory on phones | Tiled saving and a size limit per device |
| The browser clears stored photos | Ask for permanent storage, plus backup export |
| Camera RAW files | Not in the plan. JPG, PNG and WebP first; RAW can be added later |

## 8. Quality checks

- Automatic tests for the slider maths, crop, presets and saved files.
- Reference photos compared after each change, to catch unwanted shifts in the look.
- Each phase tried on a real iPhone or Android phone and on PC.
- Saved files checked for sRGB, exact pixel size and file size.

## 9. Folder layout

```
ezyeditor/
├── index.html            app shell
├── css/                  look and layout
├── js/
│   ├── ui/               top bar, toolbar, panels, sliders, save screen
│   ├── engine/           image steps and shaders
│   ├── tools/            crop, geometry, masks, curve
│   ├── presets/          preset files, XMP and DNG
│   ├── save/             resize, JPG, PNG, templates
│   └── store/            photos, albums, versions
├── vendor/               saved copies of libraries
├── tests/
└── docs                  PLAN.md, FEATURE-LIST.md
```

## 10. Decisions for the owner

| Question | Suggested answer |
|---|---|
| Installable web app, or app store first? | Web app first |
| Who uses it: only you, or the public? | Affects licences and support; the plan is safe for both |
| Final app name? | Must not contain "Lightroom" |
| Add Instagram 3:4 (1080 × 1440)? | Yes. 2026 size guides list it, though they disagree on whether it beats 4:5 |

## Sources

- [jSquash image compression](https://github.com/jamsinclair/jSquash)
- [BiRefNet lite](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX)
- [Depth Anything V2](https://github.com/DepthAnything/Depth-Anything-V2)
- [Adobe DNG patent licence](https://open.windriver.com/info/uni-license-list/licenses/adobe-dng-spec-patent.html)
- [Adobe DNG specification](https://helpx.adobe.com/camera-raw/desktop/dng-and-file-formats/digital-negative.html)
- [Instagram sizes 2026 (Buffer)](https://buffer.com/resources/instagram-image-size/)
