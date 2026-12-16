// Generates src/data/demo-games.json: 48 synthetic games that follow the same shape
// the real backend (python-chess + Stockfish) will return.
//
// The "engine" here is a tiny material-only search, so blunders are real hung pieces,
// but evaluations are NOT Stockfish's. Replace this file's output with real analysis later.
import { Chess } from 'chess.js';
import fs from 'node:fs';

const VAL = { p: 1, n: 3, b: 3.2, r: 5, q: 9, k: 0 };

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r) => { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];

function materialStm(ch) {
  let s = 0;
  for (const row of ch.board()) for (const p of row) if (p) s += (p.color === 'w' ? 1 : -1) * VAL[p.type];
  return ch.turn() === 'w' ? s : -s;
}
const gainOf = (m) => (m.captured ? VAL[m.captured] : 0) + (m.promotion ? VAL[m.promotion] - 1 : 0);

function qs(ch, mat, alpha, beta, d) {
  if (mat >= beta) return mat;
  if (mat > alpha) alpha = mat;
  if (d === 0) return mat;
  const caps = ch.moves({ verbose: true }).filter((m) => m.captured || m.promotion);
  caps.sort((a, b) => gainOf(b) - gainOf(a));
  for (const m of caps) {
    ch.move({ from: m.from, to: m.to, promotion: m.promotion });
    const sc = -qs(ch, -(mat + gainOf(m)), -beta, -alpha, d - 1);
    ch.undo();
    if (sc >= beta) return sc;
    if (sc > alpha) alpha = sc;
  }
  return alpha;
}

function scoreMove(ch, mat, m) {
  ch.move({ from: m.from, to: m.to, promotion: m.promotion });
  let v;
  if (ch.isCheckmate()) v = 100;
  else if (ch.isStalemate() || ch.isInsufficientMaterial()) v = 0;
  else v = -qs(ch, -(mat + gainOf(m)), -99, 99, 2);
  const key = ch.fen().split(' ').slice(0, 4).join(' ');
  ch.undo();
  return { v, key };
}

const centrality = (sq) => 3 - Math.max(Math.abs(sq.charCodeAt(0) - 97 - 3.5), Math.abs(+sq[1] - 1 - 3.5)) + 0.5;
function bias(m, ply) {
  let b = 0.18 * centrality(m.to);
  const backRank = m.color === 'w' ? '1' : '8';
  if (ply < 30 && (m.piece === 'n' || m.piece === 'b') && m.from[1] === backRank) b += 0.9;
  if (m.flags.includes('k') || m.flags.includes('q')) b += 1.2;
  if (ply < 30 && m.piece === 'q' && !m.captured) b -= 0.8;
  if (m.piece === 'k' && !m.flags.includes('k') && !m.flags.includes('q') && ply < 70) b -= 1.0;
  if (ply < 16 && m.piece === 'p' && 'abgh'.includes(m.from[0])) b -= 0.5;
  if (m.san.endsWith('+')) b += 0.3;
  return b;
}

