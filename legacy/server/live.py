"""Live analysis over a WebSocket: one Stockfish per browser connection, top lines streamed as they deepen.

Messages from the browser (JSON):
  {"type": "config",  "path": "...", "threads": 2, "hash": 256}
  {"type": "analyse", "id": 7, "fen": "...", "lines": 3, "depth": 30}
  {"type": "stop"}
Messages to the browser:
  {"type": "ready", "name": "Stockfish 17"}
  {"type": "update", "id": 7, "fen": "...", "depth": 18, "lines": [{"multipv", "depth", "cp"|"mate", "ev", "san", "uci"}]}
  {"type": "done", "id": 7}   (the search reached its depth limit)
  {"type": "error", "message": "..."}
Scores are always from White's point of view.
"""
import asyncio
import os
import shutil
import threading
import time
from pathlib import Path

import chess
import chess.engine

MAX_LINES = 5
MAX_PV_MOVES = 14
SEND_EVERY = 0.15          # seconds between updates
CAP_PAWNS = 30.0


def find_engine(path: str):
    p = (path or "").strip().strip('"')
    if p and Path(p).is_file():
        return p
    env = os.environ.get("TABIYA_STOCKFISH", "").strip().strip('"')
    if env and Path(env).is_file():
        return env
    return shutil.which("stockfish")


def compact(board: chess.Board, info: dict) -> dict:
    """Turn one engine info record into a small JSON-friendly line, with the moves written in SAN."""
    b = board.copy(stack=False)
    san, uci = [], []
    for mv in (info.get("pv") or [])[:MAX_PV_MOVES]:
        if mv not in b.legal_moves:
            break
        san.append(b.san(mv))
        uci.append(mv.uci())
        b.push(mv)
    w = info["score"].white()
    line = {"multipv": info.get("multipv", 1), "depth": info.get("depth", 0), "san": san, "uci": uci}
    if w.is_mate():
        m = w.mate() or 0
        line["mate"] = m
        line["ev"] = CAP_PAWNS if m > 0 else -CAP_PAWNS
    else:
        cp = w.score() or 0
        line["cp"] = cp
        line["ev"] = max(-CAP_PAWNS, min(CAP_PAWNS, cp / 100))
    return line


class LiveSession:
    def __init__(self, loop: asyncio.AbstractEventLoop, send):
        self.loop, self._send = loop, send
        self.engine = None
        self.settings = None
        self.cv = threading.Condition()
        self.pending = None
        self.current = None
        self.closed = False
        self.thread = threading.Thread(target=self._work, daemon=True)
        self.thread.start()

    # -- messages out (safe to call from any thread)
    def send(self, msg: dict):
        try:
            asyncio.run_coroutine_threadsafe(self._send(msg), self.loop)
        except RuntimeError:
            pass

    # -- commands in
    def configure(self, path: str, threads: int, hash_mb: int):
        found = find_engine(path)
        if not found:
            self.send({"type": "error", "code": "no-engine",
                       "message": "Stockfish was not found. Set its path on the Engine and sync page."})
            return
        want = (found, max(1, int(threads)), max(16, int(hash_mb)))
        with self.cv:
            if self.engine is not None and self.settings == want:
                self.send({"type": "ready", "name": self.engine.id.get("name", "UCI engine")})
                return
        self._stop_current()
        self._quit_engine()
        try:
            eng = chess.engine.SimpleEngine.popen_uci(found)
            opts = {}
            if "Threads" in eng.options:
                opts["Threads"] = want[1]
            if "Hash" in eng.options:
                opts["Hash"] = want[2]
            if opts:
                eng.configure(opts)
        except Exception as e:
            self.send({"type": "error", "code": "engine-start",
                       "message": f"That file did not start as a chess engine ({e.__class__.__name__})."})
            return
        with self.cv:
            self.engine, self.settings = eng, want
            self.cv.notify_all()
        self.send({"type": "ready", "name": eng.id.get("name", "UCI engine")})

    def analyse(self, req: dict):
        with self.cv:
            self.pending = req
            self.cv.notify_all()
        self._stop_current()

    def stop(self):
        with self.cv:
            self.pending = None
        self._stop_current()

    def close(self):
        with self.cv:
            self.closed = True
            self.pending = None
            self.cv.notify_all()
        self._stop_current()
        self.thread.join(timeout=3)
        self._quit_engine()

    # -- internals
    def _stop_current(self):
        a = self.current
        if a is not None:
            try:
                a.stop()
            except Exception:
                pass

    def _quit_engine(self):
        eng, self.engine, self.settings = self.engine, None, None
        if eng is not None:
            try:
                eng.quit()
            except Exception:
                try:
                    eng.close()
                except Exception:
                    pass

    def _work(self):
        while True:
            with self.cv:
                while not self.closed and (self.pending is None or self.engine is None):
                    self.cv.wait(0.5)
                if self.closed:
                    return
                req, self.pending = self.pending, None
            try:
                self._run(req)
            except Exception as e:   # never let one bad position kill the worker
                self.send({"type": "error", "code": "analysis", "message": f"Analysis failed ({e.__class__.__name__})."})

    def _newer(self) -> bool:
        return self.closed or self.pending is not None

    def _run(self, req: dict):
        try:
            board = chess.Board(req["fen"])
        except (ValueError, KeyError):
            self.send({"type": "error", "code": "bad-fen", "message": "That position could not be read."})
            return
        rid = req.get("id")
        n = max(1, min(MAX_LINES, int(req.get("lines", 3))))
        depth = max(1, min(60, int(req.get("depth", 30))))
        if board.is_game_over():
            self.send({"type": "update", "id": rid, "fen": req["fen"], "depth": 0, "lines": [], "over": board.result()})
            self.send({"type": "done", "id": rid})
            return
        n = min(n, board.legal_moves.count())
        raw, last = {}, 0.0
        with self.engine.analysis(board, chess.engine.Limit(depth=depth), multipv=n) as an:
            self.current = an
            try:
                if self._newer():
                    return
                for info in an:
                    if self._newer():
                        return
                    if "pv" not in info or "score" not in info:
                        continue
                    raw[info.get("multipv", 1)] = info
                    now = time.monotonic()
                    if now - last >= SEND_EVERY and len(raw) >= min(n, 1):
                        self._push(rid, board, raw, n)
                        last = now
                if not self._newer():
                    self._push(rid, board, raw, n)
                    self.send({"type": "done", "id": rid})
            finally:
                self.current = None

    def _push(self, rid, board, raw, n):
        lines = [compact(board, raw[k]) for k in sorted(raw)[:n] if raw[k].get("pv")]
        if lines:
            self.send({"type": "update", "id": rid, "fen": board.fen(), "depth": max(l["depth"] for l in lines), "lines": lines})
