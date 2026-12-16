import { Fragment, useState } from 'react';
import { PageHead, WDLBar, ColorChip, ResultPill, AccBar } from '../components/UI.jsx';
import { fmtDate, openingStats, pct, sideName, userAcc } from '../lib/stats.js';
import { go } from '../lib/hooks.js';

export default function Openings() {
  const [side, setSide] = useState('all');
  const [open, setOpen] = useState(null);
  const all = openingStats();
  const rows = all.filter((o) => side === 'all' || o.color === side);
  const weak = all.filter((o) => o.n >= 2).sort((a, b) => a.acc - b.acc)[0];

  return (
    <>
      <PageHead title="Openings">
        How each opening treats you, from first move to your first real mistake.
      </PageHead>

      {weak && (
        <div className="callout">
          <b>Start here.</b> {weak.name} as {sideName(weak.color)} has your lowest accuracy ({weak.acc.toFixed(0)}% over {weak.n} games).
          {weak.firstErr && <> You usually go wrong around move {weak.firstErr.toFixed(0)}, after leaving book at move {weak.book.toFixed(0)}.</>}
        </div>
      )}

      <div className="filters">
        <div className="chips" role="group" aria-label="Colour">
          {[['all', 'Both colours'], ['w', 'As White'], ['b', 'As Black']].map(([k, l]) => (
            <button key={k} className={`chip ${side === k ? 'on' : ''}`} aria-pressed={side === k} onClick={() => setSide(k)}>{l}</button>
          ))}
        </div>
      </div>

      <div className="card flush">
        <div className="tablewrap">
          <table className="table">
            <thead><tr><th>Opening</th><th className="num">Games</th><th>Results</th><th className="num">Score</th><th>Accuracy</th><th className="num">Leaves theory</th><th className="num">First mistake</th><th /></tr></thead>
            <tbody>
              {rows.map((o) => {
                const key = `${o.name}|${o.color}`;
                const isOpen = open === key;
                return (
                  <Fragment key={key}>
                    <tr className="clickable-row" onClick={() => setOpen(isOpen ? null : key)}>
                      <td><ColorChip color={o.color} /> <b>{o.name}</b><span className="muted block">{o.eco}{o.variations.length > 1 ? ` · ${o.variations.length} variations` : ''}</span></td>
                      <td className="num">{o.n}</td>
                      <td style={{ minWidth: 140 }}><WDLBar w={o.w} d={o.d} l={o.l} /></td>
                      <td className="num">{pct(o.score)}</td>
                      <td><AccBar value={o.acc} /></td>
                      <td className="num">{o.book ? `move ${Math.max(1, Math.round(o.book))}` : '–'}</td>
                      <td className="num">{o.firstErr ? `move ${o.firstErr.toFixed(0)}` : 'none'}</td>
                      <td className="rowgo"><button className="btn small" aria-expanded={isOpen} onClick={(e) => { e.stopPropagation(); setOpen(isOpen ? null : key); }}>{isOpen ? 'Hide games' : 'Show games'}</button></td>
                    </tr>
                    {isOpen && (
                      <tr className="subrow"><td colSpan={8}>
                        {o.variations.length > 1 && (
                          <table className="table vartable">
                            <thead><tr><th>Variation</th><th className="num">Games</th><th>Results</th><th>Accuracy</th></tr></thead>
                            <tbody>{o.variations.map((v) => (
                              <tr key={v.name}><td>{v.name}</td><td className="num">{v.n}</td><td style={{ minWidth: 120 }}><WDLBar w={v.w} d={v.d} l={v.l} /></td><td><AccBar value={v.acc} /></td></tr>
                            ))}</tbody>
                          </table>
                        )}
                        <ul className="minigames">
                          {o.games.map((g) => (
                            <li key={g.id}><button onClick={() => go('review', g.id)}>
                              <span>{fmtDate(g.date)}</span><span>vs {g.opp}</span><ResultPill outcome={g.outcome} /><span>{userAcc(g).toFixed(0)}% accuracy</span>
                            </button></li>
                          ))}
                        </ul>
                      </td></tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
