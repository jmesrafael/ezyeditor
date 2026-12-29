// Small helpers for building the screens.
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style') for (const [p, x] of Object.entries(v)) e.style.setProperty(p, x);
    else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
  return e;
}

const P = {
  back: '<path d="M20 12H4.500M11 5l-7 7 7 7"/>', down: '<path d="M6 9.500l6 6 6-6"/>', sort: '<path d="M4 6h12M4 11h9M4 16h6M18 9v10M15.500 16.500L18 19l2.500-2.500"/>', select: '<circle cx="12" cy="12" r="8.500"/><path d="M8 12.300l2.800 2.800L16 9.500"/>',
  share: '<circle cx="6.500" cy="12" r="2.400"/><circle cx="17" cy="6" r="2.400"/><circle cx="17" cy="18" r="2.400"/><path d="M8.700 10.900l6.200-3.700M8.700 13.100l6.200 3.700"/>', camera: '<path d="M4 8h3.500L9 5.500h6L16.500 8H20a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13" r="3.600"/>',
  photoadd: '<path d="M20 12V6a2 2 0 00-2-2H5a2 2 0 00-2 2v11a2 2 0 002 2h7"/><path d="M3 16l5-5 5 5 2-2 2 2M18.500 15.500v6M15.500 18.500h6"/><circle cx="14.500" cy="8.500" r="1.300"/>', curve: '<rect x="4" y="4" width="16" height="16" rx="1"/><path d="M4 20c9 0 7-16 16-16"/>',
  mix: '<circle cx="12" cy="8.500" r="4.500"/><circle cx="8.500" cy="14.500" r="4.500"/><circle cx="15.500" cy="14.500" r="4.500"/>', grade: '<circle cx="12" cy="12" r="8.500"/><path d="M12 3.500v17M3.500 12h17"/>', bw: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 20L20 4v14a2 2 0 01-2 2z" fill="currentColor"/>',
  profile: '<rect x="4" y="4" width="11" height="13" rx="1.500"/><path d="M18 7v13H8"/>', undo: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5 5 0 010 10H9"/>', redo: '<path d="M16 5l4 4-4 4"/><path d="M20 9H10a5 5 0 000 10h5"/>',
  save: '<path d="M12 15V4M8 8l4-4 4 4"/><path d="M6 12v7h12v-7"/>', more: '<circle cx="12" cy="5.500" r="1.100" fill="currentColor"/><circle cx="12" cy="12" r="1.100" fill="currentColor"/><circle cx="12" cy="18.500" r="1.100" fill="currentColor"/>',
  versions: '<path d="M4 12a8 8 0 108-8 8 8 0 00-6 2.7L4 9"/><path d="M4 4v5h5M12 8v4l3 2"/>', info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.1"/>',
  crop: '<path d="M7 3v14h14M3 7h14v14"/>', edit: '<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="#1b1b1b"/><circle cx="15" cy="12" r="2" fill="#1b1b1b"/><circle cx="8" cy="17" r="2" fill="#1b1b1b"/>',
  presets: '<circle cx="9.5" cy="12" r="5.5"/><path d="M12 7a5.500 5.500 0 110 10"/><path d="M14 8.500a5.500 5.500 0 010 7"/>',
  light: '<circle cx="12" cy="12" r="3.6"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600L7 7M17 17l1.400 1.400M5.600 18.400L7 17M17 7l1.400-1.400"/>',
  color: '<path d="M10 14.500V5a2 2 0 014 0v9.500a4 4 0 11-4 0z"/><path d="M12 9v8"/>', effects: '<rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="4"/>',
  detail: '<path d="M12 4l8 15H4z"/>', optics: '<ellipse cx="8" cy="12" rx="3.500" ry="7.500"/><path d="M13 4.500c2.500 1.500 2.500 13.500 0 15M17 5.500c2 2 2 11 0 13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>', paste: '<rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5a3 3 0 016 0M9 13l2 2 4-4"/>',
  pencil: '<path d="M5 19l1-4L16 5l3 3L9 18z"/><path d="M14 7l3 3"/>', trash: '<path d="M5 7h14M10 4h4M7 7l1 13h8l1-13"/>', album: '<rect x="4" y="7" width="16" height="13" rx="2"/><path d="M7 4h10"/>', reset: '<path d="M5 12a7 7 0 107-7H7"/><path d="M10 2L7 5l3 3"/>',
  mask: '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 2.600"/><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>', eye: '<path d="M3 12c4-7.500 14-7.500 18 0-4 7.500-14 7.500-18 0z"/><circle cx="12" cy="12" r="2.600"/>', eyeoff: '<path d="M3 12c4-7.500 14-7.500 18 0-4 7.500-14 7.500-18 0zM4 4l16 16"/>',
 
  brush: '<path d="M20 4L10.500 13.500M10 13a3.500 3.500 0 00-3.500 3.500c0 1.500-1 2.500-2.500 3 4.500 1.500 8.500 0 8.500-3.500"/>', linear: '<path d="M4 7h16M4 12h16M4 17h16" stroke-dasharray="none"/><path d="M12 9v6"/>',
  radial: '<circle cx="12" cy="12" r="8" stroke-dasharray="3 2.500"/><circle cx="12" cy="12" r="3"/>', lum: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 010 16z" fill="currentColor"/>',
  picker: '<path d="M13 7l4 4M15 9l-8 8-3 3 1-4 8-8M14 6l2-2a2.500 2.500 0 013.500 3.500L18 10z"/>',
  star: '<path d="M12 4l2.500 5.200 5.500.8-4 4 1 5.700-5-2.700-5 2.700 1-5.700-4-4 5.500-.8z"/>', add: '<path d="M12 5v14M5 12h14"/>', rotate: '<path d="M18 9a7 7 0 10.500 6"/><path d="M19 4v5h-5"/>', swap: '<rect x="4" y="9" width="10" height="11" rx="1"/><path d="M10 5h8a2 2 0 012 2v8"/>',
  import: '<path d="M12 4v11M8 11l4 4 4-4M5 19h14"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', auto: '<path d="M4 20L16 8M14 4v3M19 9h3M18 4l-1.500 1.500"/>', check: '<path d="M5 12l5 5 9-10"/>',
};
export function icon(name) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = P[name] || ''; return s; }
export const iconButton = (name, label, onclick, extra = {}) => h('button', { class: 'icon', type: 'button', 'aria-label': label, title: label, onclick, ...extra }, icon(name));
export const tool = (name, label, onclick, on) => h('button', { class: 'tool' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(!!on), onclick }, icon(name), label);
export const chip = (label, on, onclick, small) => h('button', { class: 'chip' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(!!on), onclick }, label, small && h('small', {}, small));

