// Runs a sync / import / analysis job in the browser: downloads from chess.com, analyses with a pool of WASM Stockfish
// workers, and saves every game the moment it is finished.
import { analyseGame } from './analyse.js';
import { mirrorRecord, mirrorStatus } from './backup.js';
import { refreshGames } from './data.js';
import { counts, getAnalysed, listRaw, metaSet, putAnalysed, putRaw, putRawMany } from './db.js';
import { Cancelled, GuardedEngine, PositionStalled, workerSpawn } from './engine/uci.js';
import { ensureOpenings } from './openingData.js';
import { mirrorPrefs } from './prefs.js';
import { ALL_CLASSES, parsePgnFile, safe, skeleton } from './record.js';

export const ENGINE_URL = () => new URL(`${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`, document.baseURI).href;

const IDLE = { phase: 'idle', message: '', done: 0, total: 0, partial: 0, current: null, error: null, eta: null, user: null, saved: 0, analysed: 0 };
let job = { ...IDLE };
const subs = new Set();
const set = (p) => { job = { ...job, ...p }; subs.forEach((f) => f()); };
export const getJob = () => job;
export const subscribeJob = (f) => { subs.add(f); return () => subs.delete(f); };
export const isRunning = () => job.phase === 'syncing' || job.phase === 'analysing';

let cancelFlag = false;
export const cancelRun = () => { cancelFlag = true; };
const cancelled = () => cancelFlag;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, tries = 4) {
  for (let a = 0; a < tries; a++) {
    let r;
    try { r = await fetch(url); } catch { throw new Error('Could not reach chess.com. Check your connection, or import a PGN file instead.'); }
    if (r.status === 429) { await sleep(2000 * (a + 1)); continue; }
    if (r.status === 404) throw new LookupError();
    if (!r.ok) throw new Error(`chess.com answered with an error (${r.status}).`);
    return r.json();
  }
  throw new Error('chess.com is rate limiting requests. Try again in a minute.');
}
class LookupError extends Error {}

async function syncGames(user, start, end, classes) {
  set({ phase: 'syncing', message: 'Looking up your chess.com archives', done: 0, total: 0 });
  let archives;
  try { archives = (await fetchJson(`https://api.chess.com/pub/player/${user.toLowerCase()}/games/archives`)).archives; }
  catch (e) { if (e instanceof LookupError) throw new Error(`chess.com has no player called “${user}”. Check the username.`); throw e; }
  const keep = archives.map((url) => ({ url, ym: url.replace(/\/+$/, '').split('/').slice(-2).join('-') })).filter(({ ym }) => (!start || ym >= start) && (!end || ym <= end));
  let saved = 0;
  for (let k = 0; k < keep.length; k++) {
    if (cancelled()) throw new Cancelled();
    set({ message: `Downloading ${keep[k].ym}`, done: k, total: keep.length });
    const month = await fetchJson(keep[k].url);
    const recs = (month.games || []).map((g) => skeleton(g, user)).filter((r) => r && classes.has(r.cat.toLowerCase()));
    saved += await putRawMany(user, recs);
    for (const r of recs) await mirrorRecord('raw', user, r);
    await sleep(300);
  }
  return saved;
}

// Saves games from pasted or uploaded PGN text. Analysis is started separately with startRun({ ids }).
export async function importPgn(user, text, side = 'auto') {
  const { found, records, problems } = parsePgnFile(text, user, side);
  let imported = 0;
  for (const r of records) { if (await putRaw(user, r)) { imported++; await mirrorRecord('raw', user, r); } }
  await metaSet('user', user);
  return { found, imported, duplicates: records.length - imported, skipped: found - records.length, ids: records.map((r) => r.id), problems };
}

async function selectTodo(req, user, classes) {
  const raws = await listRaw(user), todo = [];
  for (const rec of raws) {
    if (req.ids) { if (!req.ids.includes(rec.id)) continue; }
    else if (rec.source === 'chess.com' || !rec.source) {
      const ym = rec.date.slice(0, 7);
      if ((req.start && ym < req.start) || (req.end && ym > req.end)) continue;
      if (!classes.has(rec.cat.toLowerCase())) continue;
    }
    if (req.skip) { const done = await getAnalysed(user, rec.id); if (done && (done.depth || 0) >= req.depth) continue; }
    todo.push(rec);
  }
  todo.sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));
  return req.limit ? todo.slice(0, req.limit) : todo;
}

