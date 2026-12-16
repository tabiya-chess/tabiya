// Checks the JavaScript port against the Python original on the 40 sample games (expected values were produced by
// tests/fixtures/parity_dump.py running legacy/server). Regenerate with:
//   PYTHONPATH=legacy/server python3 tests/fixtures/parity_dump.py > tests/fixtures/parity.json
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadOpenings } from './helpers.js';
import { replay } from '../src/lib/pgn.js';
import { classify } from '../src/lib/opening.js';
import { tagMistake } from '../src/lib/tagging.js';
import { clockData, parseTc } from '../src/lib/clocks.js';

const demo = JSON.parse(readFileSync(new URL('../src/data/demo-games.json', import.meta.url), 'utf8')).games;
const py = JSON.parse(readFileSync(new URL('./fixtures/parity.json', import.meta.url), 'utf8'));
loadOpenings();

test('openings, clocks and blunder tags agree with the Python version on every sample game', () => {
  let tags = 0;
  demo.forEach((g, gi) => {
    const rp = replay(g.pgn);
    assert.equal(rp.error, null, g.id);
    assert.equal(rp.plies.length, g.plies.length, g.id);
    assert.deepEqual(classify(rp.plies), py[gi].opening, `opening ${g.id}`);
    const [b, i] = parseTc(rp.headers.TimeControl || '');
    assert.deepEqual(clockData(rp.plies.map((m) => ({ color: m.color, clk: m.clk })), b, i), py[gi].clocks, `clocks ${g.id}`);
    g.plies.forEach((p, k) => {
      if (p.cls !== 'mistake' && p.cls !== 'blunder') return;
      const best = p.best ? p.best.from + p.best.to : null;
      assert.equal(tagMistake(rp.plies[k].fenBefore, rp.plies[k].uci, best, rp.plies[k + 1]?.uci || null), py[gi].tags[k], `${g.id} ply ${k}`);
      tags++;
    });
  });
  assert.ok(tags > 50);
});
