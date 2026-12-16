import { Empty, PageHead, ResultPill, WDLBar } from '../components/UI.jsx';
import { TAGS, blunderTypes, clockStats, conversion, fmtClock, fmtDate, pct, userAcc } from '../lib/stats.js';
import { go } from '../lib/hooks.js';

const SIDE_TEXT = { allowed: 'Gave something away', missed: 'Missed something', quiet: 'Quiet slips' };

function Section({ title, lead, children }) {
  return (
    <section className="pat-section">
      <div className="pat-head"><h2>{title}</h2>{lead && <p>{lead}</p>}</div>
      {children}
    </section>
  );
}

function GameList({ items, note }) {
  return (
    <ul className="minigames stacked">
      {items.slice(0, 6).map(({ game: g, ...rest }) => (
        <li key={g.id}><button onClick={() => go('review', g.id)}>
          <span>{fmtDate(g.date)}</span><span>vs {g.opp}</span><ResultPill outcome={g.outcome} /><span>{note(rest, g)}</span>
        </button></li>
      ))}
    </ul>
  );
}

function Types() {
  const bt = blunderTypes();
  if (!bt.total) return <Empty title="No tagged mistakes yet">Run an analysis, or open Engine and sync. Mistakes and blunders get a type when a game is analysed.</Empty>;
  const max = bt.rows[0].n;
  return (
    <div className="grid pat-grid">
      <div className="card">
        <ul className="hbars">
          {bt.rows.map((r) => (
            <li key={r.key}>
              <div className="hbars-head"><span>{TAGS[r.key].label}</span><b>{r.n}</b></div>
              <div className="hbars-track"><span style={{ width: `${(r.n / max) * 100}%` }} /></div>
              <small>{pct(r.share)} of your mistakes · {r.blunders} were blunders · {r.avgLoss.toFixed(1)} pawns lost on average. {TAGS[r.key].text}</small>
              <button className="link" onClick={() => go('training', r.key)}>Train this pattern</button>
            </li>
          ))}
        </ul>
      </div>
      <div className="card">
        <div className="card-head"><h3>Gave away or missed?</h3></div>
        <ul className="sidesplit">
          {Object.entries(bt.side).map(([k, v]) => (
            <li key={k}><span>{SIDE_TEXT[k]}</span><b>{pct(bt.total ? v / bt.total : 0)}</b></li>
          ))}
        </ul>
        <p className="muted small-note">
          {bt.side.allowed >= bt.side.missed
            ? 'Most of your damage is defensive: check what your move leaves loose before you play it.'
            : 'Most of your damage is missed chances: before each move, look at every check and capture first.'}
          {bt.untagged > 0 && ` ${bt.untagged} older mistakes have no type yet.`}
        </p>
      </div>
    </div>
  );
}

function Clock() {
  const cs = clockStats();
  if (!cs.n) return <Empty title="No clock data">Clock times come from chess.com games and from PGN files that include [%clk] comments. Sync or import some to see this.</Empty>;
  const maxRate = Math.max(...cs.buckets.map((b) => b.rate), 1);
  const { snap, trouble } = cs;
  return (
    <>
      <div className="grid pat-grid">
        <div className="card">
          <div className="card-head"><h3>Mistakes by time left</h3><span className="sub">Per 100 moves, outside the opening book</span></div>
          <ul className="hbars">
            {cs.buckets.map((b) => (
              <li key={b.key}>
                <div className="hbars-head"><span>{b.label}</span><b>{b.moves ? b.rate.toFixed(0) : '–'}</b></div>
                <div className="hbars-track"><span style={{ width: `${(b.rate / maxRate) * 100}%` }} /></div>
                <small>{b.errors} mistakes and blunders in {b.moves} moves</small>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <div className="card-head"><h3>Your habits</h3></div>
          <dl className="facts">
            <div><dt>Snap moves after move 10</dt><dd>{snap.moves ? `${snap.moves} (${pct(snap.shareOfMoves)} of moves)` : 'none'}</dd></div>
            <div><dt>Mistake rate on snap moves</dt><dd>{snap.moves ? `${snap.rate.toFixed(0)} per 100, against ${snap.otherRate.toFixed(0)} when you think` : '–'}</dd></div>
            <div><dt>Average time per move</dt><dd>{cs.phases.map((p) => `${p.name} ${p.avg.toFixed(0)}s`).join(', ')}</dd></div>
            <div><dt>Games under 10% of the clock</dt><dd>{trouble.n} of {cs.n}{trouble.n ? ` (won ${trouble.w}, drew ${trouble.d}, lost ${trouble.l})` : ''}</dd></div>
            <div><dt>Lost on time</dt><dd>{trouble.flagged}</dd></div>
          </dl>
          <p className="muted small-note">A snap move is one played in under 2 seconds after move 10.</p>
        </div>
      </div>
      {trouble.n > 0 && (
        <div className="card">
          <div className="card-head"><h3>Games that went down to the wire</h3><span className="sub">Lowest clock first</span></div>
          <GameList items={trouble.games} note={(r) => `${fmtClock(r.minLeft)} left at the lowest`} />
        </div>
      )}
    </>
  );
}

function Converting() {
  const cv = conversion();
  const Tile = ({ title, sub, t, good, rate }) => (
    <div className="card">
      <div className="card-head"><h3>{title}</h3><span className="sub">{sub}</span></div>
      {t.n < 1 ? <p className="muted">No games like this yet.</p> : (
        <>
          <div className="bignum">{rate == null ? '–' : pct(rate)}<span>{good}</span></div>
          <WDLBar w={t.w} d={t.d} l={t.l} />
          <p className="muted small-note">{t.n} games: {t.w} won, {t.d} drawn, {t.l} lost.</p>
        </>
      )}
    </div>
  );
  return (
    <>
      <div className="grid pat-grid">
        <Tile title="Converting wins" sub="You were clearly better (+2 or more)" t={cv.winning} rate={cv.convertRate} good="of those games won" />
        <Tile title="Saving bad positions" sub="You were clearly worse (−2 or less)" t={cv.losing} rate={cv.saveRate} good="saved as a win or a draw" />
      </div>
      <div className="grid pat-grid">
        <div className="card">
          <div className="card-head"><h3>Winning positions that slipped</h3></div>
          {cv.slips.length ? <GameList items={cv.slips} note={(r) => `peaked at +${r.peak.toFixed(1)}`} /> : <p className="muted">None. You finished every winning position.</p>}
        </div>
        <div className="card">
          <div className="card-head"><h3>Games you saved</h3></div>
          {cv.saves.length ? <GameList items={cv.saves} note={(r) => `down to ${r.trough.toFixed(1)}`} /> : <p className="muted">No comebacks yet.</p>}
        </div>
      </div>
    </>
  );
}

export default function Patterns() {
  return (
    <>
      <PageHead title="Patterns">Habits that show up across all your games, not just one.</PageHead>
      <Section title="Why you blunder" lead="Every mistake and blunder gets one type, so you can see what to practise."><Types /></Section>
      <Section title="Your clock" lead="Does time pressure explain your mistakes?"><Clock /></Section>
      <Section title="Winning and saving positions" lead="Do you finish the games you should win, and rescue the ones you should lose?"><Converting /></Section>
    </>
  );
}
