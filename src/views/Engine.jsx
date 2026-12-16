import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { PageHead } from '../components/UI.jsx';
import { IconRefresh } from '../components/Icons.jsx';
import { games, meta } from '../lib/stats.js';
import { cancelRun, getJob, importPgn, isRunning, loadCounts, startRun, subscribeJob } from '../lib/runner.js';
import { go } from '../lib/hooks.js';

const KEY = 'tabiya.settings.v3';
const TYPES = [['rapid', 'Rapid'], ['blitz', 'Blitz'], ['bullet', 'Bullet'], ['daily', 'Daily']];
const cores = () => Math.max(1, navigator.hardwareConcurrency || 4);
const DEFAULTS = () => ({
  user: '', source: 'chesscom', depth: 16, workers: Math.max(1, Math.min(4, cores() - 1)), hash: 32, skip: true, from: '2026-01', to: '2026-12',
  classes: ['rapid', 'blitz', 'bullet', 'daily'], action: 'both', limit: '', side: 'auto', pgnAction: 'both',
});
const load = () => { try { return { ...DEFAULTS(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return DEFAULTS(); } };
const fmtEta = (s) => (s == null ? '' : s >= 90 ? `about ${Math.round(s / 60)} min left` : `about ${s} s left`);
const monthName = (ym) => { if (!ym) return ''; const [y, m] = ym.split('-'); return new Date(+y, +m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }); };
const list = (a) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`);

function Choice({ name, value, current, onChange, title, children }) {
  return (
    <label className={`choice ${current === value ? 'on' : ''}`}>
      <input type="radio" name={name} value={value} checked={current === value} onChange={() => onChange(value)} />
      <span><b>{title}</b><small>{children}</small></span>
    </label>
  );
}

// Rough speed of the lite WASM engine on one core: about 0.4 s per move at depth 14, growing 1.55x per extra ply of depth.
const estimateSeconds = (nGames, depth, workers) => Math.round((nGames * 80 * 1.15 * 0.4 * 1.55 ** (depth - 14)) / Math.max(1, workers));
const showTime = (secs) => (secs >= 5400 ? `${(secs / 3600).toFixed(1)} hours` : secs >= 120 ? `${Math.round(secs / 60)} minutes` : `${secs} seconds`);

export default function Engine() {
  const [s, setS] = useState(load);
  const [pgn, setPgn] = useState('');
  const [fileName, setFileName] = useState('');
  const [err, setErr] = useState(null);
  const [imp, setImp] = useState(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  const job = useSyncExternalStore(subscribeJob, getJob);

  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable */ } }, [s]);
  useEffect(() => { loadCounts(s.user.trim() || undefined).catch(() => {}); }, [s.user]);
  useEffect(() => {
    if (!isRunning()) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [job.phase]);

  const put = (patch) => setS((x) => ({ ...x, ...patch }));
  const set = (k) => (e) => put({ [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' || e.target.type === 'number' ? +e.target.value : e.target.value });
  const toggleType = (t) => put({ classes: s.classes.includes(t) ? s.classes.filter((x) => x !== t) : [...s.classes, t] });

  const running = isRunning();
  const isPgn = s.source === 'pgn';
  const needsEngine = isPgn ? s.pgnAction === 'both' : s.action !== 'download';
  const pgnGames = useMemo(() => (pgn.match(/^\[Event\s/gm) || []).length, [pgn]);
  const limitNum = s.limit === '' ? null : Math.max(1, Math.floor(+s.limit) || 1);

  const plan = useMemo(() => {
    const types = TYPES.filter(([k]) => s.classes.includes(k)).map(([, l]) => l.toLowerCase());
    if (isPgn) return pgn.trim() ? `${s.pgnAction === 'both' ? 'Import and analyse' : 'Import'} ${pgnGames ? `about ${pgnGames}` : 'the'} game${pgnGames === 1 ? '' : 's'} from ${fileName || 'the pasted text'}.` : 'Choose a PGN file or paste games to get started.';
    const span = s.from || s.to ? ` from ${monthName(s.from) || 'the start'} to ${monthName(s.to) || 'now'}` : '';
    const lim = limitNum ? `, newest ${limitNum} only` : '';
    if (!types.length) return 'Pick at least one game type.';
    if (s.action === 'download') return `Download ${list(types)} games${span}. Nothing is analysed yet.`;
    if (s.action === 'analyse') return `Analyse ${list(types)} games you already downloaded${span}${lim}.`;
    return `Download and analyse ${list(types)} games${span}${lim}.`;
  }, [s, isPgn, pgn, pgnGames, fileName, limitNum]);

  const inputOk = isPgn ? pgn.trim().length > 10 : s.classes.length > 0;
  const canRun = s.user.trim() && inputOk && !running && !busy;
  const label = isPgn ? (s.pgnAction === 'both' ? 'Import and analyse' : 'Import games') : s.action === 'both' ? 'Download and analyse' : s.action === 'download' ? 'Download games' : 'Analyse downloaded games';
  const runReq = (extra) => ({ user: s.user.trim(), start: s.from || null, end: s.to || null, depth: s.depth, workers: s.workers, hash: s.hash, skip: s.skip, classes: s.classes, limit: limitNum, ...extra });

  const start = async () => {
    setErr(null); setImp(null); setBusy(true);
    try {
      if (isPgn) {
        const r = await importPgn(s.user.trim(), pgn, s.side);
        setImp(r);
        if (s.pgnAction === 'both') {
          if (!r.ids.length) throw new Error('None of the games in this PGN could be used. See the notes below.');
          startRun(runReq({ mode: 'analyse', ids: r.ids, limit: null, skip: false }));
        } else await loadCounts(s.user.trim());
      } else startRun(runReq({ mode: s.action }));
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };
  const onFile = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setPgn(await f.text()); setFileName(f.name); setImp(null); setErr(null);
    e.target.value = '';
  };

  const nGames = limitNum || (isPgn ? pgnGames || 40 : 40);
  const secs = estimateSeconds(nGames, s.depth, s.workers);
  const pctDone = job.total ? ((job.done + (job.phase === 'analysing' ? job.partial : 0)) / job.total) * 100 : 0;
  const showingReal = meta.source === 'real';
  const noEngineNeeded = !needsEngine;

  return (
    <>
      <PageHead title="Engine and sync">Choose which games to bring in, from chess.com or a PGN file, and how Stockfish should review them. Everything runs in this browser tab and is saved in this browser.</PageHead>

      <div className="okbar"><b>Ready.</b> Stockfish 19 (lite) runs inside this page as WebAssembly. Nothing to install. Your analysed games are saved in this browser as soon as each one finishes. <button className="link" onClick={() => go('data')}>Backup and storage</button></div>

      <div className="grid g-1-1">
        <form className="card form" onSubmit={(e) => e.preventDefault()}>
          <div className="card-head"><h3>Games</h3></div>
          <label className="field"><span>Your chess.com username</span>
            <input value={s.user} onChange={set('user')} placeholder="your chess.com username" autoComplete="off" />
            <small>{isPgn ? 'Also used to find which side you played in each PGN game.' : 'Games are saved under this name.'}</small></label>

          <div className="chips tabs" role="tablist" aria-label="Where games come from">
            {[['chesscom', 'From chess.com'], ['pgn', 'From a PGN file']].map(([k, l]) => (
              <button key={k} role="tab" aria-selected={s.source === k} className={`chip ${s.source === k ? 'on' : ''}`} onClick={() => put({ source: k })}>{l}</button>
            ))}
          </div>

          {!isPgn ? (
            <>
              <div className="two">
                <label className="field"><span>From</span><input type="month" value={s.from} onChange={set('from')} /></label>
                <label className="field"><span>To</span><input type="month" value={s.to} onChange={set('to')} /></label>
              </div>
              <div className="field">
                <span id="types-l">Game types</span>
                <div className="chips" role="group" aria-labelledby="types-l">
                  {TYPES.map(([k, l]) => <button key={k} type="button" className={`chip ${s.classes.includes(k) ? 'on' : ''}`} aria-pressed={s.classes.includes(k)} onClick={() => toggleType(k)}>{l}</button>)}
                </div>
                <small>Pick one or several. Bullet is under 3 minutes, blitz under 10, rapid 10 and over.</small>
              </div>
              <label className="field"><span>Newest games only</span>
                <input type="number" min="1" value={s.limit} onChange={(e) => put({ limit: e.target.value })} placeholder="All games" />
                <small>Limits how many games are analysed in one run, newest first. Leave empty for all.</small></label>
              <fieldset className="choices"><legend>What should this run do?</legend>
                <Choice name="act" value="both" current={s.action} onChange={(v) => put({ action: v })} title="Download and analyse">Get new games, then review them with Stockfish.</Choice>
                <Choice name="act" value="download" current={s.action} onChange={(v) => put({ action: v })} title="Download only">Save games now, analyse later.</Choice>
                <Choice name="act" value="analyse" current={s.action} onChange={(v) => put({ action: v })} title="Analyse downloaded games">No internet needed. Uses games already saved.</Choice>
              </fieldset>
            </>
          ) : (
            <>
              <div className="field">
                <span>PGN file or text</span>
                <div className="filerow">
                  <input ref={fileRef} type="file" accept=".pgn,.txt,text/plain" onChange={onFile} className="sr" aria-label="Choose a PGN file" />
                  <button type="button" className="btn" onClick={() => fileRef.current?.click()}>Choose PGN file</button>
                  <span className="muted">{fileName || 'or paste below'}</span>
                  {pgn && <button type="button" className="link" onClick={() => { setPgn(''); setFileName(''); setImp(null); }}>Clear</button>}
                </div>
                <textarea value={pgn} onChange={(e) => { setPgn(e.target.value); setFileName(''); setImp(null); }} spellCheck="false" rows={7}
                  placeholder={'[Event "Live Chess"]\n[White "you"]\n[Black "opponent"]\n\n1. e4 e5 2. Nf3 ...'} />
                <small>{pgn.trim() ? (pgnGames ? `About ${pgnGames} game${pgnGames === 1 ? '' : 's'} found.` : 'No [Event] lines found. The importer will still try to read it.') : 'Works with chess.com, lichess and most PGN exports. Several games in one file are fine.'}</small>
              </div>
              <div className="field">
                <span id="side-l">If your name is not in the PGN, you played</span>
                <div className="chips" role="group" aria-labelledby="side-l">
                  {[['auto', 'Ask me'], ['w', 'White'], ['b', 'Black']].map(([k, l]) => <button key={k} type="button" className={`chip ${s.side === k ? 'on' : ''}`} aria-pressed={s.side === k} onClick={() => put({ side: k })}>{l}</button>)}
                </div>
                <small>With “Ask me”, games where your name is missing are skipped and listed so you can fix them.</small>
              </div>
              <fieldset className="choices"><legend>What should this run do?</legend>
                <Choice name="pact" value="both" current={s.pgnAction} onChange={(v) => put({ pgnAction: v })} title="Import and analyse">Add the games, then review them with Stockfish.</Choice>
                <Choice name="pact" value="import" current={s.pgnAction} onChange={(v) => put({ pgnAction: v })} title="Import only">Add the games now. Analyse them later from the chess.com tab.</Choice>
              </fieldset>
            </>
          )}
          {needsEngine && !isPgn && <label className="check"><input type="checkbox" checked={s.skip} onChange={set('skip')} />Skip games that are already analysed</label>}
        </form>

        <form className="card form" onSubmit={(e) => e.preventDefault()}>
          <div className="card-head"><h3>Stockfish in your browser</h3></div>
          <label className="field"><span>Depth <b>{s.depth}</b></span><input type="range" min="10" max="24" value={s.depth} onChange={set('depth')} />
            <small>Deeper is stronger but much slower: each extra ply costs about 1.5 times the time. 16 is a good balance here; 18 matches the desktop version.</small></label>
          <div className="two">
            <label className="field"><span>Engines in parallel</span><input type="number" min="1" max={cores()} value={s.workers} onChange={set('workers')} />
              <small>Your computer reports {cores()} cores. Each engine analyses its own game.</small></label>
            <label className="field"><span>Hash per engine (MB)</span>
              <select value={s.hash} onChange={(e) => put({ hash: +e.target.value })}>{[16, 32, 64, 128].map((v) => <option key={v} value={v}>{v}</option>)}</select></label>
          </div>
          <p className="estimate">A rough guess for {nGames} games: about {showTime(secs)}. Keep this tab open and visible while it runs.</p>
          <small className="muted">Engine: Stockfish 19 lite, single-threaded WebAssembly. It is weaker than a full desktop Stockfish, so treat small differences as noise.</small>
        </form>
      </div>

      <div className="card runcard">
        <div>
          <h3>{running ? (job.phase === 'syncing' ? 'Downloading games' : 'Analysing games') : label}</h3>
          <p className="muted">
            {running ? <>{job.message}{job.phase === 'analysing' && job.current ? ` · ${job.current}` : ''}{job.phase === 'analysing' && job.done < job.total ? ` · ${job.done} of ${job.total} done` : ''}{job.eta != null ? ` · ${fmtEta(job.eta)}` : ''}</>
              : job.phase === 'error' ? <span className="bad">{job.error}</span>
              : ['done', 'cancelled'].includes(job.phase) ? job.message
              : plan}
          </p>
          {!running && ['done', 'cancelled', 'error'].includes(job.phase) && <p className="plan">Next run: {plan}</p>}
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pctDone)}><span style={{ width: `${Math.min(100, pctDone)}%` }} /></div>
          <p className="counts">{job.saved} games saved · {job.analysed} analysed (in this browser)</p>
          {err && <p className="bad">{err}</p>}
          {imp && (
            <div className="impnote">
              <b>Import: {imp.found} game{imp.found === 1 ? '' : 's'} found.</b> {imp.imported} new{imp.duplicates ? `, ${imp.duplicates} already imported` : ''}{imp.skipped ? `, ${imp.skipped} skipped` : ''}.
              {imp.problems.length > 0 && <ul>{imp.problems.map((p) => <li key={p}>{p}</li>)}</ul>}
            </div>
          )}
        </div>
        <div className="runbtns">
          {running ? <button className="btn" onClick={cancelRun}>Stop</button>
            : <button className="btn primary" onClick={start} disabled={!canRun}><IconRefresh width={16} height={16} />{label}</button>}
          {!running && job.phase === 'done' && job.analysed > 0 && <button className="btn" onClick={() => go('overview')}>See my results</button>}
        </div>
      </div>
      {!s.user.trim() && <p className="foot">Enter your chess.com username to start. You have {games.length} {showingReal ? 'analysed' : 'sample'} games loaded right now.{noEngineNeeded ? '' : ''}</p>}
    </>
  );
}
