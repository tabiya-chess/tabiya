// PGN reading: split a file into games, read headers and mainline moves with clock comments, and replay them.
import { Chess } from 'chess.js';
import { parseClk } from './clocks.js';
import { START_FEN } from './board.js';

const HEADER = /^\s*\[(\w+)\s+"((?:[^"\\]|\\.)*)"\]\s*$/;

export function splitGames(text) {
  const games = [];
  let cur = [], sawMoves = false;
  for (const line of String(text).replace(/\r\n?/g, '\n').split('\n')) {
    const isHeader = HEADER.test(line);
    if (isHeader && sawMoves) { games.push(cur.join('\n')); cur = []; sawMoves = false; }
    if (!isHeader && line.trim() && !line.startsWith('%')) sawMoves = true;
    cur.push(line);
  }
  if (cur.join('').trim()) games.push(cur.join('\n'));
  return games.filter((g) => g.trim());
}

export function readHeaders(text) {
  const h = {};
  for (const line of text.split('\n')) { const m = HEADER.exec(line); if (m) h[m[1]] = m[2].replace(/\\(.)/g, '$1'); else if (line.trim() && !line.startsWith('[')) break; }
  return h;
}

// Mainline tokens: [{ san, clk }]. Variations, NAGs and comments are skipped; clock comments are kept.
export function readMoves(text) {
  const body = text.split('\n').filter((l) => !HEADER.test(l) && !l.startsWith('%')).join('\n');
  const moves = [];
  let i = 0, depth = 0, result = null;
  const n = body.length;
  while (i < n) {
    const ch = body[i];
    if (ch === '{') {
      const end = body.indexOf('}', i);
      const comment = body.slice(i + 1, end < 0 ? n : end);
      if (depth === 0 && moves.length) { const c = parseClk(comment); if (c != null) moves[moves.length - 1].clk = c; }
      i = end < 0 ? n : end + 1;
    } else if (ch === ';') { const e = body.indexOf('\n', i); i = e < 0 ? n : e + 1; }
    else if (ch === '(') { depth++; i++; }
    else if (ch === ')') { depth = Math.max(0, depth - 1); i++; }
    else if (/\s/.test(ch)) i++;
    else {
      let j = i;
      while (j < n && !/[\s{(;)]/.test(body[j])) j++;
      let tok = body.slice(i, j);
      i = j;
      if (depth) continue;
      if (/^\$\d+$/.test(tok)) continue;
      if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) { result = tok; continue; }
      tok = tok.replace(/^\d+\.+/, '');
      if (!tok || /^\.+$/.test(tok)) continue;
      moves.push({ san: tok.replace(/[!?]+$/, ''), clk: null });
    }
  }
  return { moves, result };
}

// Replays the mainline with chess.js. Returns { headers, startFen, plies, error, result, final } where each ply has
// { san, from, to, promotion, uci, color, fenBefore, fen, clk }.
export function replay(text) {
  const headers = readHeaders(text);
  const { moves, result } = readMoves(text);
  const startFen = headers.FEN && headers.SetUp !== '0' ? headers.FEN : START_FEN;
  let chess;
  try { chess = new Chess(startFen); } catch { return { headers, startFen, plies: [], error: 'bad starting position', result, final: null }; }
  const plies = [];
  let error = null;
  for (const m of moves) {
    const fenBefore = chess.fen(), color = chess.turn();
    let mv;
    try { mv = chess.move(m.san); } catch { mv = null; }
    if (!mv) { error = `illegal or unreadable move ${m.san} (move ${Math.floor(plies.length / 2) + 1})`; break; }
    plies.push({ san: mv.san, from: mv.from, to: mv.to, promotion: mv.promotion, uci: mv.from + mv.to + (mv.promotion || ''), color, fenBefore, fen: chess.fen(), clk: m.clk });
  }
  return { headers, startFen, plies, error, result: headers.Result || result || '*', final: chess };
}
