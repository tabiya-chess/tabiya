// Training progress, sound and engine settings live in localStorage. This mirrors them into the database too,
// so a cleared localStorage alone does not lose your training boxes, and so backups can include them.
import { metaGet, metaSet } from './db.js';

const PREFIX = 'tabiya.';
export function readLocalPrefs() {
  const out = {};
  try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(PREFIX)) out[k] = localStorage.getItem(k); } } catch { /* storage unavailable */ }
  return out;
}
export async function mirrorPrefs() { const p = readLocalPrefs(); if (Object.keys(p).length) await metaSet('prefs', p); }

// Fills in keys that are missing locally (never overwrites what is there).
export function applyPrefs(prefs, { overwrite = false } = {}) {
  let n = 0;
  try { for (const [k, v] of Object.entries(prefs || {})) if (k.startsWith(PREFIX) && (overwrite || localStorage.getItem(k) == null)) { localStorage.setItem(k, v); n++; } } catch { /* storage unavailable */ }
  return n;
}
export async function restorePrefs() { return applyPrefs(await metaGet('prefs')); }

export function watchPrefs() {
  const save = () => { mirrorPrefs().catch(() => {}); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });
  window.addEventListener('pagehide', save);
  setInterval(save, 60000);
}
