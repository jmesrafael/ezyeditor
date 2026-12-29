// The Android app gives the page a small bridge (window.EzyAndroid) for saving and sharing,
// because a WebView has no downloads folder of its own. In a browser none of this is used.
const bridge = window.EzyAndroid;
export const inApp = !!bridge;

const STEP = 384 * 1024; // divisible by 3, so the base64 pieces fit together
async function base64(blob) {
  const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(r.error); r.readAsDataURL(blob); });
  return url.slice(url.indexOf(',') + 1);
}
async function send(file, action) {
  const id = bridge.begin(file.name, file.type || 'application/octet-stream'); if (!id) throw new Error('The phone could not make the file. Is the storage full?');
  try {
    for (let at = 0; at < file.size; at += STEP) if (!bridge.write(id, await base64(file.slice(at, at + STEP)))) throw new Error('The phone could not write the file. Is the storage full?');
  } catch (e) { bridge.cancel(id); throw e; }
  const place = bridge.finish(id, action); if (!place) throw new Error('The phone could not store the file.');
  return { id, place };
}

/** Saves into Pictures/ezyeditor or Download/ezyeditor. Returns the place of the last file. */
export async function saveToPhone(files) { let place = ''; for (const f of files) place = (await send(f, 'save')).place; return place; }
export async function shareFromPhone(files) {
  const ids = []; for (const f of files) ids.push((await send(f, 'share')).id);
  if (!bridge.shareFiles(JSON.stringify(ids))) throw new Error('No app was found to share with.');
}

/** back(): true when the page used the Back button. incoming(files, failed): photos shared to the app. */
export function connect({ back, incoming }) {
  window.ezyBack = back;
  window.ezyIncoming = async (list) => {
    const files = [];
    for (const f of list) { try { const r = await fetch(f.url); if (!r.ok) throw new Error(`Could not read it (${r.status})`); const b = await r.blob(); files.push(new File([b], f.name, { type: f.type || b.type })); } catch (e) { console.warn(f.name, e); } }
    incoming(files, list.length - files.length);
  };
  bridge?.ready?.(); if (bridge?.keepEdges) watchEdges();
}

/** Tells Android where the sliders are, so that dragging one from the screen edge does not go Back. */
function watchEdges() {
  let timer, last = '';
  const edges = () => {
    const rows = [...document.querySelectorAll('input[type=range]')].map((e) => e.getBoundingClientRect())
      .filter((b) => b.width && b.bottom > 0 && b.top < innerHeight && (b.left < 48 || b.right > innerWidth - 48))
      .map((b) => (b.top + b.bottom) / 2).slice(0, 5).map((m) => [m - 20, m + 20]);
    const text = JSON.stringify(rows); if (text !== last) bridge.keepEdges(last = text);
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(edges, 120); };
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  addEventListener('scroll', later, true); addEventListener('resize', later); later();
}
