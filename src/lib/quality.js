// Brilliant and Great: heuristics on top of the engine's best move. Port of legacy/server/quality.py.
import { Chess } from 'chess.js';
import { isCapture, play } from './board.js';
import { victim } from './tagging.js';

export function isSacrifice(beforeFen, move, reply) {
  if (!reply) return false;
  const after = new Chess(beforeFen);
  play(after, move);
  if (!isCapture(after, reply)) return false;
  const lost = victim(after, reply);
  if (lost < 3) return false;
  const won = victim(new Chess(beforeFen), move);
  return won - lost <= -2;
}

export const isBrilliant = (beforeFen, move, reply, { winBefore, afterPawns, mateAfter }) =>
  !mateAfter && winBefore < 80 && afterPawns >= -0.2 && isSacrifice(beforeFen, move, reply);

export const isGreat = ({ winBest, winSecond }) => winBest >= 35 && winBest - winSecond >= 15;
