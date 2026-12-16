import { useCallback, useEffect, useRef, useState } from 'react';
import { PageHead } from '../components/UI.jsx';
import { adapterKind, deleteAll, requestPersistence, state as dbState, storageEstimate } from '../lib/db.js';
import { chooseFolder, classify, downloadBackup, folderSupported, health, importFiles, importParsed, mirrorAll, mirrorStatus, restoreFromFolder, stopMirror } from '../lib/backup.js';
import { ensureOpenings } from '../lib/openingData.js';
import { refreshGames } from '../lib/data.js';
import { mirrorPrefs } from '../lib/prefs.js';

const mb = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`);
const ago = (iso) => {
  if (!iso) return 'never';
  const d = (Date.now() - new Date(iso).getTime()) / 864e5;
  return d < 1 / 24 ? 'just now' : d < 1 ? 'today' : d < 2 ? 'yesterday' : `${Math.floor(d)} days ago`;
};
const summary = (r) => `${r.analysed} analysed game${r.analysed === 1 ? '' : 's'} added${r.kept ? `, ${r.kept} already here (kept the deeper analysis)` : ''}${r.raw ? `, ${r.raw} waiting to be analysed` : ''}${r.prefs ? `, training progress restored` : ''}${r.skipped ? `, ${r.skipped} skipped` : ''}.`;

export default function Data() {
  const [h, setH] = useState(null);
  const [est, setEst] = useState(null);
  const [mirror, setMirror] = useState({ state: 'off' });
  const [persisted, setPersisted] = useState(dbState.persisted);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [account, setAccount] = useState(() => { try { return JSON.parse(localStorage.getItem('tabiya.settings.v3') || '{}').user || ''; } catch { return ''; } });
  const [oldApi, setOldApi] = useState('');
  const [confirm, setConfirm] = useState('');
  const fileRef = useRef(null);

  const reload = useCallback(async () => {
    setH(await health()); setEst(await storageEstimate()); setMirror(await mirrorStatus());
  }, []);
  useEffect(() => { reload(); }, [reload]);

  const run = async (fn, ok) => {
    setBusy(true); setMsg(null);
    try { const r = await fn(); setMsg({ ok: true, text: ok ? ok(r) : 'Done.' }); }
    catch (e) { if (e?.name !== 'AbortError') setMsg({ ok: false, text: e.message || String(e) }); }
    setBusy(false); await reload();
  };
  const after = async () => { await refreshGames(account.trim() || undefined); await mirrorPrefs(); };

  const needsUser = (files) => files.length && !account.trim();
  const onFiles = (e) => {
    const files = [...(e.target.files || [])]; e.target.value = '';
    if (!files.length) return;
    if (needsUser(files)) { setMsg({ ok: false, text: 'Type your account name first. Old per-game files do not say whose games they are.' }); return; }
    run(async () => { ensureOpenings(); const r = await importFiles(files, account.trim()); await after(); return r; }, summary);
  };
  const fromOldApi = () => run(async () => {
    ensureOpenings();
    const r = await fetch(`/api/games${account.trim() ? `?user=${encodeURIComponent(account.trim())}` : ''}`);
    if (!r.ok) throw new Error('The old Python backend is not running on this address.');
    const res = await importParsed(classify(await r.json(), account.trim()));
    await after(); return res;
  }, summary);

  const wiped = dbState.wasEmptied;
  const mode = adapterKind();
  const stale = h && h.total > 0 && h.unbackedUp > 0;

  return (
    <>
      <PageHead title="Backup and storage">Your games live in this browser, on this computer. This page shows how safe they are and how to keep a copy somewhere else.</PageHead>

      {mode !== 'indexeddb' && <div className="notice"><b>Your games are NOT being saved.</b> This browser did not allow storage{dbState.error ? ` (${dbState.error})` : ''}, so everything is kept in memory and is lost when you close the tab. Use a normal (not private) window, or download a backup after every run.</div>}
      {wiped && <div className="notice"><b>Your saved games are gone.</b> This browser cleared its site data since your last visit. Restore them from a backup file or from your backup folder below.</div>}
      {msg && <div className={msg.ok ? 'okbar' : 'notice'} role="status">{msg.text}</div>}

      <div className="grid g-1-1">
        <section className="card form">
          <div className="card-head"><h3>How safe are my games?</h3></div>
          <ul className="statlist">
            <li><span>Saved in</span><b>{mode === 'indexeddb' ? 'This browser (IndexedDB)' : 'Memory only'}</b></li>
            <li><span>Analysed games</span><b>{h ? h.total : '…'}{h && h.accounts.length > 1 ? ` across ${h.accounts.length} accounts` : ''}</b></li>
            <li><span>Space used</span><b>{est ? `${mb(est.usage)} of ${mb(est.quota)} available` : 'unknown'}</b></li>
            <li><span>Browser promised to keep it</span><b>{persisted ? 'Yes' : 'Not yet'}</b></li>
            <li><span>Last backup</span><b>{h?.lastBackup ? `${ago(h.lastBackup.at)} (${h.lastBackup.how === 'folder' ? 'folder' : 'download'})` : 'never'}</b></li>
            <li><span>Games not in any backup</span><b>{h ? h.unbackedUp : '…'}</b></li>
          </ul>
          {!persisted && <>
            <p className="muted">Browsers may delete site data when disk space runs low, unless they have agreed to keep it. Asking is free. Chrome, Edge and Safari are more likely to agree if you install Tabiya as an app or bookmark it and use it regularly.</p>
            <button className="btn" onClick={async () => { setPersisted(await requestPersistence()); }}>Ask the browser to keep my data</button>
          </>}
          {stale && <p className="notice small">{h.unbackedUp} game{h.unbackedUp === 1 ? ' is' : 's are'} not in any backup yet. Browser storage can be cleared by you, by an update or by a cleaner tool. A backup takes seconds.</p>}
        </section>

        <section className="card form">
          <div className="card-head"><h3>Backup file</h3></div>
          <p className="muted">One file with every game, raw and analysed, plus your training progress. Works in every browser. Keep a copy somewhere that is not this computer.</p>
          <div className="runbtns row">
            <button className="btn primary" disabled={busy || !h?.total} onClick={() => run(() => downloadBackup({ compress: true }), (n) => `Saved ${n} to your downloads.`)}>Download backup</button>
            <button className="btn" disabled={busy || !h?.total} onClick={() => run(() => downloadBackup({ compress: false }), (n) => `Saved ${n} to your downloads.`)}>Plain .json</button>
          </div>
          <label className="field"><span>Account name for old per-game files</span>
            <input value={account} onChange={(e) => setAccount(e.target.value)} placeholder="your chess.com username" autoComplete="off" />
            <small>Only needed for loose game files from the Python version. Backups already know their accounts.</small></label>
          <input ref={fileRef} type="file" multiple accept=".json,.gz,application/json" className="sr" onChange={onFiles} aria-label="Choose backup or game files" />
          <button className="btn" disabled={busy} onClick={() => fileRef.current?.click()}>Restore from file(s)</button>
          <small className="muted">Accepts a Tabiya backup (.json or .json.gz) or any number of game files from <code>server/data/analysed</code>. Games you already have are never made worse: the deeper analysis wins.</small>
        </section>
      </div>

      <section className="card form">
        <div className="card-head"><h3>Automatic backup to a folder</h3></div>
        {!folderSupported() ? (
          <p className="muted">This browser cannot write to a folder you choose (Chrome, Edge and Brave can). Use the backup file above, and download a new one after each big run.</p>
        ) : (
          <>
            <p className="muted">Pick a folder, for example inside Dropbox, Google Drive or OneDrive. Tabiya then writes every game there as its own readable file the moment it is analysed, in the same <code>analysed/&lt;account&gt;/&lt;id&gt;.json</code> layout the Python version used. Even if the browser forgets everything, the folder keeps it.</p>
            <ul className="statlist">
              <li><span>Status</span><b>{mirror.state === 'on' ? `On: ${mirror.name}` : mirror.state === 'needs-permission' ? `Paused: ${mirror.name} needs permission` : 'Off'}</b></li>
              {mirror.last && <li><span>Last full copy</span><b>{ago(mirror.last.at)}</b></li>}
            </ul>
            <div className="runbtns row">
              {mirror.state === 'off' && <button className="btn primary" disabled={busy} onClick={() => run(async () => { await chooseFolder(); await mirrorAll(); }, () => 'Backup folder is on. Every game is copied there now and after each analysis.')}>Choose backup folder</button>}
              {mirror.state === 'needs-permission' && <button className="btn primary" disabled={busy} onClick={() => run(() => mirrorStatus({ ask: true }), () => 'Permission granted. Automatic backup is on again.')}>Allow access again</button>}
              {mirror.state !== 'off' && <button className="btn" disabled={busy} onClick={() => run(() => mirrorAll(), () => 'Everything is copied to the folder.')}>Back up everything now</button>}
              <button className="btn" disabled={busy} onClick={() => run(async () => { ensureOpenings(); const r = await restoreFromFolder(account.trim()); await after(); return r; }, summary)}>Restore from folder</button>
              {mirror.state !== 'off' && <button className="link" onClick={async () => { await stopMirror(); await reload(); }}>Stop automatic backup</button>}
            </div>
            <small className="muted">After you close the browser, it may ask you to allow folder access again the next time. Tabiya shows “Paused” until you do.</small>
          </>
        )}
      </section>

      <div className="grid g-1-1">
        <section className="card form">
          <div className="card-head"><h3>Coming from the Python version?</h3></div>
          <p className="muted">If the old backend is still running, this copies its analysed games into your browser. Otherwise use “Restore from file(s)” on the <code>server/data/analysed/&lt;you&gt;</code> files (select them all).</p>
          <button className="btn" disabled={busy} onClick={fromOldApi}>Import from the old backend</button>
        </section>
        <section className="card form">
          <div className="card-head"><h3>Delete everything</h3></div>
          <p className="muted">Removes every saved game from this browser. Backups and the backup folder are not touched. Type DELETE to confirm.</p>
          <input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="DELETE" aria-label="Type DELETE to confirm" />
          <button className="btn" disabled={busy || confirm !== 'DELETE'} onClick={() => run(async () => { await deleteAll(); setConfirm(''); await refreshGames(); }, () => 'All saved games were removed from this browser.')}>Delete all saved games</button>
        </section>
      </div>
    </>
  );
}