let timer;
/** Short message. With an action it also shows a button, for example Undo. */
export function toast(text, ms = 2200, action, run) {
  const t = document.getElementById('toast'); t.replaceChildren(text);
  if (action) t.append(h('button', { type: 'button', class: 'textbtn', onclick: () => { t.classList.remove('show'); run(); } }, action));
  t.classList.toggle('act', !!action); t.classList.add('show'); clearTimeout(timer); timer = setTimeout(() => t.classList.remove('show', 'act'), ms);
}

/** Opens a panel from the bottom (phone) or centre (desktop). Returns {body, close}. */
export function sheet(title, { onclose, action } = {}) {
  const layer = document.getElementById('layer'), before = document.activeElement;
  const body = h('div'), box = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('header', {}, h('h2', {}, title), h('div', { style: { display: 'flex' } }, action, iconButton('close', 'Close', () => close()))), body);
  const shade = h('div', { class: 'shade', onpointerdown: (e) => { if (e.target === shade) close(); } }, box);
  const key = (e) => { if (e.key === 'Escape' && layer.lastElementChild === shade) { e.stopPropagation(); close(); } };
  let gone = false;
  function close() { if (gone) return; gone = true; removeEventListener('keydown', key, true); shade.remove(); onclose?.(); before?.focus?.({ preventScroll: true }); }
  addEventListener('keydown', key, true); layer.append(shade); box.querySelector('button')?.focus({ preventScroll: true });
  return { body, close };
}

/** Small question with one text field. Resolves to the text, or null when closed. */
export const ask = (title, value = '', label = 'Name', button = 'Save') => new Promise((ok) => {
  const s = sheet(title, { onclose: () => ok(null) }), input = h('input', { type: 'text', value, maxLength: 60, 'aria-label': label });
  s.body.append(h('form', { onsubmit: (e) => { e.preventDefault(); const v = input.value.trim(); if (!v) return; ok(v); s.close(); } }, h('div', { class: 'field' }, h('span', {}, label), input), h('div', { class: 'actions' }, h('button', { class: 'primary', type: 'submit' }, button))));
  input.focus(); input.select();
});
export const confirmSheet = (title, text, button) => new Promise((ok) => {
  const s = sheet(title, { onclose: () => ok(false) });
  s.body.append(h('p', { class: 'note' }, text), h('div', { class: 'actions' }, h('button', { class: 'plain', onclick: () => s.close() }, 'Cancel'), h('button', { class: 'primary', onclick: () => { ok(true); s.close(); } }, button)));
});
export const menu = (title, items) => { const s = sheet(title); s.body.append(h('div', { class: 'menu' }, items.filter(Boolean).map((i) => h('button', { type: 'button', class: i.danger ? 'danger' : '', disabled: i.disabled, onclick: () => { s.close(); i.run(); } }, icon(i.icon), i.name)))); return s; };
export const size = (n) => n >= 1048576 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
