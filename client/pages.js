// Small helpers shared by the plain pages (profile, board, gallery, prizes).
import { skinCss } from '/lib/world.mjs';
export const $ = id => document.getElementById(id);
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
export async function getJson(url) { const r = await fetch(url); const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Not found'); return j; }
export function frame() {
  fetch('/api/config').then(r => r.json()).then(c => {
    document.querySelectorAll('[data-product]').forEach(e => { e.textContent = c.product; });
    const v = document.getElementById('ver'); if (v) v.textContent = 'v' + c.version;
  }).catch(() => {});
}
export const CHAIN = { bitcoin: 'Bitcoin', ethereum: 'Ethereum', solana: 'Solana' };
export const fmtDate = t => new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
// sprite crop of a free character (same sheets as the game)
export function spriteDiv(skin) {
  const c = skinCss(skin), d = el('div', { class: 'sprite' });
  d.style.backgroundImage = c.image; d.style.backgroundSize = c.size; d.style.backgroundPosition = c.position;
  return d;
}
