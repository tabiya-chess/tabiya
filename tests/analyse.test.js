import test from 'node:test';
import assert from 'node:assert/strict';
import { loadOpenings, nodeSpawn } from './helpers.js';
import { GuardedEngine, UciEngine, parseInfo } from '../src/lib/engine/uci.js';
import { analyseGame } from '../src/lib/analyse.js';
import { parsePgnFile } from '../src/lib/record.js';

loadOpenings();

test('parseInfo reads scores from White\'s point of view', () => {
  const l = 'info depth 12 seldepth 19 multipv 2 score cp -30 nodes 5 pv e7e6 d2d4';
  assert.deepEqual(parseInfo(l, 'b'), { multipv: 2, depth: 12, score: { cp: 30 }, pv: ['e7e6', 'd2d4'], bound: null });
  assert.deepEqual(parseInfo('info depth 3 score mate 2 pv a1a2', 'w').score, { mate: 2 });
  assert.equal(parseInfo('info string hello', 'w'), null);
});

test('real Stockfish (WASM) finds the position evaluation and a best move', async () => {
  const e = await new UciEngine(nodeSpawn).start();
  const { lines } = await e.analyse('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', { depth: 8, multipv: 2 });
  assert.equal(lines.length, 2); assert.ok(lines[0].pv.length > 0); assert.match(e.name, /Stockfish/);
  e.terminate();
});

test('a blundered mate in four moves is graded and tagged', async () => {
  const pgn = '[Event "t"]\n[White "me"]\n[Black "opp"]\n[Result "1-0"]\n[TimeControl "600+0"]\n\n1. e4 {[%clk 0:09:58]} e5 {[%clk 0:09:57]} 2. Qh5 {[%clk 0:09:50]} Nc6 {[%clk 0:09:50]} 3. Bc4 {[%clk 0:09:45]} Nf6 {[%clk 0:09:44]} 4. Qxf7# {[%clk 0:09:40]} 1-0';
  const { records } = parsePgnFile(pgn, 'opp', 'auto');          // you are Black and you blunder
  const eng = await new GuardedEngine(nodeSpawn, { hash: 16 }).start();
  const seen = [];
  const out = await analyseGame(eng, records[0], 10, (p, n) => seen.push([p, n]), () => false);
  eng.quit();
  assert.equal(out.plies.length, 7); assert.equal(out.v, 2); assert.equal(out.depth, 10);
  assert.deepEqual(seen.at(-1), [7, 7]);
  const blunder = out.plies[5];                                    // 3...Nf6
  assert.equal(blunder.cls, 'blunder'); assert.equal(blunder.tag, 'allowed-mate'); assert.ok(blunder.best);
  assert.equal(out.plies[6].ev, 30);                               // mate on the board
  assert.equal(out.plies[0].cls, 'book');
  assert.equal(out.plies[0].clk, 598); assert.equal(out.plies[2].t, 8);
  for (const side of ['w', 'b']) assert.equal(Object.values(out.counts[side]).reduce((a, b) => a + b, 0), side === 'w' ? 4 : 3);
  assert.ok(out.acc.b < out.acc.w);
});

test('a hung engine is restarted once, then the position is reported as stalled', async () => {
  let spawns = 0;
  const silent = () => { spawns++; let cb = () => {}; return { send: (c) => { if (c === 'uci') cb('uciok'); if (c === 'isready') cb('readyok'); }, onLine: (f) => { cb = f; }, terminate() {} }; };
  const g = new GuardedEngine(silent, { cap: 30, grace: 30 });
  await g.start();
  await assert.rejects(g.analyse('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { depth: 5 }), { name: 'PositionStalled' });
  assert.equal(spawns, 2);
});
