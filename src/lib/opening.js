// Opening names from the Lichess chess-openings data (CC0), matched by position so transpositions are found.
import { Chess } from 'chess.js';

const key = (fen) => fen.split(' ').slice(0, 4).join(' ');   // pieces, side to move, castling, en passant (only when capturable)
let table = null;

// texts: the contents of the a..e .tsv files (header row: eco, name, pgn).
export function buildTable(texts) {
  const t = new Map();
  for (const text of texts) {
    for (const line of text.split('\n').slice(1)) {
      const parts = line.replace(/\r$/, '').split('\t');
      if (parts.length < 3) continue;
      const [eco, name] = parts;
      const sans = parts[2].replace(/\d+\.+/g, ' ').split(/\s+/).filter(Boolean);
      const c = new Chess();
      try { for (const s of sans) c.move(s); } catch { continue; }
      const k = key(c.fen());
      if (!t.has(k)) t.set(k, [eco, name]);
    }
  }
  return t;
}
export function setTable(t) { table = t; }
export const hasTable = () => !!table;

// plies: replayed plies from the standard start position. Returns null when no named line is reached.
export function classify(plies, t = table) {
  if (!t) return null;
  let found = null;
  plies.slice(0, 40).forEach((p, i) => { const hit = t.get(key(p.fen)); if (hit) found = [i + 1, hit]; });
  if (!found) return null;
  const [ply, [eco, name]] = found;
  const i = name.indexOf(':');
  const family = i < 0 ? name : name.slice(0, i), variation = i < 0 ? '' : name.slice(i + 1);
  return { eco, name: family.trim(), full: name, variation: variation.trim(), plies: ply };
}
