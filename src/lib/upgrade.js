// Brings an older analysed record (schema 1, e.g. from the Python version) up to schema 2 without running the engine.
import { START_FEN } from './board.js';
import { clockData, parseTc } from './clocks.js';
import { classify } from './opening.js';
import { replay } from './pgn.js';
import { tagMistake } from './tagging.js';

export const SCHEMA = 2;
export function upgradeRecord(rec) {
  if ((rec.v || 1) >= SCHEMA) return rec;
  const rp = replay(rec.pgn);
  if (rp.error) return rec;
  const out = { ...rec, plies: rec.plies.map((p) => ({ ...p })) };
  if (rp.startFen === START_FEN) { const f = classify(rp.plies); if (f) out.opening = f; }
  const [base, inc] = parseTc(rp.headers.TimeControl || '');
  out.tcBase = base; out.tcInc = inc;
  const clock = clockData(rp.plies.map((m) => ({ color: m.color, clk: m.clk })), base, inc);
  out.plies.forEach((p, i) => {
    const [clk, spent] = clock[i] || [null, null];
    if (clk != null) p.clk = clk;
    if (spent != null) p.t = spent;
    const m = rp.plies[i];
    if (m && (p.cls === 'mistake' || p.cls === 'blunder')) {
      const best = p.best ? p.best.from + p.best.to : null;
      const reply = rp.plies[i + 1]?.uci || null;
      p.tag = tagMistake(m.fenBefore, m.uci, best, reply);
    }
  });
  out.v = SCHEMA;
  return out;
}

