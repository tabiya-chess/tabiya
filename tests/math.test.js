import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyLoss, moveAccuracy, pawnsFor, shownEv, winPct } from '../src/lib/chessmath.js';

const near = (a, b, tol = 0.1) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);

test('win probability matches the guide', () => {
  near(winPct(1), 59, 0.6); near(winPct(3), 75, 0.6); near(winPct(7), 93, 0.6);
  near(winPct(0), 50, 1e-9);
});
test('accuracy table values from A3', () => {
  near(moveAccuracy(0, -0.3), 88.3); near(moveAccuracy(0, -1), 66.2); near(moveAccuracy(7, 6), 88.0);
});
test('worked example: +0.60 to -0.20 scores 71.8', () => { near(moveAccuracy(0.6, -0.2), 71.8); });
test('class thresholds', () => {
  assert.deepEqual([0.05, 0.1, 0.39, 0.4, 0.99, 1, 1.99, 2, 9].map(classifyLoss),
    ['best', 'good', 'good', 'inaccuracy', 'inaccuracy', 'mistake', 'mistake', 'blunder', 'blunder']);
});
test('scores are seen from the mover and clamped', () => {
  assert.equal(pawnsFor({ cp: 250 }, 'w'), 2.5); assert.equal(pawnsFor({ cp: 250 }, 'b'), -2.5);
  assert.equal(pawnsFor({ cp: 5000 }, 'w'), 15);
  assert.equal(pawnsFor({ mate: 3 }, 'w'), 14.97); assert.equal(pawnsFor({ mate: 3 }, 'b'), -14.97);
  assert.equal(shownEv({ mate: -2 }), -30);
});
