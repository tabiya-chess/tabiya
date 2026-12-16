import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { initStorage, putAnalysed, putRaw, listAnalysed, getAnalysed, listRaw, accounts, deleteAll, metaGet, metaSet, state } from '../src/lib/db.js';
import { backupBlob, classify, importFiles, importParsed, readJsonFile } from '../src/lib/backup.js';
import { upgradeRecord } from '../src/lib/upgrade.js';
import { loadOpenings } from './helpers.js';
import { readFileSync } from 'node:fs';

loadOpenings();
const demo = JSON.parse(readFileSync(new URL('../src/data/demo-games.json', import.meta.url), 'utf8')).games;
const rec = (i, depth = 16, extra = {}) => ({ ...demo[i], depth, analysedAt: '2026-11-01T10:00:00', ...extra });

test('opens IndexedDB, asks for persistence and saves games', async () => {
  await initStorage();
  assert.equal(state.mode, 'indexeddb');
  await putAnalysed('Me', rec(0)); await putAnalysed('Me', rec(1)); await putRaw('Me', { id: 'r1', pgn: 'x', date: '2026-01-01', time: '00:00' });
  assert.equal((await listAnalysed('me')).length, 2);       // account names are case-insensitive
  assert.equal((await listRaw('ME')).length, 1);
  assert.deepEqual((await accounts()).map((a) => [a.user, a.analysed, a.raw]), [['Me', 2, 1]]);
  assert.equal(await metaGet('knownCount'), 2);
});

test('a shallower analysis never replaces a deeper one', async () => {
  assert.equal(await putAnalysed('Me', rec(0, 12)), false);
  assert.equal((await getAnalysed('Me', demo[0].id)).depth, 16);
  assert.equal(await putAnalysed('Me', rec(0, 20)), true);
  assert.equal((await getAnalysed('Me', demo[0].id)).depth, 20);
});

test('backup round trip into an empty database restores everything', async () => {
  const { blob, name } = await backupBlob({ compress: true });
  assert.match(name, /\.json\.gz$/);
  const file = new File([blob], name);
  const parsed = await readJsonFile(file);
  assert.equal(parsed.format, 'tabiya-backup'); assert.equal(parsed.accounts[0].games.length, 2);
  await deleteAll();
  assert.equal((await listAnalysed('me')).length, 0);
  const r = await importFiles([file], '');
  assert.equal(r.analysed, 2); assert.equal(r.raw, 1);
  assert.equal((await getAnalysed('Me', demo[0].id)).depth, 20);
  const plain = await backupBlob({ compress: false });
  assert.equal((await readJsonFile(new File([plain.blob], plain.name))).accounts.length, 1);
});

test('importing keeps the deeper analysis and the newer one at equal depth', async () => {
  const a = classify([rec(0, 12)], 'Me'), b = classify([rec(0, 20, { analysedAt: '2020-01-01T00:00:00' })], 'Me');
  assert.deepEqual([(await importParsed(a)).kept, (await importParsed(b)).kept], [1, 1]);
  assert.equal((await getAnalysed('Me', demo[0].id)).depth, 20);
});

test('legacy schema-1 games from the Python version are upgraded on import', async () => {
  const pgn = '[Event "t"]\n[White "me"]\n[Black "opp"]\n[TimeControl "600+0"]\n\n1. e4 {[%clk 0:09:58]} e5 {[%clk 0:09:57]} 2. Qh5 {[%clk 0:09:50]} Nc6 {[%clk 0:09:50]} 3. Bc4 {[%clk 0:09:45]} Nf6 {[%clk 0:09:44]} 4. Qxf7# {[%clk 0:09:40]} 1-0';
  const plies = ['best', 'best', 'best', 'best', 'best', 'blunder', 'best'].map((cls, i) => ({ n: i + 1, c: i % 2 ? 'b' : 'w', cls, loss: 0, best: cls === 'blunder' ? { from: 'g8', to: 'h6' } : null }));
  const old = { id: 'old1', date: '2026-01-01', time: '10:00', pgn, v: 1, opening: { eco: '?', name: 'x', full: 'x', plies: 1 }, plies, color: 'b', acc: { w: 99, b: 50 }, counts: {} };
  const up = upgradeRecord(old);
  assert.equal(up.v, 2); assert.equal(up.plies[0].clk, 598); assert.equal(up.plies[2].t, 8);
  assert.equal(up.plies[5].tag, 'allowed-mate');
  assert.equal(up.opening.name, "King's Pawn Game");       // real opening name from the Lichess table
  const parsed = classify({ meta: { player: 'Old' }, games: [old] }, 'x');
  assert.equal(parsed.analysed[0].user, 'Old');
});

test('settings are kept in meta', async () => { await metaSet('user', 'Me'); assert.equal(await metaGet('user'), 'Me'); });
