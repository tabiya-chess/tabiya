// Spaced repetition for Training: a small Leitner system kept in this browser.
// Box 1 comes back in 10 minutes, then 1, 3, 7 and 21 days as you get a puzzle right without help.
const KEY = 'tabiya.srs.v1';
const LEGACY = 'tabiya.solved.v1';
const DAY = 86400000;
export const INTERVALS = [0, 10 * 60000, DAY, 3 * DAY, 7 * DAY, 21 * DAY];   // index = box
export const dayKey = (t = Date.now()) => new Date(t).toLocaleDateString('en-CA');

export function loadSrs() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved) return saved;
    const old = JSON.parse(localStorage.getItem(LEGACY) || '[]');       // puzzles solved before spaced repetition existed
    const cards = {};
    for (const id of old) cards[id] = { box: 2, due: Date.now() + DAY, seen: 1, fails: 0 };
    return { cards, days: {} };
  } catch { return { cards: {}, days: {} }; }
}
export function saveSrs(state) { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* storage unavailable */ } }

// outcome: 'clean' (right first time, no help), 'assisted' (hint or a wrong try first), 'failed' (answer revealed)
export function review(state, id, outcome, now = Date.now()) {
  const card = state.cards[id] || { box: 0, seen: 0, fails: 0 };
  let box = card.box || 1;
  if (outcome === 'clean') box = Math.min(5, box + 1);
  if (outcome === 'failed') box = 1;
  const wait = outcome === 'assisted' ? INTERVALS[box] / 2 : INTERVALS[box];
  const key = dayKey(now);
  return {
    cards: { ...state.cards, [id]: { box, due: now + wait, seen: card.seen + 1, fails: card.fails + (outcome === 'failed' ? 1 : 0), last: now } },
    days: { ...state.days, [key]: (state.days[key] || 0) + 1 },
  };
}

export const isDue = (card, now = Date.now()) => !!card && card.due <= now;
export const isLearned = (card) => !!card && card.box >= 4;

export function streak(days, now = Date.now()) {
  let n = 0, t = now;
  if (!days[dayKey(t)]) t -= DAY;            // today not started yet: the streak is still alive
  while (days[dayKey(t)]) { n++; t -= DAY; }
  return n;
}

export function nextDueText(card, now = Date.now()) {
  if (!card) return '';
  const ms = card.due - now;
  if (ms <= 60000) return 'now';
  if (ms < 3600000) return `in ${Math.round(ms / 60000)} minutes`;
  if (ms < DAY) return `in ${Math.round(ms / 3600000)} hours`;
  const d = Math.round(ms / DAY);
  return `in ${d} day${d === 1 ? '' : 's'}`;
}
