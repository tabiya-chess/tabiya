import { useCallback, useEffect, useRef, useState } from 'react';
import { Chess } from 'chess.js';
import { ENGINE_URL } from './runner.js';
import { parseInfo, workerSpawn } from './engine/uci.js';

const PREFS_KEY = 'tabiya.live.v1';
const MAX_PV = 14, SEND_EVERY = 150, CAP = 30;

export const posKey = (fen) => fen.split(' ').slice(0, 3).join(' ');   // pieces, side to move, castling

// Latest engine result per position, so a move you try can be graded against the position before it.
const cache = new Map();
export const liveEval = (fen) => cache.get(posKey(fen));
function remember(fen, lines, depth) {
  const k = posKey(fen);
  const old = cache.get(k);
  if (!old || depth >= old.depth) cache.set(k, { ev: lines[0].ev, mate: lines[0].mate ?? null, depth, lines });
  if (cache.size > 600) cache.delete(cache.keys().next().value);
}

export function loadPrefs() {
  try { return { on: true, lines: 3, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return { on: true, lines: 3 }; }
}
export function savePrefs(p) { try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch { /* storage unavailable */ } }

// Turns one parsed engine line into what the panel shows: moves in SAN, plus the score from White's side.
function compact(fen, info) {
  const c = new Chess(fen), san = [], uci = [];
  for (const u of info.pv.slice(0, MAX_PV)) {
    let m; try { m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { m = null; }
    if (!m) break;
    san.push(m.san); uci.push(u);
  }
  const line = { multipv: info.multipv, depth: info.depth, san, uci };
  if (info.score.mate != null) { line.mate = info.score.mate; line.ev = info.score.mate > 0 ? CAP : -CAP; }
  else { line.cp = info.score.cp; line.ev = Math.max(-CAP, Math.min(CAP, info.score.cp / 100)); }
  return line;
}

const resultOf = (c) => (c.isCheckmate() ? (c.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2');

// One Stockfish worker for the Review board. New requests stop the running search; the engine's answers
// for a stopped search are ignored until its "bestmove" arrives.
class LiveEngine {
  constructor(emit) { this.emit = emit; this.cur = null; this.pending = null; this.stopping = false; this.dead = false; this.raw = new Map(); this.last = 0; this.flush = null; }
  start() {
    this.proc = workerSpawn(ENGINE_URL())();
    this.proc.onLine((l) => this.#line(l));
    this.boot = setTimeout(() => this.emit({ type: 'error', code: 'engine-load', message: 'Stockfish did not start. Check that the engine files are being served, then try again.' }), 20000);
    this.proc.send('uci');
  }
  #line(l) {
    if (l === '__error__') { this.emit({ type: 'error', code: 'engine-load', message: 'Stockfish could not be loaded in this browser.' }); return; }
    if (l.startsWith('id name ')) this.name = l.slice(8).trim();
    if (l === 'uciok') { this.proc.send('setoption name Hash value 32'); this.proc.send('setoption name Threads value 1'); this.proc.send('isready'); }
    else if (l === 'readyok') { clearTimeout(this.boot); this.ready = true; this.emit({ type: 'ready', name: this.name }); this.#next(); }
    else if (l.startsWith('bestmove')) {
      const req = this.cur; this.cur = null; this.stopping = false;
      if (req && !this.pending) { this.#push(req, true); this.emit({ type: 'done', id: req.id }); }
      this.#next();
    } else if (this.cur && !this.stopping) {
      const info = parseInfo(l, this.cur.turn);
      if (!info || info.bound) return;
      this.raw.set(info.multipv, info);
      const now = performance.now();
      if (now - this.last >= SEND_EVERY) this.#push(this.cur);
      else if (!this.flush) this.flush = setTimeout(() => { this.flush = null; if (this.cur && !this.stopping) this.#push(this.cur); }, SEND_EVERY);
    }
  }
  #push(req) {
    this.last = performance.now();
    const lines = [...this.raw.values()].sort((a, b) => a.multipv - b.multipv).slice(0, req.n).map((i) => compact(req.fen, i)).filter((l) => l.san.length);
    if (lines.length) this.emit({ type: 'update', id: req.id, fen: req.fen, depth: Math.max(...lines.map((l) => l.depth)), lines });
  }
  analyse({ id, fen, lines, depth }) {
    let c; try { c = new Chess(fen); } catch { this.emit({ type: 'error', code: 'bad-fen', message: 'That position could not be read.' }); return; }
    this.pending = { id, fen, depth, turn: fen.split(' ')[1], n: Math.min(lines, c.moves().length), over: c.isGameOver() ? resultOf(c) : null };
    if (this.cur) { if (!this.stopping) { this.stopping = true; this.proc.send('stop'); } } else this.#next();
  }
  #next() {
    if (!this.ready || this.cur || !this.pending) return;
    const req = this.pending; this.pending = null;
    this.raw = new Map();
    if (req.over) { this.emit({ type: 'update', id: req.id, fen: req.fen, depth: 0, lines: [], over: req.over }); this.emit({ type: 'done', id: req.id }); return; }
    this.cur = req;
    this.proc.send(`setoption name MultiPV value ${req.n}`);
    this.proc.send(`position fen ${req.fen}`);
    this.proc.send(`go depth ${req.depth}`);
  }
  close() { this.dead = true; clearTimeout(this.boot); clearTimeout(this.flush); try { this.proc.terminate(); } catch { /* gone */ } }
}

const IDLE = { status: 'off', name: null, error: null, code: null, lines: [], depth: 0, forFen: null, done: false, over: null };

// Streams the top lines for `fen` from Stockfish running in a Web Worker in this tab.
export function useLiveEngine({ enabled, fen, lines = 3, depth = 30 }) {
  const [state, setState] = useState(IDLE);
  const [attempt, setAttempt] = useState(0);
  const eng = useRef(null);
  const reqId = useRef(0);
  const want = useRef({ fen, lines, depth });
  want.current = { fen, lines, depth };

  const request = useCallback(() => {
    const e = eng.current;
    if (!e) return;
    const id = ++reqId.current, w = want.current;
    e.analyse({ id, fen: w.fen, lines: w.lines, depth: w.depth });
    setState((s) => ({ ...s, lines: [], forFen: null, done: false, depth: 0, over: null }));
  }, []);

  useEffect(() => {
    if (!enabled) { setState(IDLE); return undefined; }
    setState((s) => ({ ...IDLE, status: 'connecting', name: s.name }));
    const e = new LiveEngine((m) => {
      if (m.type === 'ready') { setState((s) => ({ ...s, status: 'ready', name: m.name, error: null })); }
      else if (m.type === 'update' && m.id === reqId.current) { if (m.lines.length) remember(m.fen, m.lines, m.depth); setState((s) => ({ ...s, lines: m.lines, depth: m.depth, forFen: m.fen, over: m.over ?? null })); }
      else if (m.type === 'done' && m.id === reqId.current) setState((s) => ({ ...s, done: true }));
      else if (m.type === 'error') setState((s) => ({ ...s, status: 'error', code: m.code, error: m.message }));
    });
    eng.current = e;
    try { e.start(); } catch { setState((s) => ({ ...s, status: 'error', code: 'engine-load', error: 'Stockfish could not be loaded in this browser.' })); }
    request();
    return () => { e.close(); eng.current = null; };
  }, [enabled, attempt, request]);

  useEffect(() => {
    if (!enabled) return undefined;
    const t = setTimeout(request, 90);
    return () => clearTimeout(t);
  }, [enabled, fen, lines, depth, request]);

  return { ...state, retry: () => setAttempt((a) => a + 1) };
}
