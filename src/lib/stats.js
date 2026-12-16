import demo from '../data/demo-games.json';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// Move-quality classes. Colour is never the only signal: every class has a symbol and a label.
export const CLASSES = {
  brilliant:  { label: 'Brilliant',  sym: '!!', color: '#14a0a0', soft: '#d8f0ef' },
  great:      { label: 'Great',      sym: '!',  color: '#4a7fc1', soft: '#e0eaf7' },
  book:       { label: 'Book',       sym: '≡',  color: '#a8845a', soft: '#f1e9de' },
  best:       { label: 'Best',       sym: '★',  color: '#1c8a6e', soft: '#dff1ea' },
  good:       { label: 'Good',       sym: '✓',  color: '#6f9a3a', soft: '#eaf1dc' },
  inaccuracy: { label: 'Inaccuracy', sym: '?!', color: '#c98500', soft: '#fbf0d2' },
  mistake:    { label: 'Mistake',    sym: '?',  color: '#d9622f', soft: '#fbe5d9' },
  blunder:    { label: 'Blunder',    sym: '??', color: '#c23030', soft: '#f8dcdc' },
};
export const CLASS_ORDER = ['brilliant', 'great', 'best', 'good', 'inaccuracy', 'mistake', 'blunder'];
const ZERO = Object.fromEntries(['book', ...CLASS_ORDER].map((k) => [k, 0]));

// Same thresholds the backend uses, so a line you try in Review is graded like the analysed game.
export const classifyLoss = (loss) => (loss < 0.1 ? 'best' : loss < 0.4 ? 'good' : loss < 1.0 ? 'inaccuracy' : loss < 2.0 ? 'mistake' : 'blunder');

// Sample games ship with the app. When your browser holds analysed games, they replace the samples (see data.js).
export let games = demo.games;
export let meta = { ...demo.meta, source: 'demo' };
let version = 0;
const listeners = new Set();
const bump = () => { version++; listeners.forEach((f) => f()); };
export const dataVersion = () => version;
export const subscribeData = (f) => { listeners.add(f); return () => listeners.delete(f); };
export function setData(d) { games = d.games; meta = { ...d.meta, source: 'real' }; bump(); }
export function resetData() { games = demo.games; meta = { ...demo.meta, source: 'demo' }; bump(); }

