// Turns chess.com API games and PGN games into base records (no analysis yet). Port of the helpers in legacy/server/app.py.
import { readHeaders, replay, splitGames } from './pgn.js';

const TERMS = {
  checkmated: 'Checkmate', resigned: 'Resignation', timeout: 'Timeout', abandoned: 'Abandoned', agreed: 'Agreed draw',
  repetition: 'Repetition', stalemate: 'Stalemate', insufficient: 'Insufficient material', timevsinsufficient: 'Timeout vs insufficient material',
  '50move': '50-move rule', kingofthehill: 'King of the hill', threecheck: 'Three checks', bughousepartnerlose: 'Partner lost',
};
const STOP_WORDS = new Set(['Opening', 'Defense', 'Game', 'Gambit', 'Attack', 'System', 'Countergambit']);
export const ALL_CLASSES = ['rapid', 'blitz', 'bullet', 'daily'];
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s);
const pad = (n) => String(n).padStart(2, '0');
export const safe = (name) => String(name).toLowerCase().replace(/[^a-z0-9_.-]/g, '_');

export function formatTc(tc) {
  try {
    if (tc.includes('/')) return 'daily';
    const [base, inc = ''] = tc.split('+');
    if (!/^\d+$/.test(base) || (inc && !/^\d+$/.test(inc))) return '–';
    const b = +base, i = +(inc || 0);
    return b % 60 === 0 ? `${b / 60}+${i}` : `${b}s+${i}`;
  } catch { return '–'; }
}

export function classFromTc(tc) {
  if (tc.includes('/')) return 'Daily';
  const [base, inc = ''] = tc.split('+');
  if (!/^\d+$/.test(base)) return 'Other';
  const est = +base + 40 * +(inc || 0);
  return est < 180 ? 'Bullet' : est < 600 ? 'Blitz' : 'Rapid';
}

export function parseOpening(h) {
  const eco = h.ECO || '?';
  const slug = (h.ECOUrl || '').replace(/\/+$/, '').split('/').pop();
  const words = [], rest = [];
  let hit = false;
  for (const tok of slug.split('-')) { if (/^\d+\./.test(tok)) hit = true; (hit ? rest : words).push(tok); }
  let full = words.join(' ');
  if (!full && h.Opening) { full = h.Opening.trim(); return { eco, name: full.split(':')[0].trim(), full, plies: 8 }; }
  full = full || 'Unknown opening';
  const short = [];
  for (const w of words) { short.push(w); if (STOP_WORDS.has(w)) break; }
  const name = (short.length && STOP_WORDS.has(short.at(-1)) ? short : words.slice(0, 3)).join(' ') || full;
  let plies = 8;
  const m = rest.length ? /^(\d+)\.(\.\.)?/.exec(rest[0]) : null;
  if (m) { const start = +m[1] * 2 - (m[2] ? 0 : 1); plies = start - 1 + rest.length; }
  return { eco, name, full, plies: Math.max(4, Math.min(plies, 16)) };
}

// One chess.com archive game -> base record. null = skip.
export function skeleton(g, user) {
  if ((g.rules || 'chess') !== 'chess' || !g.pgn) return null;
  const { white, black } = g;
  const meWhite = white.username.toLowerCase() === user.toLowerCase();
  if (!meWhite && black.username.toLowerCase() !== user.toLowerCase()) return null;
  const [me, opp] = meWhite ? [white, black] : [black, white];
  const outcome = me.result === 'win' ? 'W' : opp.result === 'win' ? 'L' : 'D';
  const code = outcome === 'W' ? opp.result : me.result;
  const result = white.result === 'win' ? '1-0' : black.result === 'win' ? '0-1' : '1/2-1/2';
  const when = new Date(g.end_time * 1000);
  return {
    id: g.url.replace(/\/+$/, '').split('/').pop(),
    date: `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}`, time: `${pad(when.getHours())}:${pad(when.getMinutes())}`,
    tc: formatTc(g.time_control), cat: cap(g.time_class || 'rapid'), color: meWhite ? 'w' : 'b',
    opp: opp.username, oppRating: opp.rating || 0, rating: me.rating || 0, result, outcome,
    term: TERMS[code] || cap(String(code).replace(/_/g, ' ')),
    opening: parseOpening(readHeaders(g.pgn)), pgn: g.pgn, source: 'chess.com',
  };
}

export function mySide(h, user, side) {
  const u = user.trim().toLowerCase(), w = (h.White || '').trim().toLowerCase(), b = (h.Black || '').trim().toLowerCase();
  if (u && w === u && b !== u) return 'w';
  if (u && b === u && w !== u) return 'b';
  return side === 'w' || side === 'b' ? side : null;
}
const elo = (v) => { const n = parseInt(v, 10); return Number.isNaN(n) ? 0 : n; };

// Small stable hash (cyrb53) so the same PGN always gets the same id.
function hashText(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

// One PGN game text -> [record, null] or [null, reason].
export function recordFromPgn(text, user, side) {
  const r = replay(text), h = r.headers;
  if (!['standard', 'chess', 'from position'].includes((h.Variant || 'Standard').toLowerCase())) return [null, `${h.Variant} games are not supported`];
  if (r.plies.length < 2 && !r.error) return [null, 'no moves'];
  if (r.error) return [null, r.error];
  const me = mySide(h, user, side);
  if (!me) return [null, `could not tell which side you played (${h.White || '?'} vs ${h.Black || '?'}); choose White or Black`];
  const res = h.Result || r.result || '*';
  const outcome = res !== '1-0' && res !== '0-1' ? 'D' : (res === '1-0') === (me === 'w') ? 'W' : 'L';
  let term;
  if (r.final.isCheckmate()) term = 'Checkmate';
  else if (r.final.isStalemate()) term = 'Stalemate';
  else if (res === '*') term = 'Unfinished';
  else { const m = /by (.+)$/.exec(h.Termination || ''); term = cap((m ? m[1] : h.Termination || 'Not recorded').trim()); }
  const d = /^(\d{4})\.(\d{2})\.(\d{2})$/.exec(h.Date || '');
  const t = new Date();
  const when = d ? `${d[1]}-${d[2]}-${d[3]}` : `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
  const clock = (h.StartTime || h.UTCTime || h.EndTime || '00:00').slice(0, 5);
  const tcRaw = h.TimeControl || '';
  const [mine, theirs] = me === 'w' ? ['White', 'Black'] : ['Black', 'White'];
  const norm = text.replace(/\r\n?/g, '\n').trim();
  return [{
    id: `pgn-${hashText(norm)}`, date: when, time: /^\d\d:\d\d$/.test(clock) ? clock : '00:00', tc: formatTc(tcRaw), cat: classFromTc(tcRaw), color: me,
    opp: h[theirs] || '?', oppRating: elo(h[`${theirs}Elo`]), rating: elo(h[`${mine}Elo`]),
    result: ['1-0', '0-1', '1/2-1/2'].includes(res) ? res : '1/2-1/2', outcome, term, opening: parseOpening(h), pgn: norm, source: 'pgn',
  }, null];
}

export function parsePgnFile(text, user, side) {
  const games = splitGames(text), records = [], problems = [];
  games.forEach((g, i) => { const [rec, why] = recordFromPgn(g, user, side); if (rec) records.push(rec); else if (problems.length < 8) problems.push(`Game ${i + 1}: ${why}`); });
  return { found: games.length, records, problems };
}