const OPENINGS = {
  w: [
    { eco: 'C50', name: 'Italian Game', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6', w: 4 },
    { eco: 'D02', name: 'London System', moves: 'd4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6 Bg3 O-O', w: 3 },
    { eco: 'C45', name: 'Scotch Game', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6', w: 2 },
    { eco: 'A20', name: 'English Opening', moves: 'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5', w: 2 },
    { eco: 'C26', name: 'Vienna Game', moves: 'e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4 Nf3 Be7', w: 1 },
  ],
  b: [
    { eco: 'B90', name: 'Sicilian Defense, Najdorf', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6', w: 4 },
    { eco: 'C00', name: 'French Defense', moves: 'e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7', w: 3 },
    { eco: 'B12', name: 'Caro-Kann Defense', moves: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5', w: 2 },
    { eco: 'D37', name: "Queen's Gambit Declined", moves: 'd4 d5 c4 e6 Nc3 Nf6 Nf3 Be7 Bf4 O-O', w: 2 },
    { eco: 'E60', name: "King's Indian Defense", moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O', w: 2 },
    { eco: 'B07', name: 'Pirc Defense', moves: 'e4 d6 d4 Nf6 Nc3 g6 Nf3 Bg7 Be2 O-O', w: 1 },
  ],
};
function weighted(r, list) {
  const total = list.reduce((s, o) => s + o.w, 0);
  let x = r() * total;
  for (const o of list) { if ((x -= o.w) < 0) return o; }
  return list[0];
}

const OPPONENTS = ['knightmare_77', 'pawnstorm_ra', 'e4_forever', 'quietmove', 'bishopbaba', 'castle_early', 'rookroller', 'zugzwang_zen', 'tempo_tiger', 'fianchetto_k', 'blunderbus', 'gambit_guy', 'endgame_ed', 'skewer_sam', 'outpost_o', 'mate_in_two', 'passedpawn9', 'hypermodern', 'kingwalk_kv', 'dark_square', 'pin_and_win', 'long_diagonal', 'trade_queens', 'back_rank_bob', 'open_file_ofe', 'minor_piece', 'prophylaxis', 'zwischenzug', 'smothered', 'discovered_d', 'fork_lift', 'stalemate_trick', 'en_passant_ep', 'doubled_pawns', 'isolani', 'opposition_op', 'triangulate', 'lucena_l', 'philidor_p', 'windmill_wm', 'sac_the_exch', 'rapid_ravi', 'blitz_bhai', 'clock_dumper', 'increment_ink', 'flag_fall', 'time_scramble', 'last_second'];

const CLS_LIMITS = [[0.1, 'best'], [0.4, 'good'], [1.0, 'inaccuracy'], [2.0, 'mistake'], [Infinity, 'blunder']];
const classify = (loss) => CLS_LIMITS.find(([lim]) => loss < lim)[1];

// Lichess-style win percentage and per-move accuracy.
const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
const moveAcc = (best, actual) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * (winPct(best * 100) - winPct(actual * 100))) - 3.1669));

function playGame(seed, spec) {
  const r = rng(seed);
  const ch = new Chess();
  const line = spec.opening.moves.split(' ');
  const plies = [];
  const seen = new Set();
  let drift = 0;
  let result = null, term = null;
  const sigma = { u: 0.3, o: 0.3 };
  const lapse = { u: spec.userLapse, o: spec.oppLapse };

  for (let i = 0; i < 118 && !ch.isGameOver(); i++) {
    const color = ch.turn();
    const isUser = color === spec.color;
    const mat = materialStm(ch);
    const legal = ch.moves({ verbose: true });
    const inBook = i < line.length;
    let chosen, bestM, bestScore, bestBiased, chosenBias, chosenScore;

    const scored = legal.map((m) => { const s = scoreMove(ch, mat, m); return { m, v: s.v, key: s.key, b: bias(m, i) - (seen.has(s.key) ? 1.2 : 0) }; });
    const top = scored.reduce((a, c) => (c.v + c.b > a.v + a.b ? c : a));
    bestBiased = top;

    if (inBook) {
      chosen = scored.find((s) => s.m.san === line[i]);
      if (!chosen) throw new Error(`Book move ${line[i]} illegal at ply ${i} (${spec.opening.name})`);
    } else if (r() < (isUser ? lapse.u : lapse.o)) {
      chosen = scored[Math.floor(r() * scored.length)];
    } else {
      const sg = isUser ? sigma.u : sigma.o;
      chosen = scored.reduce((a, c) => { const sc = c.v + c.b + gauss(r) * sg; return !a || sc > a.s ? { ...c, s: sc } : a; }, null);
    }
    const topMat = scored.reduce((a, c) => Math.max(a, c.v), -999);
    bestM = scored.filter((s) => s.v >= topMat - 0.01).reduce((a, c) => (c.b > a.b ? c : a));
    bestScore = bestM.v;
    chosenScore = chosen.v;
    chosenBias = chosen.b;

    ch.move({ from: chosen.m.from, to: chosen.m.to, promotion: chosen.m.promotion });
    seen.add(chosen.key);

    const sign = color === 'w' ? 1 : -1;
    const prevDrift = drift;
    drift = Math.max(-1.2, Math.min(1.2, drift * 0.9 + gauss(r) * 0.16));
    const driftLoss = Math.max(0, -(sign * (drift - prevDrift)));
    const matLoss = Math.max(0, bestScore - chosenScore);
    const posLoss = Math.max(0, bestM.b - chosenBias) * 0.35;
    let loss = inBook ? 0 : matLoss + posLoss + driftLoss;
    loss = Math.min(loss, 12);
    let ev = sign * chosenScore + drift;
    ev = Math.max(-15, Math.min(15, ev));
    if (ch.isCheckmate()) ev = sign * 30;

    plies.push({
      n: i + 1, c: color, san: chosen.m.san, from: chosen.m.from, to: chosen.m.to, fen: ch.fen(),
      ev: +ev.toFixed(2), loss: +loss.toFixed(2), cls: inBook ? 'book' : classify(loss),
      best: !inBook && loss >= 0.4 && bestM.m.san !== chosen.m.san ? { san: bestM.m.san, from: bestM.m.from, to: bestM.m.to } : null,
      _bestEv: bestScore,
    });

    // Resignation when hopelessly behind.
    const m2 = materialStm(ch) * (ch.turn() === 'w' ? 1 : -1); // white perspective
    if (i > 30 && Math.abs(m2) >= 8 && !ch.isGameOver()) { result = m2 > 0 ? '1-0' : '0-1'; term = 'Resignation'; break; }
  }

  if (!result) {
    if (ch.isCheckmate()) { result = ch.turn() === 'w' ? '0-1' : '1-0'; term = 'Checkmate'; }
    else if (ch.isDraw()) { result = '1/2-1/2'; term = ch.isStalemate() ? 'Stalemate' : ch.isThreefoldRepetition() ? 'Repetition' : 'Draw'; }
    else {
      const w = materialStm(ch) * (ch.turn() === 'w' ? 1 : -1);
      if (w >= 2.5) { result = '1-0'; term = 'Timeout'; }
      else if (w <= -2.5) { result = '0-1'; term = 'Timeout'; }
      else { result = '1/2-1/2'; term = 'Agreed draw'; }
    }
  }
  return { plies, result, term, ch };
}

function summarize(plies) {
  const out = { w: { acc: 0, n: 0, counts: {} }, b: { acc: 0, n: 0, counts: {} } };
  for (const side of ['w', 'b']) for (const k of ['book', 'best', 'good', 'inaccuracy', 'mistake', 'blunder']) out[side].counts[k] = 0;
  for (const p of plies) {
    const o = out[p.c];
    o.counts[p.cls]++;
    if (p.cls !== 'book') { o.acc += moveAcc(p._bestEv, p._bestEv - p.loss); o.n++; }
  }
  return {
    acc: { w: out.w.n ? +(out.w.acc / out.w.n).toFixed(1) : 100, b: out.b.n ? +(out.b.acc / out.b.n).toFixed(1) : 100 },
    counts: { w: out.w.counts, b: out.b.counts },
  };
}

const N = +(process.env.N || 40);
const r0 = rng(20261123);
const games = [];
const start = new Date('2026-07-04T00:00:00Z');
let day = 0;
let rating = 1105;
for (let i = 0; i < N; i++) {
  day += 1 + Math.floor(r0() * 4);
  const d = new Date(start.getTime() + day * 86400000);
  const color = i % 2 === 0 ? (r0() < 0.5 ? 'w' : 'b') : games[i - 1].color === 'w' ? 'b' : 'w';
  const opening = weighted(r0, OPENINGS[color]);
  const tc = pick(r0, ['10+0', '10+0', '10+0', '15+10', '15+10', '3+0']);
  const oppRating = Math.round(rating + gauss(r0) * 90 + 10);
  const spec = { color, opening, userLapse: 0.055 - i * 0.0004, oppLapse: 0.035 + r0() * 0.04 };
  const { plies, result, term, ch } = playGame(1000 + i * 77, spec);
  const sum = summarize(plies);
  const userScore = result === '1/2-1/2' ? 0.5 : (result === '1-0') === (color === 'w') ? 1 : 0;
  const outcome = userScore === 1 ? 'W' : userScore === 0 ? 'L' : 'D';
  const date = d.toISOString().slice(0, 10);
  const hh = 7 + Math.floor(r0() * 15), mm = Math.floor(r0() * 60);
  const opp = OPPONENTS[i % OPPONENTS.length];
  const me = 'you';
  ch.setHeader('Event', 'Live Chess'); ch.setHeader('Site', 'Chess.com'); ch.setHeader('Date', date.replaceAll('-', '.'));
  ch.setHeader('White', color === 'w' ? me : opp); ch.setHeader('Black', color === 'b' ? me : opp);
  ch.setHeader('Result', result); ch.setHeader('TimeControl', tc.replace('+', '+'));
  ch.setHeader('Opening', opening.name); ch.setHeader('ECO', opening.eco);
  for (const p of plies) delete p._bestEv;
  games.push({
    id: `g${String(i + 1).padStart(3, '0')}`, date, time: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
    tc, cat: tc === '3+0' ? 'Blitz' : 'Rapid', color, opp, oppRating, rating: Math.round(rating),
    result, outcome, term, opening: { eco: opening.eco, name: opening.name, plies: opening.moves.split(' ').length },
    acc: sum.acc, counts: sum.counts, pgn: ch.pgn(), plies,
  });
  rating += (userScore - 0.5) * 12 + 1.5;
  if (i % 4 === 3) process.stdout.write(`${i + 1}/${N} games\n`);
}

games.sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1)); // newest first
fs.writeFileSync(new URL('../src/data/demo-games.json', import.meta.url), JSON.stringify({
  meta: { player: 'you', platform: 'chess.com', engine: 'demo (material search)', depth: 18, generatedAt: '2026-11-23' },
  games,
}));
console.log('wrote', games.length, 'games');
