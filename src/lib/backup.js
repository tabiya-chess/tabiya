// Getting your games out of the browser and back in: one-file backups, a live mirror to a folder on your disk
// (Chromium browsers), and import of backups, per-game JSON files and data from the old Python version.
import { accounts, getAnalysed, listAnalysedWithUser, listRawWithUser, metaGet, metaSet, putAnalysed, putRaw } from './db.js';
import { applyPrefs, readLocalPrefs } from './prefs.js';
import { upgradeRecord } from './upgrade.js';
import { safe } from './record.js';

export const FORMAT = 'tabiya-backup';
const stamp = () => new Date().toISOString().slice(0, 10);

// ------------------------------------------------------------ one-file backup
export async function buildBackup() {
  const byUser = new Map();
  const slot = (user) => { if (!byUser.has(user)) byUser.set(user, { user, games: [], raw: [] }); return byUser.get(user); };
  for (const { user, rec } of await listAnalysedWithUser()) slot(user).games.push(rec);
  for (const { user, rec } of await listRawWithUser()) slot(user).raw.push(rec);
  return { format: FORMAT, version: 1, createdAt: new Date().toISOString(), accounts: [...byUser.values()], prefs: readLocalPrefs() };
}

async function gzip(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).blob();
}
export async function backupBlob({ compress = true } = {}) {
  const text = JSON.stringify(await buildBackup());
  if (compress && typeof CompressionStream !== 'undefined') return { blob: await gzip(text), name: `tabiya-backup-${stamp()}.json.gz` };
  return { blob: new Blob([text], { type: 'application/json' }), name: `tabiya-backup-${stamp()}.json` };
}
export function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export async function downloadBackup(opts) {
  const { blob, name } = await backupBlob(opts);
  downloadBlob(blob, name);
  await markBackup('download');
  return name;
}
export async function markBackup(how) { await metaSet('lastBackup', { at: new Date().toISOString(), how }); }

