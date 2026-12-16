import { useEffect, useMemo, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import Board from '../components/Board.jsx';
import EvalBar from '../components/EvalBar.jsx';
import EvalGraph from '../components/EvalGraph.jsx';
import EnginePanel from '../components/EnginePanel.jsx';
import MoveIcon from '../components/MoveIcon.jsx';
import { ClassTag, ColorChip, Empty, ResultPill } from '../components/UI.jsx';
import { IconFirst, IconFlip, IconLast, IconNext, IconPrev } from '../components/Icons.jsx';
import { CLASSES, START_FEN, TAGS, classifyLoss, countsFor, fmtClock, fmtDate, fmtEval, gameById, moveLabel, oppAcc, userAcc } from '../lib/stats.js';
import { liveEval, loadPrefs, posKey, savePrefs, useLiveEngine } from '../lib/live.js';
import { play, playMove } from '../lib/sound.js';
import { go } from '../lib/hooks.js';

const TABLE_ROWS = ['brilliant', 'great', 'best', 'good', 'book', 'inaccuracy', 'mistake', 'blunder'];
const NOTABLE = ['brilliant', 'great', 'inaccuracy', 'mistake', 'blunder'];
const posFen = (game, cur) => (cur > 0 ? game.plies[cur - 1].fen : START_FEN);

// Play a move on a position with chess.js. Returns a small record of the move, or null if it is not legal.
function tryMove(fen, from, to, promotion) {
  try {
    const c = new Chess(fen);
    const r = c.move({ from, to, promotion });
    return { san: r.san, from: r.from, to: r.to, uci: r.from + r.to + (r.promotion || ''), fen: c.fen(), mate: c.isCheckmate() };
  } catch { return null; }
}

// Navigation is { cur, br }: `cur` is the position in the real game, `br` is the line you are trying
// from it ({ base, moves, pos }). It lives only in memory and is gone when you leave the game.
function applyMove(nav, game, mv) {
  const active = nav.br && nav.br.pos > 0;
  if (!active) {
    const next = game.plies[nav.cur];
    if (next && next.from === mv.from && next.to === mv.to) return { cur: nav.cur + 1, br: null };      // same as the game move
    if (nav.br && nav.br.base === nav.cur && nav.br.moves[0].uci === mv.uci) return { cur: nav.cur, br: { ...nav.br, pos: 1 } };
    return { cur: nav.cur, br: { base: nav.cur, moves: [mv], pos: 1 } };
  }
  const { br } = nav;
  if (br.moves[br.pos]?.uci === mv.uci) return { ...nav, br: { ...br, pos: br.pos + 1 } };
  return { ...nav, br: { ...br, moves: [...br.moves.slice(0, br.pos), mv], pos: br.pos + 1 } };
}

// Grade a move you tried by comparing the engine's view of the position before and after it.
function gradeLive(fenBefore, mv) {
  if (mv.mate) return { cls: 'best', depth: 99 };
  const a = liveEval(fenBefore), b = liveEval(mv.fen);
  if (!a || !b || Math.min(a.depth, b.depth) < 10) return null;
  if (a.lines[0]?.uci[0] === mv.uci) return { cls: 'best', depth: Math.min(a.depth, b.depth) };
  const sign = fenBefore.split(' ')[1] === 'w' ? 1 : -1;
  const clamp = (x) => Math.max(-15, Math.min(15, x));
  const loss = Math.max(0, clamp(a.ev * sign) - clamp(b.ev * sign));
  return { cls: classifyLoss(loss), loss, depth: Math.min(a.depth, b.depth) };
}

function Coach({ game, p, onRetry }) {
  if (!p) return <div className="coach"><h3>Start position</h3><p>Use the arrow keys or the move list to step through the game. Drag a piece to try your own move.</p></div>;
  const mine = p.c === game.color;
  const lossTxt = `${p.loss.toFixed(1)} pawns`;
  let body;
  if (p.cls === 'book') body = 'Opening theory. Nothing lost here.';
  else if (p.cls === 'brilliant') body = mine ? 'A brilliant move: it gives up material, and the engine confirms it works.' : 'Your opponent found a brilliant sacrifice.';
  else if (p.cls === 'great') body = mine ? 'A great find. The other moves were clearly worse.' : 'Your opponent found the one move that held things together.';
  else if (p.cls === 'best') body = mine ? 'The engine\'s top choice.' : 'Your opponent found the best move.';
  else if (p.cls === 'good') body = mine ? `Close to best, costing only ${lossTxt}.` : 'A solid reply from your opponent.';
  else if (mine) body = `This cost you ${lossTxt} of evaluation.${p.best ? ` ${p.best.san} was stronger.` : ''}${p.tag && TAGS[p.tag] ? ` ${TAGS[p.tag].text}` : ''}`;
  else body = `Your opponent slipped and lost ${lossTxt}. Did you punish it?`;
  return (
    <div className="coach" style={{ '--c': CLASSES[p.cls].color, '--s': CLASSES[p.cls].soft }}>
      <div className="coach-top"><h3>{moveLabel(p)}</h3><ClassTag cls={p.cls} /></div>
      {mine && p.tag && TAGS[p.tag] && <span className="tagpill">{TAGS[p.tag].label}</span>}
      <p>{body}</p>
      {p.clk != null && <div className="coach-ev">Spent <b>{p.t != null ? `${p.t.toFixed(p.t < 10 ? 1 : 0)}s` : '–'}</b> on this move, <b>{fmtClock(p.clk)}</b> left on the clock</div>}
      <div className="coach-ev">Evaluation after this move <b>{fmtEval(p.ev)}</b></div>
      {mine && ['inaccuracy', 'mistake', 'blunder'].includes(p.cls) && <button className="btn small coach-btn" onClick={() => onRetry(p)}>Try another move</button>}
    </div>
  );
}

function LineCoach({ san, grade, onBack }) {
  const c = grade ? CLASSES[grade.cls] : null;
  return (
    <div className="coach" style={c ? { '--c': c.color, '--s': c.soft } : undefined}>
      <div className="coach-top"><h3>Your line: {san}</h3>{grade && <ClassTag cls={grade.cls} />}</div>
      <p>{grade ? `${c.label} at depth ${grade.depth}.${grade.loss ? ` It loses about ${grade.loss.toFixed(1)} pawns compared with the best move.` : ''}` : 'Waiting for the engine to judge this move. Turn the engine on to see a grade.'}</p>
      <button className="btn small coach-btn" onClick={onBack}>Back to game</button>
    </div>
  );
}

export default function Review({ id }) {
  const game = gameById(id);
  const [nav, setNav] = useState({ cur: 0, br: null });
  const [flip, setFlip] = useState(false);
  const [copied, setCopied] = useState(false);
  const [promo, setPromo] = useState(null);
  const [retry, setRetry] = useState(null);
  const [prefs, setPrefs] = useState(loadPrefs);
  const activeRef = useRef(null);
  const lastEv = useRef(0.2);

  useEffect(() => { setNav({ cur: 0, br: null }); setFlip(false); setPromo(null); setRetry(null); }, [id]);
  const setOn = (on) => setPrefs((p) => { const n = { ...p, on }; savePrefs(n); return n; });
  const setLines = (lines) => setPrefs((p) => { const n = { ...p, lines }; savePrefs(n); return n; });

  const N = game?.plies.length ?? 0;
  const { cur, br } = nav;
  const active = !!br && br.pos > 0;
  const fen = !game ? START_FEN : active ? br.moves[br.pos - 1].fen : posFen(game, cur);
  const engine = useLiveEngine({ enabled: !!game && prefs.on, fen, lines: prefs.lines });
  const moments = useMemo(() => (game ? game.plies.filter((p) => p.c === game.color && (p.cls === 'mistake' || p.cls === 'blunder')) : []), [game]);

  const shownMove = (n) => (n.br && n.br.pos > 0 ? n.br.moves[n.br.pos - 1] : n.cur > 0 ? game.plies[n.cur - 1] : null);
  const commit = (next, sfx) => { setNav(next); if (sfx) playMove(sfx.san); };
  const toMain = (n) => { if (!game) return; const c = Math.max(0, Math.min(N, n)); commit({ cur: c, br: null }, c > 0 ? game.plies[c - 1] : null); };
  const step = (d) => {
    if (!game) return;
    if (active) {
      const pos = Math.max(0, Math.min(br.moves.length, br.pos + d));
      const next = { ...nav, br: { ...br, pos } };
      commit(next, shownMove(next) || (cur > 0 ? game.plies[cur - 1] : null));
    } else toMain(cur + d);
  };
  const backToGame = () => { setNav({ cur, br: null }); setRetry(null); };
  const startRetry = (p) => { setNav({ cur: p.n - 1, br: null }); setRetry(p); };

  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest('input, textarea, select')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'Home') toMain(0);
      else if (e.key === 'End') toMain(N);
      else if (e.key === 'Escape') backToGame();
      else if (e.key === 'f') setFlip((f) => !f);
      else if (e.key === 'n') { const m = moments.find((x) => x.n > cur); if (m) toMain(m.n); }
      else if (e.key === 'p') { const m = [...moments].reverse().find((x) => x.n < cur); if (m) toMain(m.n); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => { activeRef.current?.scrollIntoView({ block: 'nearest' }); }, [cur, nav.br]);

  if (!game) return <Empty title="Game not found" action={<button className="btn" onClick={() => go('games')}>Back to games</button>}>That game is not in your library.</Empty>;

  const play1 = (mv) => commit(applyMove(nav, game, mv), mv);
  const onDrop = ({ sourceSquare, targetSquare, piece }) => {
    if (!targetSquare || sourceSquare === targetSquare) return false;
    const pt = typeof piece === 'string' ? piece : piece?.pieceType;   // e.g. 'wP'
    const isPromo = pt?.[1] === 'P' && ((pt[0] === 'w' && targetSquare[1] === '8') || (pt[0] === 'b' && targetSquare[1] === '1'));
    if (isPromo) {
      if (!tryMove(fen, sourceSquare, targetSquare, 'q')) { play('wrong'); return false; }
      setPromo({ from: sourceSquare, to: targetSquare });
      return false;
    }
    const mv = tryMove(fen, sourceSquare, targetSquare);
    if (!mv) return false;
    play1(mv);
    return true;
  };
  const choosePromo = (piece) => { const mv = tryMove(fen, promo.from, promo.to, piece); setPromo(null); if (mv) play1(mv); };
  const playLine = (ucis) => {
    let n = nav, f = fen, last = null;
    for (const u of ucis) {
      const mv = tryMove(f, u.slice(0, 2), u.slice(2, 4), u[4]);
      if (!mv) break;
      n = applyMove(n, game, mv); f = mv.fen; last = mv;
    }
    if (last) commit(n, last);
  };

  const p = !active && cur > 0 ? game.plies[cur - 1] : null;
  const branchMove = active ? br.moves[br.pos - 1] : null;
  const branchBefore = active ? (br.pos > 1 ? br.moves[br.pos - 2].fen : posFen(game, br.base)) : null;
  const grade = branchMove ? gradeLive(branchBefore, branchMove) : null;

  // Evaluation bar: the live engine when it has answered for this position, otherwise what was stored.
  const live = prefs.on && engine.status === 'ready' && engine.forFen && posKey(engine.forFen) === posKey(fen) ? engine.lines[0] : null;
  const cached = liveEval(fen);
  const ev = live ? live.ev : active ? (cached ? cached.ev : lastEv.current) : p ? p.ev : cur === 0 ? 0.2 : lastEv.current;
  lastEv.current = ev;

  const flipped = flip !== (game.color === 'b');
  const userBottom = !flip;
  const opp = { name: game.opp, rating: game.oppRating, acc: oppAcc(game), color: game.color === 'w' ? 'b' : 'w' };
  const me = { name: 'You', rating: game.rating, acc: userAcc(game), color: game.color };
  const [top, bottom] = userBottom ? [opp, me] : [me, opp];

  const arrows = [], highlights = {};
  const lastMove = active ? branchMove : p;
  if (lastMove) { highlights[lastMove.from] = '#e0a82e'; highlights[lastMove.to] = '#e0a82e'; }
  if (prefs.on && live && engine.status === 'ready') {
    // Draw only moves the side to move can actually play here, so an arrow from another position can never linger.
    let sideToMove = null;
    try { const c = new Chess(fen); sideToMove = (sq) => c.get(sq)?.color === fen.split(' ')[1]; } catch { sideToMove = () => false; }
    engine.lines.slice(0, prefs.lines).forEach((l, i) => { const u = l.uci[0]; if (u && sideToMove(u.slice(0, 2))) arrows.push({ startSquare: u.slice(0, 2), endSquare: u.slice(2, 4), color: i === 0 ? '#1c8a6e' : '#5f8fa8' }); });
  } else if (p && p.c === game.color && p.best) {
    arrows.push({ startSquare: p.best.from, endSquare: p.best.to, color: '#1c8a6e' });
    if (p.cls !== 'inaccuracy') arrows.push({ startSquare: p.from, endSquare: p.to, color: CLASSES[p.cls].color });
  }
  const badge = active ? (grade ? { square: branchMove.to, cls: grade.cls } : null) : p ? { square: p.to, cls: p.cls } : null;

  const rows = [];
  for (let i = 0; i < N; i += 2) rows.push([game.plies[i], game.plies[i + 1]]);
  const mv = (pl) => pl && (
    <button ref={!active && pl.n === cur ? activeRef : null} className={`mv ${!active && pl.n === cur ? 'on' : ''} ${pl.c === game.color ? 'mine' : ''}`} onClick={() => toMain(pl.n)}
      aria-current={!active && pl.n === cur ? 'true' : undefined}>
      {pl.san}{NOTABLE.includes(pl.cls) && <MoveIcon cls={pl.cls} size={15} className="mv-icon" />}
    </button>
  );

  const Strip = ({ s }) => (
    <div className="strip"><ColorChip color={s.color} /><b>{s.name}</b><span className="muted">{s.rating}</span><span className="strip-acc">{s.acc.toFixed(1)}% accuracy</span></div>
  );
  const copy = async () => { try { await navigator.clipboard.writeText(game.pgn); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ } };

  // The line you are trying, written with move numbers from the position it branched off.
  const lineChips = br ? (() => {
    const [, turn, , , , full] = posFen(game, br.base).split(' ');
    let n = +full || 1, white = turn === 'w';
    return br.moves.map((m, i) => {
      const label = white ? `${n}.` : i === 0 ? `${n}...` : null;
      if (!white) n++;
      white = !white;
      const before = i === 0 ? posFen(game, br.base) : br.moves[i - 1].fen;
      return { m, i, label, g: gradeLive(before, m) };
    });
  })() : null;

  const retryOk = retry && active && br.base === retry.n - 1 && br.pos >= 1 && br.moves[0]
    ? ((retry.best && br.moves[0].from === retry.best.from && br.moves[0].to === retry.best.to) || (retry.alts || []).some((a) => a.from === br.moves[0].from && a.to === br.moves[0].to) ? 'yes' : 'no')
    : null;

  return (
    <>
      <div className="crumbs"><button className="link back" onClick={() => go('games')}>← Games</button></div>
      <header className="pagehead tight">
        <div>
          <h1>You vs {game.opp}</h1>
          <p>{fmtDate(game.date)} · {game.tc} · {game.opening.name} ({game.opening.eco}) · <ResultPill outcome={game.outcome} /> by {game.term.toLowerCase()}</p>
        </div>
        <div className="pagehead-actions"><button className="btn" onClick={copy}>{copied ? 'Copied' : 'Copy PGN'}</button></div>
      </header>

      <div className="review">
        <section className="review-board" aria-label="Board">
          <Strip s={top} />
          <div className="board-row">
            <EvalBar ev={ev} flipped={flipped} />
            <Board fen={fen} flipped={flipped} arrows={arrows} highlights={highlights} badge={badge} interactive onDrop={onDrop} id="review-board">
              {promo && (
                <div className="promo" role="dialog" aria-label="Promote pawn to">
                  {[['q', '♕', 'Queen'], ['r', '♖', 'Rook'], ['b', '♗', 'Bishop'], ['n', '♘', 'Knight']].map(([k, g, l]) => (
                    <button key={k} onClick={() => choosePromo(k)} aria-label={l}><span aria-hidden="true">{g}</span>{l}</button>
                  ))}
                  <button className="link" onClick={() => setPromo(null)}>Cancel</button>
                </div>
              )}
            </Board>
          </div>
          <Strip s={bottom} />
          <div className="controls" role="group" aria-label="Move controls">
            <button className="icon-btn" onClick={() => toMain(0)} aria-label="First position" disabled={cur === 0 && !active}><IconFirst /></button>
            <button className="icon-btn" onClick={() => step(-1)} aria-label="Previous move" disabled={cur === 0 && !active}><IconPrev /></button>
            <span className="ply">{active ? `Your line, move ${br.pos} of ${br.moves.length}` : cur === 0 ? 'Start' : `Move ${Math.ceil(cur / 2)} of ${Math.ceil(N / 2)}`}</span>
            <button className="icon-btn" onClick={() => step(1)} aria-label="Next move" disabled={active ? br.pos === br.moves.length : cur === N}><IconNext /></button>
            <button className="icon-btn" onClick={() => toMain(N)} aria-label="Last position" disabled={cur === N && !active}><IconLast /></button>
            <button className="icon-btn push" onClick={() => setFlip((f) => !f)} aria-label="Flip board" title="Flip board (F)"><IconFlip /></button>
          </div>
        </section>

        <aside className="review-side">
          {retryOk && <div className={`retry ${retryOk}`} role="status">{retryOk === 'yes' ? 'Yes, that is one of the engine\'s moves.' : `Not the engine's choice. ${retry.best ? `${retry.best.san} was stronger.` : ''} Try again, or press Back to game.`}</div>}
          {active ? <LineCoach san={branchMove.san} grade={grade} onBack={backToGame} /> : <Coach game={game} p={p} onRetry={startRetry} />}

          <EnginePanel engine={engine} on={prefs.on} setOn={setOn} nLines={prefs.lines} setLines={setLines} fen={fen} onPlayLine={playLine} />

          {lineChips && (
            <div className="card compact">
              <div className="card-head"><h3>Your line</h3><button className="link" onClick={backToGame}>Back to game</button></div>
              <div className="yourline">
                {lineChips.map(({ m, i, label, g }) => (
                  <span key={i} className="pvmove">
                    {label && <span className="pvnum">{label}</span>}
                    <button className={`pvsan ${active && br.pos === i + 1 ? 'on' : ''}`} onClick={() => setNav({ ...nav, br: { ...br, pos: i + 1 } })}>{m.san}{g && NOTABLE.includes(g.cls) && <MoveIcon cls={g.cls} size={14} className="mv-icon" />}</button>
                  </span>
                ))}
              </div>
              <p className="muted pad small-note">Only in this window. It is not saved.</p>
            </div>
          )}

          <div className="card compact">
            <div className="card-head"><h3>Key moments</h3><span className="sub">N next · P previous</span></div>
            {moments.length === 0 ? <p className="muted pad">No mistakes or blunders from you in this game.</p> : (
              <ul className="moments">
                {moments.map((m) => (
                  <li key={m.n}>
                    <button className={!active && m.n === cur ? 'on' : ''} onClick={() => toMain(m.n)}>
                      <ClassTag cls={m.cls}>{moveLabel(m)}</ClassTag>
                      <span>{m.tag && TAGS[m.tag] ? `${TAGS[m.tag].label}. ` : ''}Lost {m.loss.toFixed(1)}{m.best ? `, better ${m.best.san}` : ''}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="card compact moves-card">
            <div className="card-head"><h3>Moves</h3></div>
            <div className="movelist" role="list">
              {rows.map(([a, b], i) => (
                <div className="mrow" role="listitem" key={i}><span className="mnum">{i + 1}</span>{mv(a)}{mv(b) || <span />}</div>
              ))}
            </div>
          </div>
        </aside>

        <section className="card review-graph">
          <div className="card-head"><h3>Game flow</h3><span className="sub">Ivory is White's share of the position. Dots mark your mistakes and blunders.</span></div>
          <EvalGraph game={game} cur={cur} onSeek={toMain} />
        </section>

        <section className="card review-summary">
          <div className="card-head"><h3>Move quality</h3></div>
          <table className="table qtable">
            <thead><tr><th /><th className="num">You</th><th className="num">{game.opp}</th></tr></thead>
            <tbody>
              <tr><th>Accuracy</th><td className="num strong">{userAcc(game).toFixed(1)}%</td><td className="num strong">{oppAcc(game).toFixed(1)}%</td></tr>
              {TABLE_ROWS.map((k) => {
                const a = countsFor(game, game.color)[k], b = countsFor(game, game.color === 'w' ? 'b' : 'w')[k];
                if ((k === 'brilliant' || k === 'great') && !a && !b) return null;
                return <tr key={k}><th><ClassTag cls={k} /></th><td className="num">{a}</td><td className="num">{b}</td></tr>;
              })}
            </tbody>
          </table>
        </section>
      </div>
    </>
  );
}