export const gameById = (id) => games.find((g) => g.id === id);
export const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
export const sum = (a) => a.reduce((s, x) => s + x, 0);
export const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`;

export const userAcc = (g) => g.acc[g.color];
export const oppAcc = (g) => g.acc[g.color === 'w' ? 'b' : 'w'];
export const countsFor = (g, side) => ({ ...ZERO, ...g.counts[side] });
export const userCounts = (g) => countsFor(g, g.color);
export const userPlies = (g) => g.plies.filter((p) => p.c === g.color);
export const bigErrors = (g) => { const c = userCounts(g); return c.mistake + c.blunder; };

export const phaseOf = (ply) => { const mv = Math.ceil(ply / 2); return mv <= 10 ? 'Opening' : mv <= 30 ? 'Middlegame' : 'Endgame'; };
export const PHASES = ['Opening', 'Middlegame', 'Endgame'];

export function moveLabel(p) {
  const mv = Math.ceil(p.n / 2);
  return p.c === 'w' ? `${mv}. ${p.san}` : `${mv}… ${p.san}`;
}

export function chronological() { return [...games].sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1)); }

// Average centipawn loss across the user's non-book moves.
export const acpl = (gs) => {
  const losses = gs.flatMap((g) => userPlies(g).filter((p) => p.cls !== 'book').map((p) => p.loss * 100));
  return mean(losses);
};

export function overview() {
  const gs = chronological();
  const w = gs.filter((g) => g.outcome === 'W').length;
  const d = gs.filter((g) => g.outcome === 'D').length;
  const l = gs.filter((g) => g.outcome === 'L').length;
  const last = gs.slice(-10), before = gs.slice(0, -10);
  const blundersPer = (arr) => mean(arr.map((g) => userCounts(g).blunder));
  return {
    n: gs.length, w, d, l,
    acc: mean(gs.map(userAcc)),
    accLast: mean(last.map(userAcc)), accBefore: before.length ? mean(before.map(userAcc)) : mean(last.map(userAcc)),
    blunderLast: blundersPer(last), blunderBefore: before.length ? blundersPer(before) : blundersPer(last),
    acpl: acpl(gs),
    rating: gs.at(-1)?.rating ?? 0, ratingStart: gs[0]?.rating ?? 0,
    errors: sum(gs.map(bigErrors)),
  };
}

export function accuracySeries(window = 5) {
  const gs = chronological();
  return gs.map((g, i) => {
    const from = Math.max(0, i - window + 1);
    return { id: g.id, i, date: g.date, acc: userAcc(g), avg: mean(gs.slice(from, i + 1).map(userAcc)), rating: g.rating, outcome: g.outcome, opp: g.opp };
  });
}

export function phaseBreakdown() {
  const rows = PHASES.map((name) => ({ name, loss: 0, moves: 0, errors: 0, blunders: 0 }));
  for (const g of games) for (const p of userPlies(g)) {
    if (p.cls === 'book') continue;
    const r = rows[PHASES.indexOf(phaseOf(p.n))];
    r.loss += p.loss * 100; r.moves++;
    if (p.cls === 'mistake' || p.cls === 'blunder') r.errors++;
    if (p.cls === 'blunder') r.blunders++;
  }
  const total = sum(rows.map((r) => r.loss)) || 1;
  return rows.map((r) => ({ ...r, share: r.loss / total, acpl: r.moves ? r.loss / r.moves : 0 }));
}

export function qualityMix() {
  const tot = Object.fromEntries(['book', ...CLASS_ORDER].map((k) => [k, 0]));
  for (const g of games) for (const p of userPlies(g)) tot[p.cls]++;
  const n = sum(Object.values(tot)) || 1;
  return ['book', ...CLASS_ORDER].map((k) => ({ key: k, count: tot[k], share: tot[k] / n }));
}

export function splitBy(keyFn) {
  const map = new Map();
  for (const g of games) {
    const k = keyFn(g);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(g);
  }
  return [...map.entries()].map(([key, gs]) => ({
    key, n: gs.length,
    w: gs.filter((g) => g.outcome === 'W').length, d: gs.filter((g) => g.outcome === 'D').length, l: gs.filter((g) => g.outcome === 'L').length,
    score: (gs.filter((g) => g.outcome === 'W').length + 0.5 * gs.filter((g) => g.outcome === 'D').length) / gs.length,
    acc: mean(gs.map(userAcc)), blunders: mean(gs.map((g) => userCounts(g).blunder)),
  }));
}

function variationsOf(gs) {
  const map = new Map();
  for (const g of gs) {
    const k = g.opening.variation || 'Main line or no variation';
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(g);
  }
  return [...map.entries()].map(([name, list]) => ({
    name, n: list.length, acc: mean(list.map(userAcc)), games: list,
    w: list.filter((g) => g.outcome === 'W').length, d: list.filter((g) => g.outcome === 'D').length, l: list.filter((g) => g.outcome === 'L').length,
  })).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

export function openingStats() {
  const map = new Map();
  for (const g of games) {
    const k = `${g.opening.name}|${g.color}`;
    if (!map.has(k)) map.set(k, { name: g.opening.name, eco: g.opening.eco, color: g.color, games: [] });
    map.get(k).games.push(g);
  }
  return [...map.values()].map((o) => {
    const gs = o.games;
    const firstErrs = gs.map((g) => {
      const p = g.plies.find((x) => x.c === g.color && (x.cls === 'mistake' || x.cls === 'blunder'));
      return p ? Math.ceil(p.n / 2) : null;
    }).filter(Boolean);
    const w = gs.filter((g) => g.outcome === 'W').length, d = gs.filter((g) => g.outcome === 'D').length, l = gs.filter((g) => g.outcome === 'L').length;
    return {
      ...o, n: gs.length, w, d, l, score: (w + d / 2) / gs.length, acc: mean(gs.map(userAcc)),
      variations: variationsOf(gs),
      acpl: acpl(gs), firstErr: firstErrs.length ? mean(firstErrs) : null,
      book: mean(gs.map((g) => g.opening.plies / 2)),
    };
  }).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}

// Positions where the user went wrong and the engine had a clearly better move.
export function buildPuzzles() {
  const out = [];
  for (const g of games) {
    g.plies.forEach((p, idx) => {
      if (p.c !== g.color || !p.best || (p.cls !== 'mistake' && p.cls !== 'blunder')) return;
      out.push({
        id: `${g.id}-${p.n}`, gameId: g.id, ply: p.n, fen: idx === 0 ? START_FEN : g.plies[idx - 1].fen,
        color: g.color, played: p, best: p.best, loss: p.loss, cls: p.cls, phase: phaseOf(p.n),
        opening: g.opening.name, date: g.date, opp: g.opp, tag: p.tag || null, alts: p.alts || [],
      });
    });
  }
  return out.sort((a, b) => b.loss - a.loss);
}

// ---------------------------------------------------------------- blunder types

export const TAGS = {
  'hung-piece':     { label: 'Hung a piece',            side: 'allowed', text: 'You left a piece where it could be taken for free, or for less than it was worth.' },
  'allowed-mate':   { label: 'Allowed checkmate',       side: 'allowed', text: 'Your move let the opponent force checkmate.' },
  'back-rank':      { label: 'Back-rank weakness',      side: 'allowed', text: 'Your king had no escape squares on its first rank, and a rook or queen used that.' },
  'allowed-fork':   { label: 'Walked into a fork',      side: 'allowed', text: 'The opponent attacked two valuable targets at once.' },
  'missed-mate':    { label: 'Missed a checkmate',      side: 'missed',  text: 'A forced checkmate was available and you played something else.' },
  'missed-capture': { label: 'Missed a free capture',   side: 'missed',  text: 'A capture would have won material and you did not take it.' },
  'missed-fork':    { label: 'Missed a fork',           side: 'missed',  text: 'One of your moves could have attacked two valuable pieces at once.' },
  'missed-check':   { label: 'Missed a forcing check',  side: 'missed',  text: 'The engine had a strong check that you passed over.' },
  positional:       { label: 'Positional slip',         side: 'quiet',   text: 'No immediate tactic. A quieter move left you worse off.' },
};
export const TAG_ORDER = Object.keys(TAGS);
export const tagLabel = (k) => TAGS[k]?.label ?? 'Other';

export function blunderTypes() {
  const counts = new Map(); let untagged = 0;
  for (const g of games) for (const p of userPlies(g)) {
    if (p.cls !== 'mistake' && p.cls !== 'blunder') continue;
    if (!p.tag) { untagged++; continue; }
    const c = counts.get(p.tag) || { key: p.tag, n: 0, blunders: 0, loss: 0 };
    c.n++; c.loss += p.loss; if (p.cls === 'blunder') c.blunders++;
    counts.set(p.tag, c);
  }
  const total = sum([...counts.values()].map((c) => c.n));
  const rows = [...counts.values()].map((c) => ({ ...c, share: total ? c.n / total : 0, avgLoss: c.loss / c.n })).sort((a, b) => b.n - a.n);
  const side = { allowed: 0, missed: 0, quiet: 0 };
  for (const r of rows) side[TAGS[r.key]?.side ?? 'quiet'] += r.n;
  return { rows, total, untagged, side };
}

// ---------------------------------------------------------------- clock

export const fmtClock = (sec) => { if (sec == null) return '–'; const s = Math.max(0, Math.round(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const hasClock = (g) => !!g.tcBase && g.plies.some((p) => p.clk != null);

const BUCKETS = [
  { key: 'plenty', label: 'More than half', lo: 0.5, hi: Infinity },
  { key: 'some', label: 'A quarter to half', lo: 0.25, hi: 0.5 },
  { key: 'low', label: '10 to 25%', lo: 0.1, hi: 0.25 },
  { key: 'critical', label: 'Under 10%', lo: 0, hi: 0.1 },
];

export function clockStats() {
  const gs = games.filter(hasClock);
  const buckets = BUCKETS.map((b) => ({ ...b, moves: 0, errors: 0 }));
  let snapMoves = 0, snapErrors = 0, otherMoves = 0, otherErrors = 0, allErrors = 0;
  const phaseTime = PHASES.map((name) => ({ name, total: 0, n: 0 }));
  const trouble = [];

  for (const g of gs) {
    let minFrac = 1;
    for (const p of userPlies(g)) {
      if (p.clk == null) continue;
      minFrac = Math.min(minFrac, p.clk / g.tcBase);
      if (p.cls === 'book') continue;
      const err = p.cls === 'mistake' || p.cls === 'blunder';
      const before = p.t != null ? p.clk + p.t - (g.tcInc || 0) : p.clk;
      const frac = before / g.tcBase;
      const b = buckets.find((x) => frac >= x.lo && frac < x.hi) || buckets[0];
      b.moves++; if (err) b.errors++;
      if (err) allErrors++;
      if (p.t != null) {
        const ph = phaseTime[PHASES.indexOf(phaseOf(p.n))]; ph.total += p.t; ph.n++;
        if (Math.ceil(p.n / 2) > 10 && p.t < 2) { snapMoves++; if (err) snapErrors++; } else { otherMoves++; if (err) otherErrors++; }
      }
    }
    if (minFrac < 0.1) trouble.push({ game: g, minLeft: minFrac * g.tcBase });
  }
  const rate = (e, m) => (m ? (e / m) * 100 : 0);
  return {
    n: gs.length,
    buckets: buckets.map((b) => ({ ...b, rate: rate(b.errors, b.moves) })),
    snap: { moves: snapMoves, errors: snapErrors, rate: rate(snapErrors, snapMoves), otherRate: rate(otherErrors, otherMoves), shareOfErrors: allErrors ? snapErrors / allErrors : 0, shareOfMoves: snapMoves + otherMoves ? snapMoves / (snapMoves + otherMoves) : 0 },
    phases: phaseTime.map((p) => ({ name: p.name, avg: p.n ? p.total / p.n : 0 })),
    trouble: {
      n: trouble.length, games: trouble.sort((a, b) => a.minLeft - b.minLeft),
      w: trouble.filter((t) => t.game.outcome === 'W').length, d: trouble.filter((t) => t.game.outcome === 'D').length, l: trouble.filter((t) => t.game.outcome === 'L').length,
      flagged: trouble.filter((t) => t.game.term === 'Timeout' && t.game.outcome === 'L').length,
    },
  };
}

// ---------------------------------------------------------------- converting and saving

const evFor = (g, p) => (g.color === 'w' ? 1 : -1) * Math.max(-15, Math.min(15, p.ev));
function sustained(g, test, run = 2, from = 10) {
  let streak = 0;
  for (const p of g.plies) {
    if (p.n < from) continue;
    streak = test(evFor(g, p)) ? streak + 1 : 0;
    if (streak >= run) return true;
  }
  return false;
}

export const WIN_EDGE = 2;   // pawns: "clearly better" or "clearly worse"

export function conversion() {
  const winning = [], losing = [];
  for (const g of games) {
    const evs = g.plies.filter((p) => p.n >= 10).map((p) => evFor(g, p));
    if (!evs.length) continue;
    if (sustained(g, (e) => e >= WIN_EDGE)) winning.push({ game: g, peak: Math.max(...evs) });
    if (sustained(g, (e) => e <= -WIN_EDGE)) losing.push({ game: g, trough: Math.min(...evs) });
  }
  const tally = (list) => ({ n: list.length, w: list.filter((x) => x.game.outcome === 'W').length, d: list.filter((x) => x.game.outcome === 'D').length, l: list.filter((x) => x.game.outcome === 'L').length });
  const win = tally(winning), lose = tally(losing);
  return {
    winning: win, losing: lose,
    slips: winning.filter((x) => x.game.outcome !== 'W').sort((a, b) => b.peak - a.peak),
    saves: losing.filter((x) => x.game.outcome !== 'L').sort((a, b) => a.trough - b.trough),
    convertRate: win.n ? win.w / win.n : null,
    saveRate: lose.n ? (lose.w + lose.d) / lose.n : null,
  };
}

// ---------------------------------------------------------------- insights

export function insights() {
  const o = overview();
  const ph = phaseBreakdown().sort((a, b) => b.share - a.share)[0];
  const ops = openingStats().filter((x) => x.n >= 2).sort((a, b) => a.acc - b.acc);
  const worstOp = ops[0];
  const byColor = splitBy((g) => g.color);
  const wc = byColor.find((x) => x.key === 'w'), bc = byColor.find((x) => x.key === 'b');
  const bt = blunderTypes();
  const cs = clockStats();
  const cv = conversion();
  const list = [];

  if (bt.total >= 5) {
    const top = bt.rows[0];
    list.push({
      id: 'pattern', title: `${TAGS[top.key].label} is your most common mistake`,
      body: `${top.n} of your ${bt.total} mistakes and blunders (${pct(top.share)}). ${TAGS[top.key].text}`,
      to: 'patterns', cta: 'See all your patterns',
    });
  }
  list.push({
    id: 'phase', title: `Most of your lost points come in the ${ph.name.toLowerCase()}`,
    body: `${pct(ph.share)} of your total centipawn loss. You average ${ph.acpl.toFixed(0)} per move there, with ${ph.blunders} blunders across ${games.length} games.`,
    to: 'games', cta: 'See games with blunders',
  });
  if (cv.winning.n >= 4) {
    const slipped = cv.winning.n - cv.winning.w;
    list.push({
      id: 'convert', title: slipped === 0 ? 'You finish off the games you are winning' : `You let ${slipped} of ${cv.winning.n} winning positions slip`,
      body: `You won ${cv.winning.w} of the ${cv.winning.n} games where you were clearly better (about +${WIN_EDGE} or more). Draws count as slips.`,
      to: 'patterns', cta: 'See the games',
    });
  }
  const crit = cs.buckets.find((b) => b.key === 'critical'), calm = cs.buckets.filter((b) => b.key === 'plenty' || b.key === 'some');
  const calmMoves = sum(calm.map((b) => b.moves)), calmErrors = sum(calm.map((b) => b.errors));
  if (cs.n >= 5 && crit && crit.moves >= 20 && calmMoves >= 20) {
    const lowRate = crit.rate, calmRate = (calmErrors / calmMoves) * 100;
    const ratio = calmRate ? lowRate / calmRate : 0;
    list.push({
      id: 'clock', title: ratio >= 1.3 ? `You make ${ratio.toFixed(1)} times as many mistakes when low on time` : 'Time pressure is not your main problem',
      body: `${lowRate.toFixed(0)} mistakes per 100 moves with under 10% of the clock left, against ${calmRate.toFixed(0)} when you have more than a quarter.`,
      to: 'patterns', cta: 'See your clock habits',
    });
  }
  if (worstOp) list.push({
    id: 'opening', title: `${worstOp.name} as ${worstOp.color === 'w' ? 'White' : 'Black'} is your weakest opening`,
    body: `${worstOp.n} games at ${worstOp.acc.toFixed(0)}% accuracy${worstOp.firstErr ? `, and your first real mistake usually lands around move ${worstOp.firstErr.toFixed(0)}` : ''}.`,
    to: 'openings', cta: 'Open opening stats',
  });
  const diff = o.blunderLast - o.blunderBefore;
  list.push({
    id: 'trend', title: diff <= 0 ? 'You are blundering less than before' : 'Blunders are creeping up',
    body: `${o.blunderLast.toFixed(1)} blunders per game over your last 10, against ${o.blunderBefore.toFixed(1)} before that.`,
    to: 'games', cta: 'Compare recent games',
  });
  if (wc && bc) {
    const gap = wc.acc - bc.acc;
    list.push({
      id: 'color', title: Math.abs(gap) < 2 ? 'You play both colours about equally well' : `You play ${gap > 0 ? 'Black' : 'White'} noticeably worse`,
      body: `${wc.acc.toFixed(0)}% accuracy with White, ${bc.acc.toFixed(0)}% with Black.`,
      to: 'openings', cta: 'Check your repertoire',
    });
  }
  return list.slice(0, 5);
}

export const sideName = (c) => (c === 'w' ? 'White' : 'Black');
export const fmtDate = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
export const fmtEval = (ev) => (Math.abs(ev) >= 20 ? (ev > 0 ? '#' : '-#') : (ev > 0 ? '+' : '') + ev.toFixed(1));
export const winProb = (ev) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * ev * 100)) - 1);