// ------------------------------------------------------------ reading files
export async function readJsonFile(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  let text;
  if (buf[0] === 0x1f && buf[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open .gz files. Unzip it first.');
    text = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  } else text = new TextDecoder().decode(buf);
  return JSON.parse(text);
}

const isAnalysed = (o) => o && typeof o === 'object' && Array.isArray(o.plies) && typeof o.pgn === 'string' && o.id;
const isRaw = (o) => o && typeof o === 'object' && !Array.isArray(o.plies) && typeof o.pgn === 'string' && o.id;

// Sorts parsed JSON into { analysed: [{user, rec}], raw: [{user, rec}], prefs }.
export function classify(json, defaultUser) {
  const out = { analysed: [], raw: [], prefs: null, unknown: 0 };
  const visit = (o, user) => {
    if (Array.isArray(o)) return o.forEach((x) => visit(x, user));
    if (!o || typeof o !== 'object') { out.unknown++; return; }
    if (o.format === FORMAT) {
      out.prefs = o.prefs || null;
      (o.accounts || []).forEach((a) => { (a.games || []).forEach((g) => visit(g, a.user)); (a.raw || []).forEach((g) => visit(g, a.user)); });
    } else if (Array.isArray(o.games) && !o.pgn) o.games.forEach((g) => visit(g, o.meta?.player || user));   // shape of the old /api/games
    else if (isAnalysed(o)) out.analysed.push({ user: user || defaultUser, rec: o });
    else if (isRaw(o)) out.raw.push({ user: user || defaultUser, rec: o });
    else out.unknown++;
  };
  visit(json, null);
  return out;
}

// Writes parsed contents into the database. Keeps the deeper analysis when a game already exists.
export async function importParsed(parsed, { onProgress } = {}) {
  const res = { analysed: 0, kept: 0, raw: 0, prefs: 0, skipped: parsed.unknown || 0, problems: [] };
  let i = 0;
  for (const { user, rec } of parsed.analysed) {
    onProgress?.(++i, parsed.analysed.length);
    if (!user) { res.skipped++; continue; }
    try {
      const old = await getAnalysed(user, rec.id);
      const fresh = upgradeRecord(rec);
      if (old && ((old.depth || 0) > (fresh.depth || 0) || ((old.depth || 0) === (fresh.depth || 0) && (old.analysedAt || '') >= (fresh.analysedAt || '')))) { res.kept++; continue; }
      await putAnalysed(user, fresh, { force: true });
      res.analysed++;
    } catch (e) { res.skipped++; if (res.problems.length < 5) res.problems.push(`${rec.id}: ${e.message}`); }
  }
  for (const { user, rec } of parsed.raw) { if (user && await putRaw(user, rec)) res.raw++; }
  if (parsed.prefs) res.prefs = applyPrefs(parsed.prefs);
  return res;
}

export async function importFiles(files, defaultUser, opts) {
  const total = { analysed: 0, kept: 0, raw: 0, prefs: 0, skipped: 0, problems: [], files: 0 };
  for (const f of files) {
    try {
      const parsed = classify(await readJsonFile(f), defaultUser);
      const r = await importParsed(parsed, opts);
      for (const k of ['analysed', 'kept', 'raw', 'prefs', 'skipped']) total[k] += r[k];
      total.problems.push(...r.problems); total.files++;
    } catch (e) { total.skipped++; if (total.problems.length < 5) total.problems.push(`${f.name || f.path || 'file'}: ${e.message}`); }
  }
  return total;
}

// ------------------------------------------------------------ folder mirror (File System Access API)
export const folderSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;
let cached = { handle: null, granted: false };

async function permission(handle, ask) {
  try {
    const opts = { mode: 'readwrite' };
    if ((await handle.queryPermission(opts)) === 'granted') return 'granted';
    if (ask && (await handle.requestPermission(opts)) === 'granted') return 'granted';
    return 'prompt';
  } catch { return 'denied'; }
}

export async function mirrorStatus({ ask = false } = {}) {
  if (!folderSupported()) return { supported: false, state: 'unsupported' };
  const handle = await metaGet('mirrorHandle');
  if (!handle) { cached = { handle: null, granted: false }; return { supported: true, state: 'off' }; }
  const p = await permission(handle, ask);
  cached = { handle, granted: p === 'granted' };
  return { supported: true, state: p === 'granted' ? 'on' : 'needs-permission', name: handle.name, last: await metaGet('lastMirror') };
}
export async function chooseFolder() {
  const handle = await window.showDirectoryPicker({ mode: 'readwrite', id: 'tabiya-backup' });
  await metaSet('mirrorHandle', handle);
  return mirrorStatus({ ask: true });
}
export async function stopMirror() { await metaSet('mirrorHandle', null); cached = { handle: null, granted: false }; }

async function dir(root, parts) { let d = root; for (const p of parts) d = await d.getDirectoryHandle(p, { create: true }); return d; }
async function writeFile(root, parts, name, text) {
  const f = await (await dir(root, parts)).getFileHandle(name, { create: true });
  const w = await f.createWritable();
  await w.write(text); await w.close();
}

// Called after every saved game. Returns false (and never throws) when the mirror is off or not permitted.
export async function mirrorRecord(kind, user, rec) {
  if (!cached.granted || !cached.handle) return false;
  try { await writeFile(cached.handle, [kind, safe(user)], `${rec.id}.json`, JSON.stringify(rec)); return true; }
  catch { cached.granted = false; return false; }
}
export async function mirrorAll(onProgress) {
  const st = await mirrorStatus({ ask: true });
  if (st.state !== 'on') throw new Error('Tabiya needs permission to write to the backup folder.');
  const a = await listAnalysedWithUser(), r = await listRawWithUser();
  const all = [...a.map((x) => ['analysed', x]), ...r.map((x) => ['raw', x])];
  let n = 0;
  for (const [kind, { user, rec }] of all) { await mirrorRecord(kind, user, rec); onProgress?.(++n, all.length); }
  const info = { at: new Date().toISOString(), count: a.length };
  await metaSet('lastMirror', info); await markBackup('folder');
  return info;
}

// Every .json file under the chosen folder (any depth), as File-like objects.
export async function readFolderFiles(handle) {
  const out = [];
  const walk = async (d) => { for await (const [name, h] of d.entries()) { if (h.kind === 'directory') await walk(h); else if (/\.json(\.gz)?$/i.test(name)) out.push(await h.getFile()); } };
  await walk(handle);
  return out;
}
export async function restoreFromFolder(defaultUser, opts) {
  let handle = await metaGet('mirrorHandle');
  if (!handle) handle = await window.showDirectoryPicker({ mode: 'read' });
  const files = await readFolderFiles(handle);
  return importFiles(files, defaultUser, opts);
}

// ------------------------------------------------------------ health
export async function health() {
  const accs = await accounts();
  const last = await metaGet('lastBackup');
  const games = (await listAnalysedWithUser()).map((x) => x.rec);
  const since = last ? games.filter((g) => (g.analysedAt || '') > last.at.slice(0, 19)).length : games.length;
  return { accounts: accs, lastBackup: last || null, unbackedUp: since, total: games.length };
}
