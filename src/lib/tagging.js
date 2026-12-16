// Why was this move a mistake? Rule-based heuristics, one tag per mistake. Port of legacy/server/tagging.py.
import { Chess } from 'chess.js';
import { VAL, isAttackedBy, isCapture, kingSquare, other, pieceAttacks, play, rankOf, uciParts, givesCheck } from './board.js';

export const TAGS = ['allowed-mate', 'back-rank', 'hung-piece', 'allowed-fork', 'missed-mate', 'missed-capture', 'missed-fork', 'missed-check', 'positional'];

// Value of what a capture takes. `chess` is the position before the move.
export function victim(chess, uci) {
  const { from, to } = uciParts(uci);
  const target = chess.get(to), mover = chess.get(from);
  if (!target) return mover && mover.type === 'p' && from[0] !== to[0] ? 1 : 0;   // en passant
  return VAL[target.type];
}

// Material a capture wins, counting one recapture.
export function captureGain(chess, uci) {
  const v = victim(chess, uci);
  if (v === 0) return 0;
  const { from, to } = uciParts(uci);
  const attacker = chess.get(from);
  if (!attacker) return 0;
  const defended = isAttackedBy(chess, other(chess.turn()), to);
  return v - (defended ? VAL[attacker.type] : 0);
}

// Does the piece on `sq` attack two or more things worth winning, and survive there?
export function isFork(chess, sq, owner) {
  const piece = chess.get(sq);
  if (!piece || piece.color !== owner) return false;
  const enemy = other(owner);
  let hits = 0;
  for (const s of pieceAttacks(chess, sq)) {
    const t = chess.get(s);
    if (!t || t.color !== enemy) continue;
    if (t.type === 'k') hits++;
    else if (VAL[t.type] >= 3 && (VAL[t.type] > VAL[piece.type] || !isAttackedBy(chess, enemy, s))) hits++;
  }
  if (hits < 2) return false;
  return !isAttackedBy(chess, enemy, sq) || isAttackedBy(chess, owner, sq);
}

// `chess` is after a checkmate. True if the king was mated on its own back rank by a rook or queen.
export function isBackRankMate(chess, mated) {
  const king = kingSquare(chess, mated);
  const back = mated === 'w' ? 1 : 8;
  if (!king || rankOf(king) !== back) return false;
  return chess.attackers(king, other(mated)).some((sq) => { const p = chess.get(sq); return p && (p.type === 'r' || p.type === 'q') && rankOf(sq) === back; });
}

// beforeFen: position before the move. played/best/reply are UCI strings (best and reply may be null).
export function tagMistake(beforeFen, played, best, reply, { mateBefore = false, mateAfter = false } = {}) {
  const before = new Chess(beforeFen);
  const mover = before.turn();
  const after = new Chess(beforeFen);
  play(after, played);

  let punished = null;
  if (reply) {
    punished = new Chess(after.fen());
    play(punished, reply);
    if (punished.isCheckmate()) return isBackRankMate(punished, mover) ? 'back-rank' : 'allowed-mate';
  }
  if (mateAfter) return 'allowed-mate';
  if (reply && isCapture(after, reply)) {
    if (victim(after, reply) >= 3 && captureGain(after, reply) >= 2) return 'hung-piece';
  }
  if (punished && isFork(punished, uciParts(reply).to, other(mover))) return 'allowed-fork';

  if (best) {
    const bestBoard = new Chess(beforeFen);
    play(bestBoard, best);
    if (mateBefore || bestBoard.isCheckmate()) return 'missed-mate';
    const playedGain = isCapture(before, played) ? captureGain(before, played) : 0;
    if (isCapture(before, best) && captureGain(before, best) > Math.max(0, playedGain)) return 'missed-capture';
    if (isFork(bestBoard, uciParts(best).to, mover)) return 'missed-fork';
    if (givesCheck(before, best)) return 'missed-check';
  }
  return 'positional';
}
