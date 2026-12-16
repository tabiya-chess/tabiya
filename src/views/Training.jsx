import { useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import Board from '../components/Board.jsx';
import { ClassTag, Empty, PageHead } from '../components/UI.jsx';
import { IconBulb, IconCheck } from '../components/Icons.jsx';
import { PHASES, TAGS, TAG_ORDER, buildPuzzles, fmtDate, sideName, tagLabel } from '../lib/stats.js';
import { dayKey, isDue, isLearned, loadSrs, nextDueText, review, saveSrs, streak } from '../lib/srs.js';
import { go } from '../lib/hooks.js';
import { play } from '../lib/sound.js';

const NEW_PER_SESSION = 10;
const MODES = [['today', 'Today'], ['due', 'Due'], ['new', 'New'], ['all', 'All']];
const FRESH = { fen: null, tries: 0, hint: false, reveal: false, done: false, scored: false, msg: null };

function pickQueue(all, cards, mode, phase, tag, now) {
  const ok = all.filter((p) => (phase === 'all' || p.phase === phase) && (tag === 'all' || p.tag === tag));
  const due = ok.filter((p) => cards[p.id] && isDue(cards[p.id], now)).sort((a, b) => cards[a.id].due - cards[b.id].due);
  const fresh = ok.filter((p) => !cards[p.id]);
  if (mode === 'due') return due;
  if (mode === 'new') return fresh;
  if (mode === 'all') return ok;
  return [...due, ...fresh.slice(0, NEW_PER_SESSION)];
}

export default function Training({ arg }) {
  const all = useMemo(buildPuzzles, []);
  const [srs, setSrs] = useState(loadSrs);
  const [mode, setMode] = useState('today');
  const [phase, setPhase] = useState('all');
  const [tag, setTag] = useState(TAGS[arg] ? arg : 'all');
  const [order, setOrder] = useState([]);
  const [idx, setIdx] = useState(0);
  const [state, setState] = useState(FRESH);

  // Build a fixed list when the filters change, so cards do not jump around while you answer them.
  useEffect(() => {
    setOrder(pickQueue(all, srs.cards, mode, phase, tag, Date.now()).map((p) => p.id));
    setIdx(0); setState(FRESH);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, mode, phase, tag]);
  useEffect(() => { if (TAGS[arg]) setTag(arg); }, [arg]);

  const byId = useMemo(() => new Map(all.map((p) => [p.id, p])), [all]);
  const queue = order.map((id) => byId.get(id)).filter(Boolean);
  const pz = queue[idx];
  const card = pz ? srs.cards[pz.id] : null;
  const today = srs.days[dayKey()] || 0;
  const cards = Object.values(srs.cards);
  const dueNow = all.filter((p) => srs.cards[p.id] && isDue(srs.cards[p.id])).length;
  const learned = cards.filter(isLearned).length;

  const score = (outcome) => { const n = review(srs, pz.id, outcome); setSrs(n); saveSrs(n); };
  const reset = (i) => { setIdx(i); setState(FRESH); };
  const advance = () => reset(idx + 1);

  const controls = (
    <div className="filters">
      <div className="modes">
        <div className="chips" role="group" aria-label="Which puzzles">
          {MODES.map(([k, l]) => <button key={k} className={`chip ${mode === k ? 'on' : ''}`} aria-pressed={mode === k} onClick={() => setMode(k)}>{l}</button>)}
        </div>
        <select className="select" aria-label="Pattern" value={tag} onChange={(e) => setTag(e.target.value)}>
          <option value="all">All patterns</option>
          {TAG_ORDER.map((k) => <option key={k} value={k}>{tagLabel(k)}</option>)}
        </select>
        <select className="select" aria-label="Game phase" value={phase} onChange={(e) => setPhase(e.target.value)}>
          <option value="all">All phases</option>
          {PHASES.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
      </div>
      <div className="srs-stats">
        <span><b>{today}</b> done today</span><span><b>{streak(srs.days)}</b> day streak</span><span><b>{dueNow}</b> due now</span><span><b>{learned}</b> learned</span>
      </div>
    </div>
  );

  const head = <PageHead title="Train on your own mistakes">Each position is from one of your games, right before you went wrong. Right answers come back less and less often, wrong ones come back sooner.</PageHead>;

  if (!all.length) return <>{head}<Empty title="No puzzles yet">Puzzles come from your mistakes and blunders. Analyse some games first.</Empty></>;

  if (!pz) {
    const upcoming = cards.map((c) => c.due).filter((d) => d > Date.now()).sort((a, b) => a - b)[0];
    return (
      <>
        {head}{controls}
        <div className="card done-card">
          <h3>{idx > 0 ? 'Session complete' : mode === 'today' ? 'Nothing due right now' : 'No puzzles match these filters'}</h3>
          <p className="muted">{upcoming ? `Your next puzzle is due ${nextDueText({ due: upcoming })}.` : 'Try another filter, or switch to All to practise anything.'}</p>
          <div className="btnrow" style={{ justifyContent: 'center' }}>
            <button className="btn primary" onClick={() => { setMode('all'); setTag('all'); setPhase('all'); }}>Practise everything</button>
            {idx > 0 && <button className="btn" onClick={() => { setOrder(pickQueue(all, srs.cards, mode, phase, tag, Date.now()).map((p) => p.id)); reset(0); }}>Check for more</button>}
          </div>
        </div>
      </>
    );
  }

  const accepted = [pz.best, ...pz.alts];
  const drop = ({ sourceSquare, targetSquare }) => {
    if (state.done || !targetSquare) return false;
    const hit = accepted.find((m) => m.from === sourceSquare && m.to === targetSquare);
    if (!hit) {
      play('wrong');
      setState((st) => ({ ...st, tries: st.tries + 1, msg: { ok: false, text: 'Not that one. Look at what your opponent just left open.' } }));
      return false;
    }
    let next = pz.fen;
    try { const c = new Chess(pz.fen); c.move({ from: sourceSquare, to: targetSquare, promotion: 'q' }); next = c.fen(); } catch { /* keep position */ }
    if (!state.scored) score(state.reveal ? 'failed' : state.tries > 0 || state.hint ? 'assisted' : 'clean');
    play('correct');
    const alt = hit !== pz.best;
    setState((st) => ({ ...st, fen: next, done: true, scored: true, msg: { ok: true, text: alt ? `Also strong. ${hit.san ?? 'That move'} works too. The engine's first choice was ${pz.best.san}.` : `Correct. ${pz.best.san} is the engine's move.` } }));
    return true;
  };

  const showAnswer = () => { if (!state.scored) score('failed'); setState((s) => ({ ...s, reveal: true, hint: true, scored: true })); };
  const skip = () => { if (!state.scored) score('failed'); advance(); };
  const showArrows = state.reveal || state.done;
  const arrows = showArrows ? [{ startSquare: pz.best.from, endSquare: pz.best.to, color: '#1c8a6e' }] : [];
  const highlights = state.hint && !state.done ? { [pz.best.from]: '#e0a82e' } : {};
  const fen = state.fen ?? pz.fen;
  const box = srs.cards[pz.id]?.box ?? 0;

  return (
    <>
      {head}{controls}
      <div className="train">
        <section className="train-board">
          <Board fen={fen} flipped={pz.color === 'b'} arrows={arrows} highlights={highlights} interactive={!state.done} onDrop={drop} id="train-board" />
        </section>
        <aside className="train-side">
          <div className="card">
            <div className="train-top">
              <h2>{sideName(pz.color)} to move</h2>
              <span className="muted">Puzzle {idx + 1} of {queue.length}<span className="boxes" title={card ? `Box ${box} of 5. Next review ${nextDueText(card)}` : 'New puzzle'}>{[1, 2, 3, 4, 5].map((b) => <i key={b} className={b <= box ? 'on' : ''} />)}</span></span>
            </div>
            <p className="train-q">In this game against {pz.opp} on {fmtDate(pz.date)} ({pz.opening}), you played <b>{pz.played.san}</b>. It cost {pz.loss.toFixed(1)} pawns.</p>
            <ClassTag cls={pz.cls}>{pz.played.san} was a {pz.cls}</ClassTag>
            {(state.done || state.reveal) && pz.tag && TAGS[pz.tag] && <p className="train-pattern"><span className="tagpill">{TAGS[pz.tag].label}</span> {TAGS[pz.tag].text}</p>}

            <div className={`feedback ${state.msg ? (state.msg.ok ? 'ok' : 'no') : ''}`} role="status" aria-live="polite">
              {state.msg ? <>{state.msg.ok && <IconCheck width={16} height={16} />}{state.msg.text}</> : card ? `Seen ${card.seen} time${card.seen === 1 ? '' : 's'}. Drag a piece to make your move.` : 'Drag a piece to make your move.'}
              {state.reveal && !state.done && <span> The engine preferred {pz.best.san}. Play it to continue.</span>}
              {state.done && srs.cards[pz.id] && <span> Next review {nextDueText(srs.cards[pz.id])}.</span>}
            </div>

            <div className="btnrow">
              {!state.done && (
                <>
                  <button className="btn" onClick={() => setState((s) => ({ ...s, hint: true }))} disabled={state.hint}><IconBulb width={16} height={16} />Hint</button>
                  <button className="btn" onClick={showAnswer} disabled={state.reveal}>Show answer</button>
                </>
              )}
              <button className={`btn ${state.done ? 'primary' : ''}`} onClick={state.done ? advance : skip}>{state.done ? 'Next puzzle' : 'Skip'}</button>
            </div>
            <button className="link" onClick={() => go('review', pz.gameId)}>See the full game</button>
          </div>

          <div className="card compact">
            <div className="card-head"><h3>Up next</h3></div>
            <ul className="queue">
              {queue.slice(idx, idx + 6).map((p, i) => (
                <li key={p.id}><button className={i === 0 ? 'on' : ''} onClick={() => reset(idx + i)}>
                  <span>{srs.cards[p.id] && srs.cards[p.id].box >= 3 ? <IconCheck width={14} height={14} /> : <i className="dot" />}</span>
                  <span>{p.tag ? tagLabel(p.tag) : p.opening}</span><span className="muted">{p.loss.toFixed(1)} lost</span>
                </button></li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}
