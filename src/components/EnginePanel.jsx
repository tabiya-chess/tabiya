import { go } from '../lib/hooks.js';

export const evLabel = (line) => (line.mate != null ? `${line.mate < 0 ? '-' : ''}M${Math.abs(line.mate)}` : `${line.ev > 0 ? '+' : ''}${line.ev.toFixed(2)}`);

// Writes a line's moves with numbers: "13. Nf3 Nf6 14. d4", or "13... Nf6 14. d4" when Black moves first.
function numbered(fen, sans) {
  const [, turn, , , , full] = fen.split(' ');
  let n = +full || 1, white = turn === 'w';
  return sans.map((san, i) => {
    const label = white ? `${n}.` : i === 0 ? `${n}...` : null;
    if (!white) n++;
    white = !white;
    return { san, label, i };
  });
}

export function MoveNumber({ fen, sans, onPick }) {
  return numbered(fen, sans).map(({ san, label, i }) => (
    <span key={i} className="pvmove">
      {label && <span className="pvnum">{label}</span>}
      <button className="pvsan" onClick={() => onPick(i)}>{san}</button>
    </span>
  ));
}

export default function EnginePanel({ engine, on, setOn, nLines, setLines, fen, onPlayLine }) {
  const { status, lines, depth, name, error, code, done } = engine;
  const showLines = on && status === 'ready' ? lines : [];
  const searching = on && status === 'ready' && !done;
  return (
    <section className="card compact engine-panel" aria-label="Engine">
      <div className="card-head">
        <h3>
          <button className={`switch ${on ? 'on' : ''}`} role="switch" aria-checked={on} aria-label="Engine analysis" onClick={() => setOn(!on)}><i /></button>
          Engine
        </h3>
        <span className="sub">{on && status === 'ready' ? `${name ?? 'Stockfish'} · depth ${depth || '–'}${searching ? '' : ' · done'}` : on && status === 'connecting' ? 'Starting…' : ''}</span>
      </div>

      {on && (
        <div className="engine-ctl">
          <span className="muted">Lines</span>
          <div className="chips" role="group" aria-label="Number of lines">
            {[1, 2, 3, 4, 5].map((n) => <button key={n} className={`chip ${nLines === n ? 'on' : ''}`} aria-pressed={nLines === n} onClick={() => setLines(n)}>{n}</button>)}
          </div>
          {searching && <span className="spin" role="status" aria-label="Searching" />}
        </div>
      )}

      {!on && <p className="muted pad">Engine is off. Turn it on to see the best lines for any position, including the ones you try yourself.</p>}
      {on && status === 'error' && (
        <div className="engine-err" role="alert">
          <p>{error}</p>
          {code === 'engine-load' || code === 'analysis' ? <button className="btn small" onClick={engine.retry}>Try again</button> : <button className="btn small" onClick={() => go('engine')}>Open Engine and sync</button>}
        </div>
      )}
      {on && status === 'ready' && showLines.length === 0 && engine.over && <p className="muted pad">Game over: {engine.over}.</p>}
      {on && status === 'ready' && showLines.length === 0 && !engine.over && <p className="muted pad">Thinking…</p>}

      <ol className="pv">
        {showLines.map((l) => (
          <li key={l.multipv}>
            <span className={`evpill ${l.ev >= 0 ? 'w' : 'b'}`}>{evLabel(l)}</span>
            <div className="pvline"><MoveNumber fen={fen} sans={l.san} onPick={(i) => onPlayLine(l.uci.slice(0, i + 1))} /></div>
          </li>
        ))}
      </ol>
    </section>
  );
}
