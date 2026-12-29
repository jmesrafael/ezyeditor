import { app, start } from './app.js';
import { Library } from './ui/library.js';
import { Editor } from './ui/editor.js';

try {
  await start();
  app.screens.library = new Library(document.getElementById('library'));
  app.screens.editor = new Editor(document.getElementById('editor'));
  app.screens.library.show();
  if ('serviceWorker' in navigator && location.protocol === 'https:') offline();
} catch (e) {
  console.error(e); const m = document.getElementById('library');
  m.hidden = false; m.textContent = e.message || 'ezyeditor could not start.'; m.style.padding = '40px';
}

/** Stores the parts that load only when needed, so saving also works offline. */
async function offline() {
  await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
  const late = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'js/main.js', 'js/app.js', 'js/settings.js', 'js/masks.js', 'js/profiles.js', ...['ai', 'mask', 'models', 'worker'].map((n) => `js/ai/${n}.js`), 'js/engine/engine.js', 'js/engine/brush.js', 'js/engine/geometry.js', 'js/engine/shaders.js', 'js/store/db.js', 'js/store/backup.js', 'js/tools/upright.js', 'js/tools/white.js',
    ...['dom', 'editor', 'library', 'looks', 'masking', 'panels', 'presets', 'save', 'sheets'].map((n) => `js/ui/${n}.js`), ...['codec', 'fit', 'icc', 'resize', 'worker'].map((n) => `js/save/${n}.js`), ...['adobe-masks', 'dng', 'import', 'xmp'].map((n) => `js/presets/${n}.js`),
    'vendor/jpeg/mozjpeg_enc.js', 'vendor/jpeg/mozjpeg_enc.wasm', 'vendor/jpeg/mozjpeg_dec.js', 'vendor/jpeg/mozjpeg_dec.wasm', 'vendor/oxipng/squoosh_oxipng.js', 'vendor/oxipng/squoosh_oxipng_bg.wasm'];
  await Promise.allSettled(late.map((u) => fetch(u)));
}
