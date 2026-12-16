// Loads saved games from the database into the in-memory store that every screen reads from.
import { accounts, listAnalysed, metaGet, metaSet } from './db.js';
import { resetData, setData } from './stats.js';

export async function refreshGames(user) {
  let u = user || (await metaGet('user'));
  if (!u || !(await listAnalysed(u)).length) { const a = await accounts(); const best = a.find((x) => x.analysed > 0); u = best ? best.user : u; }
  const games = u ? await listAnalysed(u) : [];
  if (!games.length) { resetData(); return 0; }
  games.sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));
  setData({ games, meta: { player: u, platform: 'your browser', engine: games[0].engine || 'Stockfish', depth: Math.min(...games.map((g) => g.depth || 0)), generatedAt: new Date().toISOString().slice(0, 10) } });
  if (u !== (await metaGet('user'))) await metaSet('user', u);
  return games.length;
}
