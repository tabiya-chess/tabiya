import { useMemo, useState } from 'react';
import { PageHead, AccBar, ResultPill, ColorChip, Empty } from '../components/UI.jsx';
import { IconSearch, IconRefresh } from '../components/Icons.jsx';
import { bigErrors, fmtDate, games, userAcc, userCounts } from '../lib/stats.js';
import { go } from '../lib/hooks.js';

const Chip = ({ on, onClick, children }) => <button className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={onClick}>{children}</button>;

export default function Games() {
  const [q, setQ] = useState('');
  const [res, setRes] = useState('all');
  const [col, setCol] = useState('all');
  const [tc, setTc] = useState('all');
  const [sort, setSort] = useState({ key: 'date', dir: -1 });

  const tcs = useMemo(() => [...new Set(games.map((g) => g.tc))], []);
  const rows = useMemo(() => {
    const val = { date: (g) => g.date + g.time, acc: userAcc, blunders: (g) => userCounts(g).blunder, errors: bigErrors, opp: (g) => g.oppRating };
    return games
      .filter((g) => (res === 'all' || g.outcome === res) && (col === 'all' || g.color === col) && (tc === 'all' || g.tc === tc))
      .filter((g) => !q || `${g.opp} ${g.opening.name} ${g.opening.eco}`.toLowerCase().includes(q.toLowerCase()))
      .sort((a, b) => (val[sort.key](a) > val[sort.key](b) ? 1 : -1) * sort.dir);
  }, [q, res, col, tc, sort]);

  const th = (key, label, cls = '') => (
    <th className={cls} aria-sort={sort.key === key ? (sort.dir > 0 ? 'ascending' : 'descending') : 'none'}>
      <button className="thbtn" onClick={() => setSort((s) => ({ key, dir: s.key === key ? -s.dir : -1 }))}>{label}{sort.key === key ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''}</button>
    </th>
  );
  const reset = () => { setQ(''); setRes('all'); setCol('all'); setTc('all'); };

  return (
    <>
      <PageHead title="Games" actions={<button className="btn" onClick={() => go('engine')}><IconRefresh width={16} height={16} />Sync and analyse</button>}>
        Every game you have downloaded, with the engine's verdict on your moves.
      </PageHead>

      <div className="filters">
        <label className="search"><IconSearch width={16} height={16} /><span className="sr">Search opponent or opening</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search opponent or opening" /></label>
        <div className="chips" role="group" aria-label="Result">
          {[['all', 'All'], ['W', 'Won'], ['D', 'Drawn'], ['L', 'Lost']].map(([k, l]) => <Chip key={k} on={res === k} onClick={() => setRes(k)}>{l}</Chip>)}
        </div>
        <div className="chips" role="group" aria-label="Colour">
          {[['all', 'Both colours'], ['w', 'White'], ['b', 'Black']].map(([k, l]) => <Chip key={k} on={col === k} onClick={() => setCol(k)}>{l}</Chip>)}
        </div>
        <div className="chips" role="group" aria-label="Time control">
          <Chip on={tc === 'all'} onClick={() => setTc('all')}>Any clock</Chip>
          {tcs.map((t) => <Chip key={t} on={tc === t} onClick={() => setTc(t)}>{t}</Chip>)}
        </div>
      </div>

      <div className="card flush">
        {rows.length === 0 ? (
          <Empty title="No games match these filters" action={<button className="btn" onClick={reset}>Clear filters</button>}>Try a different opponent, opening or clock.</Empty>
        ) : (
          <div className="tablewrap">
            <table className="table clickable">
              <thead><tr>{th('date', 'Date')}{th('opp', 'Opponent')}<th>Opening</th><th>Result</th>{th('acc', 'Accuracy')}{th('errors', 'Mistakes', 'num')}{th('blunders', 'Blunders', 'num')}<th /></tr></thead>
              <tbody>
                {rows.map((g) => {
                  const c = userCounts(g);
                  return (
                    <tr key={g.id} tabIndex={0} onClick={() => go('review', g.id)} onKeyDown={(e) => e.key === 'Enter' && go('review', g.id)}>
                      <td>{fmtDate(g.date)}<span className="muted block">{g.tc} · {g.cat}</span></td>
                      <td><ColorChip color={g.color} /> {g.opp}<span className="muted block">{g.oppRating} · {g.term}</span></td>
                      <td>{g.opening.name}<span className="muted block">{g.opening.eco}</span></td>
                      <td><ResultPill outcome={g.outcome} /></td>
                      <td><AccBar value={userAcc(g)} /></td>
                      <td className="num">{c.mistake}</td>
                      <td className="num">{c.blunder}</td>
                      <td className="rowgo"><button className="btn small" onClick={(e) => { e.stopPropagation(); go('review', g.id); }}>Review</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="foot">{rows.length} of {games.length} games</p>
    </>
  );
}