async function analyseAll(todo, req, user) {
  ensureOpenings();
  const n = Math.max(1, Math.min(req.workers || 2, todo.length));
  set({ phase: 'analysing', message: `Starting ${n} Stockfish engine${n === 1 ? '' : 's'}`, done: 0, total: todo.length, partial: 0 });
  const spawn = workerSpawn(ENGINE_URL());
  const engines = [];
  const skipped = [];
  let next = 0, finished = 0, name = 'Stockfish';
  const active = new Map();     // worker index -> { label, frac }
  const t0 = Date.now();
  const publish = () => {
    const partial = [...active.values()].reduce((s, a) => s + a.frac, 0);
    const doneEq = finished + partial;
    set({ done: finished, partial, current: [...active.values()].map((a) => a.label).join(' · ') || null, eta: doneEq > 0.05 ? Math.round(((Date.now() - t0) / doneEq) * (todo.length - doneEq) / 1000) : null });
  };
  try {
    for (let i = 0; i < n; i++) engines.push(new GuardedEngine(spawn, { hash: req.hash, cancelled }));
    await Promise.all(engines.map((e) => e.start()));
    name = engines[0].name;
    set({ message: `Analysing ${todo.length} game${todo.length === 1 ? '' : 's'}` });
    await Promise.all(engines.map(async (eng, w) => {
      while (next < todo.length && !cancelled()) {
        const rec = todo[next++];
        const label = `vs ${rec.opp} on ${rec.date}`;
        active.set(w, { label, frac: 0 }); publish();
        try {
          const result = await analyseGame(eng, rec, req.depth, (p, tot) => { active.set(w, { label, frac: p / tot }); publish(); }, cancelled);
          result.engine = name;
          await putAnalysed(user, result, { force: true });
          await mirrorRecord('analysed', user, result);
          set({ analysed: job.analysed + 1 });
        } catch (e) {
          if (e instanceof Cancelled) throw e;
          console.error(e);
          skipped.push(`${label} (${e instanceof PositionStalled ? 'engine stalled' : e.message || e.name})`);
        }
        active.delete(w); finished++; publish();
      }
    }));
  } finally { engines.forEach((e) => e.quit()); }
  if (cancelled()) throw new Cancelled();
  return { skipped, total: todo.length };
}

async function run(req) {
  cancelFlag = false;
  const user = req.user.trim();
  set({ ...IDLE, phase: 'syncing', message: 'Starting', user });
  const classes = new Set((req.classes || []).map((c) => c.toLowerCase()));
  if (!classes.size) ALL_CLASSES.forEach((c) => classes.add(c));
  try {
    await metaSet('user', user);
    let saved = 0;
    if (req.mode === 'both' || req.mode === 'download') {
      saved = await syncGames(user, req.start, req.end, classes);
      if (req.mode === 'download') { set({ phase: 'done', message: `Downloaded ${saved} new games. Press “Analyse downloaded games” when you want them reviewed.`, done: 0, total: 0 }); return; }
    }
    const todo = await selectTodo(req, user, classes);
    if (!todo.length) { set({ phase: 'done', message: `${req.mode === 'both' ? `Downloaded ${saved} new games. ` : ''}Nothing new to analyse for these settings.`, done: 0, total: 0 }); return; }
    const { skipped, total } = await analyseAll(todo, req, user);
    const note = skipped.length ? ` Skipped ${skipped.length} the engine could not finish: ${skipped.slice(0, 3).join('; ')}${skipped.length > 3 ? '…' : ''}.` : '';
    set({ phase: 'done', message: `Analysed ${total - skipped.length} of ${total} games. Everything is saved in this browser.${note}`, current: null, eta: null, partial: 0 });
  } catch (e) {
    if (e instanceof Cancelled) set({ phase: 'cancelled', message: 'Stopped. Games finished so far are saved.', current: null, partial: 0 });
    else { console.error(e); set({ phase: 'error', error: e.message || e.name, current: null }); }
  } finally {
    await refreshGames(user).catch(() => {});
    await mirrorPrefs().catch(() => {});
    const c = await counts(user).catch(() => null);
    if (c) set({ saved: c.raw, analysed: c.analysed });
  }
}

// Starts a run unless one is already going (in this tab or another).

export async function startRun(req) {
  if (isRunning()) throw new Error('A run is already in progress.');

  await mirrorStatus().catch(() => {});

  const browserNavigator =
    typeof navigator !== 'undefined' ? navigator : null;

  let wake = null;

  try {
    wake = await browserNavigator?.wakeLock?.request('screen');
  } catch {
    // Wake lock is optional and may not be available.
  }

  const work = async () => run(req);

  try {
    if (browserNavigator?.locks) {
      await browserNavigator.locks.request(
        'tabiya-run',
        { ifAvailable: true },
        async (lock) => {
          if (!lock) {
            set({
              phase: 'error',
              error: 'Another Tabiya tab is already running an analysis. Use that one, or close it first.'
            });
            return;
          }

          await work();
        }
      );
    } else {
      await work();
    }
  } finally {
    try {
      await wake?.release();
    } catch {
      // Ignore wake lock release errors.
    }
  }
}


export async function loadCounts(user) {
  const c = await counts(user || undefined);
  set({ saved: c.raw, analysed: c.analysed });
}
export { safe };
