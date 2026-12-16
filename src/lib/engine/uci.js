// A small UCI client for a Stockfish that talks through lines of text (a Web Worker in the browser).
// `spawn()` returns { send(line), onLine(fn), terminate() }, so tests can plug in a fake or a Node engine.

export class Cancelled extends Error { constructor() { super('Cancelled'); this.name = 'Cancelled'; } }
export class EngineStalled extends Error { constructor(m = 'Stockfish stopped responding.') { super(m); this.name = 'EngineStalled'; } }
export class PositionStalled extends Error { constructor() { super('Stockfish stopped responding on this position.'); this.name = 'PositionStalled'; } }

// "info depth 18 ... multipv 1 score cp 25 ... pv e2e4 e7e5" -> { multipv, depth, score (White's view), pv, bound } or null.
export function parseInfo(line, turn) {
  if (!line.startsWith('info ') || !/\bscore\b/.test(line) || !/\bpv\b/.test(line)) return null;
  const t = line.split(/\s+/);
  const at = (k) => t.indexOf(k);
  const depth = +t[at('depth') + 1] || 0;
  const multipv = at('multipv') > 0 ? +t[at('multipv') + 1] : 1;
  const si = at('score');
  const kind = t[si + 1], val = +t[si + 2];
  if (!['cp', 'mate'].includes(kind) || Number.isNaN(val)) return null;
  const sign = turn === 'w' ? 1 : -1;
  const bound = t[si + 3] === 'lowerbound' || t[si + 3] === 'upperbound' ? t[si + 3] : null;
  const pv = t.slice(at('pv') + 1);
  return { multipv, depth, score: kind === 'cp' ? { cp: val * sign } : { mate: val * sign }, pv, bound };
}

export class UciEngine {
  constructor(spawn, { hash = 16 } = {}) { this.spawn = spawn; this.hash = hash; this.name = 'Stockfish'; this.dead = true; this.search = null; this.waiters = []; }

  async start(timeout = 30000) {
    this.dead = false;
    this.proc = this.spawn();
    this.proc.onLine((l) => this.#line(l));
    const ok = this.#expect((l) => l === 'uciok', timeout);   // register before sending: a fast engine may answer at once
    this.send('uci');
    await ok;
    this.send(`setoption name Hash value ${this.hash}`);
    this.send('setoption name Threads value 1');
    const ready = this.#expect((l) => l === 'readyok', timeout);
    this.send('isready');
    await ready;
    return this;
  }
  send(cmd) { if (!this.dead) this.proc.send(cmd); }

  #expect(test, ms) {
    return new Promise((resolve, reject) => {
      const w = { test, resolve, reject, timer: setTimeout(() => { this.waiters = this.waiters.filter((x) => x !== w); this.terminate(new EngineStalled('Stockfish did not start in time.')); }, ms) };
      this.waiters.push(w);
    });
  }

  #line(l) {
    if (l.startsWith('id name ')) this.name = l.slice(8).trim();
    for (const w of [...this.waiters]) if (w.test(l)) { clearTimeout(w.timer); this.waiters = this.waiters.filter((x) => x !== w); w.resolve(l); }
    const s = this.search;
    if (!s) return;
    if (l.startsWith('bestmove')) {
      clearTimeout(s.timer); this.search = null;
      const lines = [...s.best.values()].sort((a, b) => a.multipv - b.multipv);
      if (!lines.length) s.reject(new EngineStalled('No evaluation was returned.')); else s.resolve({ lines });
      return;
    }
    const info = parseInfo(l, s.turn);
    if (!info) return;
    const old = s.best.get(info.multipv);
    if (info.bound && old && !old.bound) return;           // keep an exact score over a bound
    if (!old || info.depth >= old.depth) s.best.set(info.multipv, info);
  }

  // Resolves to { lines: [{ multipv, depth, score, pv }] } with scores from White's point of view.
  analyse(fen, { depth = 18, multipv = 1, timeMs = 30000, grace = 25000 } = {}) {
    if (this.dead) return Promise.reject(new EngineStalled('Engine is not running.'));
    if (this.search) return Promise.reject(new Error('A search is already running.'));
    return new Promise((resolve, reject) => {
      this.search = { resolve, reject, best: new Map(), turn: fen.split(' ')[1], timer: setTimeout(() => this.terminate(new EngineStalled()), timeMs + grace) };
      this.send(`setoption name MultiPV value ${multipv}`);
      this.send(`position fen ${fen}`);
      this.send(`go depth ${depth} movetime ${timeMs}`);
    });
  }
  newGame() { this.send('ucinewgame'); }

  // Kills the engine. Anything waiting is rejected with `err`.
  terminate(err = new Cancelled()) {
    if (this.dead) return;
    this.dead = true;
    try { this.proc.terminate(); } catch { /* already gone */ }
    if (this.search) { clearTimeout(this.search.timer); this.search.reject(err); this.search = null; }
    for (const w of this.waiters) { clearTimeout(w.timer); w.reject(err); }
    this.waiters = [];
  }
}

// Browser spawn function for a classic Web Worker running stockfish.js.
export const workerSpawn = (url) => () => {
  const w = new Worker(url);
  let cb = () => {};
  w.onmessage = (e) => { const d = e.data; if (typeof d === 'string') d.split('\n').forEach((x) => x && cb(x.trim())); };
  w.onerror = () => cb('__error__');
  return { send: (c) => w.postMessage(c), onLine: (f) => { cb = f; }, terminate: () => w.terminate() };
};

// A UciEngine that cannot hang a run: every search has a cap, a stuck or crashed engine is restarted, and
// the position is tried once more before giving up with PositionStalled.
export class GuardedEngine {
  constructor(spawn, { hash = 16, cap = 30000, grace = 25000, cancelled = () => false } = {}) {
    Object.assign(this, { spawn, hash, cap, grace, cancelled, engine: null, name: 'Stockfish' });
  }
  async #boot() { this.engine = new UciEngine(this.spawn, { hash: this.hash }); await this.engine.start(); this.name = this.engine.name; }
  async start() { await this.#boot(); return this; }
  newGame() { this.engine?.newGame(); }
  async analyse(fen, { depth = 18, multipv = 1 } = {}) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (this.cancelled()) throw new Cancelled();
      try {
        if (!this.engine || this.engine.dead) await this.#boot();
        return await this.engine.analyse(fen, { depth, multipv, timeMs: this.cap, grace: this.grace });
      } catch (e) {
        if (this.cancelled() || e instanceof Cancelled) throw new Cancelled();
        this.engine?.terminate(new Cancelled());
        if (attempt === 2) throw new PositionStalled();
      }
    }
    throw new PositionStalled();
  }
  quit() { this.engine?.terminate(new Cancelled()); }
}
