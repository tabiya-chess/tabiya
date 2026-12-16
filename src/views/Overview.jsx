import { PageHead, AccBar, ResultPill, ColorChip, WDLBar } from '../components/UI.jsx';
import { AccuracyTrend, PhaseBars, QualityMix } from '../components/Charts.jsx';
import { IconArrow } from '../components/Icons.jsx';
import { accuracySeries, chronological, fmtDate, insights, meta, overview, phaseBreakdown, qualityMix, splitBy, userAcc, userCounts, buildPuzzles } from '../lib/stats.js';
import { go } from '../lib/hooks.js';

export default function Overview() {
  const o = overview();
  const tips = insights();
  const series = accuracySeries();
  const recent = chronological().slice(-6).reverse();
  const tc = splitBy((g) => g.tc).sort((a, b) => b.n - a.n);
  const col = splitBy((g) => g.color).sort((a, b) => (a.key === 'w' ? -1 : 1));
  const puzzles = buildPuzzles();
  const delta = o.accLast - o.accBefore;

  return (
    <>
      <PageHead title="Where your games are leaking points"
        actions={<button className="btn primary" onClick={() => go('training')}>Train on {Math.min(12, puzzles.length)} worst mistakes</button>}>
        {o.n} games analysed at depth {meta.depth}. Accuracy is {o.acc.toFixed(1)}%
        {Math.abs(delta) >= 0.1 && <>, {delta > 0 ? 'up' : 'down'} {Math.abs(delta).toFixed(1)} points over your last 10</>}.
      </PageHead>

      <section className="insights" aria-label="What to work on">
        {tips.map((t, i) => (
          <article key={t.id} className={`insight ${i === 0 ? 'lead' : ''}`}>
            <h2>{t.title}</h2>
            <p>{t.body}</p>
            <button className="link" onClick={() => go(t.to)}>{t.cta}<IconArrow width={15} height={15} /></button>
          </article>
        ))}
      </section>

      <section className="grid g-2-1">
        <div className="card">
          <div className="card-head"><h3>Accuracy over time</h3><span className="sub">Your rating moved from {o.ratingStart} to {o.rating}</span></div>
          <AccuracyTrend series={series} onOpen={(id) => go('review', id)} />
        </div>
        <div className="card">
          <div className="card-head"><h3>Where you lose points</h3><span className="sub">Share of total centipawn loss</span></div>
          <PhaseBars rows={phaseBreakdown()} />
        </div>
      </section>

      <section className="grid g-1-1-1">
        <div className="card">
          <div className="card-head"><h3>Move quality</h3><span className="sub">All your moves</span></div>
          <QualityMix mix={qualityMix()} />
        </div>
        <div className="card">
          <div className="card-head"><h3>By colour</h3><span className="sub">Results and accuracy</span></div>
          <ul className="splits">
            {col.map((s) => (
              <li key={s.key}>
                <div className="split-head"><ColorChip color={s.key} /><b>{s.key === 'w' ? 'White' : 'Black'}</b><span>{s.n} games</span></div>
                <WDLBar w={s.w} d={s.d} l={s.l} />
                <small>{s.acc.toFixed(1)}% accuracy · {s.blunders.toFixed(1)} blunders a game</small>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <div className="card-head"><h3>By time control</h3><span className="sub">Minutes + increment</span></div>
          <ul className="splits">
            {tc.map((s) => (
              <li key={s.key}>
                <div className="split-head"><b>{s.key}</b><span>{s.n} games</span></div>
                <WDLBar w={s.w} d={s.d} l={s.l} />
                <small>{s.acc.toFixed(1)}% accuracy · {s.blunders.toFixed(1)} blunders a game</small>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="card">
        <div className="card-head"><h3>Latest games</h3><button className="link" onClick={() => go('games')}>All games<IconArrow width={15} height={15} /></button></div>
        <div className="tablewrap">
          <table className="table clickable">
            <thead><tr><th>Date</th><th>Opponent</th><th>Opening</th><th>Result</th><th>Accuracy</th><th className="num">Blunders</th></tr></thead>
            <tbody>
              {recent.map((g) => (
                <tr key={g.id} tabIndex={0} onClick={() => go('review', g.id)} onKeyDown={(e) => e.key === 'Enter' && go('review', g.id)}>
                  <td>{fmtDate(g.date)}</td>
                  <td><ColorChip color={g.color} /> {g.opp} <span className="muted">{g.oppRating}</span></td>
                  <td>{g.opening.name}</td>
                  <td><ResultPill outcome={g.outcome} /></td>
                  <td><AccBar value={userAcc(g)} /></td>
                  <td className="num">{userCounts(g).blunder}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
