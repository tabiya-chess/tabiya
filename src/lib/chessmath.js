// Grading maths. Must stay identical to the numbers documented in Part A of the guide.
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

// Lichess win-probability curve. `pawns` -> percent 0..100.
export const winPct = (pawns) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * pawns * 100)) - 1);

export const moveAccuracy = (before, after) =>
  clamp(103.1668 * Math.exp(-0.04354 * (winPct(before) - winPct(after))) - 3.1669, 0, 100);

export const classifyLoss = (loss) =>
  loss < 0.1 ? 'best' : loss < 0.4 ? 'good' : loss < 1.0 ? 'inaccuracy' : loss < 2.0 ? 'mistake' : 'blunder';

// Engine scores are { cp } or { mate }, always from White's point of view.
export const povScore = (score, color) => (color === 'w' ? score : score.mate != null ? { mate: -score.mate } : { cp: -score.cp });

// Same numbers python-chess gave with mate_score=1500, then clamped to +-15 pawns.
export function pawnsFor(score, color) {
  const s = povScore(score, color);
  const cp = s.mate != null ? (s.mate > 0 ? 1500 - s.mate : -1500 - s.mate) : s.cp;
  return clamp(cp / 100, -15, 15);
}

// What the board and graph show: mate is drawn as +-30.
export function shownEv(score) {
  if (score.mate != null) return score.mate > 0 ? 30 : -30;
  return pawnsFor(score, 'w');
}
export const isMateFor = (score, color) => { const s = povScore(score, color); return s.mate != null && s.mate > 0; };
export const isMatedFor = (score, color) => { const s = povScore(score, color); return s.mate != null && s.mate < 0; };
