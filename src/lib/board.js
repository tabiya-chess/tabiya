// Small board helpers on top of chess.js (which has no "squares attacked by this piece").
import { Chess } from 'chess.js';

export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FILES = 'abcdefgh';
export const other = (c) => (c === 'w' ? 'b' : 'w');
export const rankOf = (sq) => +sq[1];
const sqAt = (f, r) => (f < 0 || f > 7 || r < 1 || r > 8 ? null : FILES[f] + r);

export const uciParts = (uci) => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined });
export const copy = (fen) => new Chess(fen);

// Plays a UCI move on a Chess instance. Returns the verbose move, or null if illegal.
export function play(chess, uci) {
  try { return chess.move(uciParts(uci)); } catch { return null; }
}

// Squares the piece on `sq` attacks (including squares holding its own pieces).
export function pieceAttacks(chess, sq) {
  const p = chess.get(sq);
  if (!p) return [];
  const f = FILES.indexOf(sq[0]), r = +sq[1], out = [];
  const add = (df, dr) => { const s = sqAt(f + df, r + dr); if (s) out.push(s); };
  if (p.type === 'p') { const d = p.color === 'w' ? 1 : -1; add(-1, d); add(1, d); }
  else if (p.type === 'n') [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]].forEach(([a, b]) => add(a, b));
  else if (p.type === 'k') for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) add(a, b);
  else {
    const dirs = [];
    if (p.type !== 'b') dirs.push([1, 0], [-1, 0], [0, 1], [0, -1]);
    if (p.type !== 'r') dirs.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
    for (const [a, b] of dirs) {
      for (let k = 1; k < 8; k++) {
        const s = sqAt(f + a * k, r + b * k);
        if (!s) break;
        out.push(s);
        if (chess.get(s)) break;
      }
    }
  }
  return out;
}

export const isAttackedBy = (chess, color, sq) => chess.isAttacked(sq, color);
export const kingSquare = (chess, color) => { for (const row of chess.board()) for (const c of row) if (c && c.type === 'k' && c.color === color) return c.square; return null; };

// Is this move (legal in `chess`) a capture, en passant included?
export function isCapture(chess, uci) {
  const { from, to } = uciParts(uci);
  const mover = chess.get(from), target = chess.get(to);
  if (!mover) return false;
  if (target && target.color !== mover.color) return true;
  return mover.type === 'p' && from[0] !== to[0] && !target;   // en passant
}
export const givesCheck = (chess, uci) => { const c = new Chess(chess.fen()); return !!play(c, uci) && c.inCheck(); };
