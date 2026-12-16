// Per-game analysis: the same procedure and rules as the Python pipeline (see Part A of the guide).
import { Chess } from 'chess.js';
import { START_FEN, play } from './board.js';
import { classifyLoss, isMateFor, isMatedFor, moveAccuracy, pawnsFor, shownEv, winPct } from './chessmath.js';
import { clockData, parseTc } from './clocks.js';
import { classify as classifyOpening } from './opening.js';
import { replay } from './pgn.js';
import { isBrilliant, isGreat } from './quality.js';
import { tagMistake } from './tagging.js';
import { Cancelled } from './engine/uci.js';

export const SCHEMA = 2;
export const CLASS_KEYS = ['book', 'brilliant', 'great', 'best', 'good', 'inaccuracy', 'mistake', 'blunder'];
const r2 = (x) => Math.round(x * 100) / 100;
const mv = (fen, uci) => { const c = new Chess(fen); const m = play(c, uci); return m ? { san: m.san, from: m.from, to: m.to } : null; };

// Other moves nearly as good as the best (within 0.3 pawns), so Training can accept them.
async function alternatives(engine, fen, depth, color, played) {
  const { lines } = await engine.analyse(fen, { depth, multipv: 3 });
  if (!lines.length || !lines[0].pv.length) return [];
  const top = pawnsFor(lines[0].score, color), out = [];
  for (const l of lines.slice(1)) {
    if (!l.pv.length || l.pv[0] === played) continue;
    if (pawnsFor(l.score, color) >= top - 0.3) out.push(mv(fen, l.pv[0]));
  }
  return out.filter(Boolean);
}

async function secondBest(engine, fen, depth, color) {
  const { lines } = await engine.analyse(fen, { depth, multipv: 2 });
  return lines.length >= 2 && lines[1].pv.length ? pawnsFor(lines[1].score, color) : null;
}

// engine: GuardedEngine-like { analyse(fen, {depth, multipv}) -> { lines }, newGame() }
export async function analyseGame(engine, rec, depth, progress = () => {}, cancelled = () => false) {
  const rp = replay(rec.pgn);
  if (rp.error) throw new Error(rp.error);
  const { plies: moves } = rp;
  engine.newGame?.();

  if (rp.startFen === START_FEN) { const found = classifyOpening(moves); if (found) rec = { ...rec, opening: found }; }
  const [base, inc] = parseTc(rp.headers.TimeControl || '');
  const clock = clockData(moves.map((m) => ({ color: m.color, clk: m.clk })), base, inc);
  const bookPlies = rec.opening.plies;

  let beforeInfo = (await engine.analyse(rp.startFen, { depth })).lines[0];
  const plyOut = [], accs = { w: [], b: [] };
  const counts = { w: Object.fromEntries(CLASS_KEYS.map((k) => [k, 0])), b: Object.fromEntries(CLASS_KEYS.map((k) => [k, 0])) };

  for (let i = 0; i < moves.length; i++) {
    if (cancelled()) throw new Cancelled();
    progress(i + 1, moves.length);
    const m = moves[i], color = m.color, side = color;
    const bestUci = beforeInfo.pv[0] || null;
    const bestMove = bestUci ? mv(m.fenBefore, bestUci) : null;
    const before = pawnsFor(beforeInfo.score, color);
    const mateBefore = isMateFor(beforeInfo.score, color);
    const after_ = new Chess(m.fen);

    let reply = null, mateAfter = false, after, ev, afterInfo = null;
    if (after_.isCheckmate()) { after = 15; ev = color === 'w' ? 30 : -30; }
    else if (after_.isStalemate() || after_.isInsufficientMaterial()) { after = 0; ev = 0; }
    else {
      afterInfo = (await engine.analyse(m.fen, { depth })).lines[0];
      after = pawnsFor(afterInfo.score, color); ev = shownEv(afterInfo.score);
      reply = afterInfo.pv[0] || null;
      mateAfter = isMatedFor(afterInfo.score, color);
    }

    const same = bestUci != null && m.uci === bestUci;
    let loss = same ? 0 : Math.min(12, Math.max(0, before - after));
    let cls = same ? 'best' : classifyLoss(loss);
    if (i + 1 <= bookPlies && loss < 0.3) { cls = 'book'; loss = 0; }
    else if (same) {
      const winBefore = winPct(before);
      if (isBrilliant(m.fenBefore, m.uci, reply, { winBefore, afterPawns: after, mateAfter })) cls = 'brilliant';
      else if (winBefore > 3 && winBefore < 97) {
        const second = await secondBest(engine, m.fenBefore, depth, color);
        if (second != null && isGreat({ winBest: winBefore, winSecond: winPct(second) })) cls = 'great';
      }
    }
    counts[side][cls]++;
    if (cls !== 'book') accs[side].push(same ? 100 : moveAccuracy(before, after));

    const ply = {
      n: i + 1, c: side, san: m.san, from: m.from, to: m.to, fen: m.fen, ev: r2(ev), loss: r2(loss), cls,
      best: bestMove && !same && loss >= 0.4 ? bestMove : null,
    };
    if (cls === 'mistake' || cls === 'blunder') {
      ply.tag = tagMistake(m.fenBefore, m.uci, bestUci, reply, { mateBefore, mateAfter });
      if (bestUci && !same) ply.alts = await alternatives(engine, m.fenBefore, depth, color, m.uci);
    }
    const [clk, spent] = clock[i] || [null, null];
    if (clk != null) ply.clk = clk;
    if (spent != null) ply.t = spent;
    plyOut.push(ply);
    if (afterInfo) beforeInfo = afterInfo;
  }
  const avg = (xs) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : 100);
  return { ...rec, acc: { w: avg(accs.w), b: avg(accs.b) }, counts, plies: plyOut, tcBase: base, tcInc: inc, v: SCHEMA, depth, analysedAt: new Date().toISOString().slice(0, 19) };
}

