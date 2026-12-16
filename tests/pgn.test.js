import test from 'node:test';
import assert from 'node:assert/strict';
import { readMoves, replay, splitGames } from '../src/lib/pgn.js';
import { parsePgnFile, formatTc, classFromTc } from '../src/lib/record.js';

const G1 = '[Event "a"]\n[White "me"]\n[Black "you"]\n[Result "1-0"]\n[TimeControl "600+5"]\n\n1. e4 {[%clk 0:09:58.7]} e5 {[%clk 0:09:57]} 2. Qh5 $1 (2. Nf3 Nc6) Nc6 3. Bc4 Nf6?? 4. Qxf7# 1-0\n';
const G2 = '[Event "b"]\n[White "x"]\n[Black "me"]\n[Result "0-1"]\n\n1. d4 d5 0-1\n';

test('splits several games and keeps comments', () => {
  const parts = splitGames(`${G1}\n\n${G2}`);
  assert.equal(parts.length, 2);
  const { moves } = readMoves(parts[0]);
  assert.deepEqual(moves.map((m) => m.san), ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#']);
  assert.equal(moves[0].clk, 598.7); assert.equal(moves[1].clk, 597);
});
test('replay finds illegal moves', () => {
  assert.match(replay('[Event "x"]\n\n1. e4 e4 2. Nf3').error, /illegal/);
  assert.equal(replay(G1).error, null);
  assert.equal(replay(G1).final.isCheckmate(), true);
});
test('PGN import builds records, finds your side and dedupes ids', () => {
  const r = parsePgnFile(`${G1}\n${G2}`, 'me', 'auto');
  assert.equal(r.records.length, 2); assert.equal(r.records[0].color, 'w'); assert.equal(r.records[0].outcome, 'W');
  assert.equal(r.records[0].term, 'Checkmate'); assert.equal(r.records[1].color, 'b'); assert.equal(r.records[1].outcome, 'W');
  assert.equal(parsePgnFile(G1, 'me', 'auto').records[0].id, r.records[0].id);
  const lost = parsePgnFile(G1, 'nobody', 'auto');
  assert.equal(lost.records.length, 0); assert.match(lost.problems[0], /which side/);
});
test('time control helpers', () => {
  assert.equal(formatTc('600+5'), '10+5'); assert.equal(formatTc('1/86400'), 'daily'); assert.equal(classFromTc('180'), 'Blitz');
});
