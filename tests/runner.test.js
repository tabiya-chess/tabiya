// Integration: the real job runner (chess.com sync -> pool of WASM Stockfish workers -> IndexedDB -> screens' data store),
// loaded through Vite so Vite-only imports work. The browser's Worker and the chess.com API are stood in for.
import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import { createServer } from 'vite';

const require = createRequire(import.meta.url);
const enginePath = require('stockfish').findEngine('lite-single');
let workers = 0;
globalThis.Worker = class {
  constructor() {
    workers++;
    this.child = spawn(process.execPath, [enginePath], { stdio: ['pipe', 'pipe', 'ignore'] });
    createInterface({ input: this.child.stdout }).on('line', (l) => this.onmessage?.({ data: l }));
  }
  postMessage(c) { this.child.stdin.write(`${c}\n`); }
  terminate() { this.child.kill(); }
};
globalThis.document = { baseURI: 'http://localhost/' };
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, key: (i) => Object.keys(store)[i], get length() { return Object.keys(store).length; } };

const mk = (n, moves) => ({
  url: `https://www.chess.com/game/live/${n}`, rules: 'chess', time_control: '600', time_class: 'rapid', end_time: Date.UTC(2026, 10, n) / 1000,
  white: { username: 'Me', rating: 1100, result: 'win' }, black: { username: `opp${n}`, rating: 1000, result: 'checkmated' },
  pgn: `[Event "Live Chess"]\n[White "Me"]\n[Black "opp${n}"]\n[Result "1-0"]\n[TimeControl "600"]\n\n${moves} 1-0`,
});
const games = [
  mk(1, '1. e4 {[%clk 0:09:58]} e5 {[%clk 0:09:57]} 2. Qh5 {[%clk 0:09:50]} Nc6 {[%clk 0:09:50]} 3. Bc4 {[%clk 0:09:45]} Nf6 {[%clk 0:09:44]} 4. Qxf7# {[%clk 0:09:40]}'),
  mk(2, '1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#'),
  mk(3, '1. e4 e5 2. Qh5 Nc6 3. Bc4 Qe7 4. Qxf7+ Qxf7 5. Bxf7+'),
];
globalThis.fetch = async (url) => {
  if (url.endsWith('/games/archives')) return { ok: true, status: 200, json: async () => ({ archives: ['https://api.chess.com/pub/player/me/games/2026/11'] }) };
  if (url.endsWith('/games/2026/11')) return { ok: true, status: 200, json: async () => ({ games }) };
  return { ok: false, status: 404 };
};

test('download and analyse with two engines, save, and expose the games to the screens', async () => {
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
  try {
    const db = await vite.ssrLoadModule('/src/lib/db.js');
    const stats = await vite.ssrLoadModule('/src/lib/stats.js');
    const runner = await vite.ssrLoadModule('/src/lib/runner.js');
    await db.initStorage();
    await runner.startRun({ user: 'Me', start: '2026-01', end: '2026-12', depth: 6, workers: 2, hash: 16, skip: true, classes: ['rapid'], mode: 'both', limit: null });
    const job = runner.getJob();
    assert.equal(job.phase, 'done', job.error || job.message);
    assert.equal(workers >= 2, true);
    assert.equal((await db.listRaw('me')).length, 3);
    const saved = await db.listAnalysed('me');
    assert.equal(saved.length, 3);
    assert.ok(saved.every((g) => g.v === 2 && g.depth === 6 && /Stockfish/.test(g.engine) && g.plies.length >= 5));
    assert.equal(stats.meta.source, 'real'); assert.equal(stats.games.length, 3);           // screens see them without a reload

    // running again skips everything already analysed at this depth
    await runner.startRun({ user: 'Me', start: '2026-01', end: '2026-12', depth: 6, workers: 2, hash: 16, skip: true, classes: ['rapid'], mode: 'analyse', limit: null });
    assert.match(runner.getJob().message, /Nothing new/);

    // PGN import path
    const imp = await runner.importPgn('Me', `${games[0].pgn.replace('opp1', 'zed')}`, 'auto');
    assert.equal(imp.imported, 1);
    // cancel mid-run keeps what is saved
    const p = runner.startRun({ user: 'Me', depth: 6, workers: 1, hash: 16, skip: true, mode: 'analyse', ids: imp.ids, limit: null });
    runner.cancelRun(); await p;
    assert.ok(['cancelled', 'done'].includes(runner.getJob().phase));
    assert.equal((await db.listAnalysed('me')).length >= 3, true);
  } finally { await vite.close(); }
});
