import { app, start } from './app.js';
import { Library } from './ui/library.js';
import { Editor } from './ui/editor.js';
import { connect, inApp } from './platform.js';
import { toast } from './ui/dom.js';

try {
  await start();
  app.screens.library = new Library(document.getElementById('library'));
  app.screens.editor = new Editor(document.getElementById('editor'));
  app.screens.library.show();
  connect({ back, incoming: (files, failed) => { if (failed) toast(failed > 1 ? `${failed} photos could not be read` : 'The photo could not be read'); if (!files.length) return; const { library, editor } = app.screens; Promise.resolve(editor.photo && editor.close()).then(() => library.add(files)); } });
  if (!inApp && 'serviceWorker' in navigator && location.protocol === 'https:') offline();
} catch (e) {
  console.error(e); const m = document.getElementById('library');
  m.hidden = false; m.textContent = e.message || 'ezyeditor could not start.'; m.style.padding = '40px';
}

/** The phone's Back button: closes the top thing first. False = nothing left to close. */
function back() {
  const layer = document.getElementById('layer'), { library, editor } = app.screens;
  if (layer.childElementCount) { dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return true; }
  return editor.photo ? editor.back() : library.back();
}

/** Stores the parts that load only when needed, so saving also works offline. */
async function offline() {
  await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((ok) => navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }));
  const late = ['./', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'js/main.js', 'js/app.js', 'js/platform.js', 'js/settings.js', 'js/masks.js', 'js/profiles.js', 'js/engine/engine.js', 'js/engine/brush.js', 'js/engine/geometry.js', 'js/engine/shaders.js', 'js/store/db.js', 'js/store/backup.js', 'js/tools/upright.js', 'js/tools/white.js',
    ...['dom', 'editor', 'library', 'looks', 'masking', 'panels', 'presets', 'save', 'sheets'].map((n) => `js/ui/${n}.js`), ...['codec', 'fit', 'icc', 'resize', 'worker'].map((n) => `js/save/${n}.js`), ...['adobe-masks', 'dng', 'import', 'xmp'].map((n) => `js/presets/${n}.js`),
    'vendor/jpeg/mozjpeg_enc.js', 'vendor/jpeg/mozjpeg_enc.wasm', 'vendor/jpeg/mozjpeg_dec.js', 'vendor/jpeg/mozjpeg_dec.wasm', 'vendor/oxipng/squoosh_oxipng.js', 'vendor/oxipng/squoosh_oxipng_bg.wasm'];
  await Promise.allSettled(late.map((u) => fetch(u)));
}
