"""Tabiya backend.

Downloads your games from chess.com, analyses every move with a local Stockfish, and serves
the results to the React app in the same shape as src/data/demo-games.json.

Run:  python server/app.py      (listens on http://127.0.0.1:8000)
"""
import asyncio
import hashlib
import io
import json
import math
import os
import re
import threading
import time
import traceback
from datetime import date, datetime
from pathlib import Path
from typing import Optional

import chess
import chess.engine
import chess.pgn
import requests
import uvicorn
from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

import clocks
import live
import opening_book
import quality
import tagging
from enrich import SCHEMA, upgrade_record

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
RAW = DATA / "raw"        # chess.com game records, one file per game
OUT = DATA / "analysed"   # finished analysis, one file per game
STATE = DATA / "state.json"
UA = {"User-Agent": "Tabiya/0.1 (personal game review on localhost)"}

# ---------------------------------------------------------------- helpers


def safe(name: str) -> str:
    return re.sub(r"[^a-z0-9_.-]", "_", name.lower())


def read_json(path: Path, default=None):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def write_json(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(obj, separators=(",", ":")), encoding="utf-8")
    tmp.replace(path)


def fetch_json(url: str, tries: int = 4):
    """GET a chess.com public-API URL, politely retrying when rate limited."""
    for attempt in range(tries):
        r = requests.get(url, headers=UA, timeout=30)
        if r.status_code == 429:
            time.sleep(2 * (attempt + 1))
            continue
        if r.status_code == 404:
            raise LookupError("not found")
        r.raise_for_status()
        return r.json()
    raise RuntimeError("chess.com is rate limiting requests. Try again in a minute.")


# ---------------------------------------------------------------- chess.com -> record skeleton

TERMS = {
    "checkmated": "Checkmate", "resigned": "Resignation", "timeout": "Timeout", "abandoned": "Abandoned",
    "agreed": "Agreed draw", "repetition": "Repetition", "stalemate": "Stalemate",
    "insufficient": "Insufficient material", "timevsinsufficient": "Timeout vs insufficient material",
    "50move": "50-move rule", "kingofthehill": "King of the hill", "threecheck": "Three checks",
    "bughousepartnerlose": "Partner lost",
}
STOP_WORDS = {"Opening", "Defense", "Game", "Gambit", "Attack", "System", "Countergambit"}


ALL_CLASSES = ["rapid", "blitz", "bullet", "daily"]


def format_tc(tc: str) -> str:
    """'600+5' -> '10+5'. Anything unreadable becomes a dash."""
    try:
        if "/" in tc:
            return "daily"
        base, _, inc = tc.partition("+")
        base_s, inc_s = int(base), int(inc or 0)
        return f"{base_s // 60}+{inc_s}" if base_s % 60 == 0 else f"{base_s}s+{inc_s}"
    except ValueError:
        return "–"


def class_from_tc(tc: str) -> str:
    """Guess bullet / blitz / rapid / daily from a PGN TimeControl value."""
    try:
        if "/" in tc:
            return "Daily"
        base, _, inc = tc.partition("+")
        est = int(base) + 40 * int(inc or 0)
        return "Bullet" if est < 180 else "Blitz" if est < 600 else "Rapid"
    except ValueError:
        return "Other"


def parse_opening(headers) -> dict:
    eco = headers.get("ECO", "") or "?"
    slug = (headers.get("ECOUrl", "") or "").rstrip("/").rsplit("/", 1)[-1]
    words, rest, hit = [], [], False
    for tok in slug.split("-"):
        if re.match(r"^\d+\.", tok):
            hit = True
        (rest if hit else words).append(tok)
    full = " ".join(words)
    if not full and headers.get("Opening"):
        full = headers["Opening"].strip()
        return {"eco": eco, "name": full.split(":")[0].strip(), "full": full, "plies": 8}
    full = full or "Unknown opening"
    short = []
    for w in words:
        short.append(w)
        if w in STOP_WORDS:
            break
    name = " ".join(short if short and short[-1] in STOP_WORDS else words[:3]) or full
    plies = 8
    if rest:
        m = re.match(r"^(\d+)\.(\.\.)?", rest[0])
        if m:
            start = int(m.group(1)) * 2 - (0 if m.group(2) else 1)
            plies = start - 1 + len(rest)
    return {"eco": eco, "name": name, "full": full, "plies": max(4, min(plies, 16))}


def skeleton(g: dict, user: str) -> Optional[dict]:
    """Turn one chess.com API game into the base record (no analysis yet). None = skip."""
    if g.get("rules", "chess") != "chess" or not g.get("pgn"):
        return None
    white, black = g["white"], g["black"]
    me_white = white["username"].lower() == user.lower()
    if not me_white and black["username"].lower() != user.lower():
        return None
    me, opp = (white, black) if me_white else (black, white)
    outcome = "W" if me["result"] == "win" else "L" if opp["result"] == "win" else "D"
    code = opp["result"] if outcome == "W" else me["result"]
    result = "1-0" if white["result"] == "win" else "0-1" if black["result"] == "win" else "1/2-1/2"
    when = datetime.fromtimestamp(g["end_time"])
    hdr = chess.pgn.read_headers(io.StringIO(g["pgn"]))
    tc = format_tc(g["time_control"])
    return {
        "id": g["url"].rstrip("/").rsplit("/", 1)[-1],
        "date": when.strftime("%Y-%m-%d"), "time": when.strftime("%H:%M"),
        "tc": tc, "cat": g.get("time_class", "rapid").capitalize(),
        "color": "w" if me_white else "b", "opp": opp["username"], "oppRating": opp.get("rating", 0),
        "rating": me.get("rating", 0), "result": result, "outcome": outcome,
        "term": TERMS.get(code, code.replace("_", " ").capitalize()),
        "opening": parse_opening(hdr), "pgn": g["pgn"], "source": "chess.com",
    }


def my_side(headers, user: str, side: str) -> Optional[str]:
    """Which colour did the user play? Match the name in the PGN, else use the chosen side."""
    u = user.strip().lower()
    w, b = headers.get("White", "").strip().lower(), headers.get("Black", "").strip().lower()
    if u and w == u and b != u:
        return "w"
    if u and b == u and w != u:
        return "b"
    return side if side in ("w", "b") else None


def elo(v) -> int:
    try:
        return int(v)
    except (TypeError, ValueError):
        return 0


def record_from_pgn(game: chess.pgn.Game, user: str, side: str):
    """Build a base record from one imported PGN game. Returns (record, None) or (None, reason)."""
    h = game.headers
    if h.get("Variant", "Standard").lower() not in ("standard", "chess", "from position"):
        return None, f"{h.get('Variant')} games are not supported"
    moves = list(game.mainline_moves())
    if len(moves) < 2:
        return None, "no moves"
    if game.errors:
        return None, f"illegal or unreadable move ({game.errors[0]})"
    me = my_side(h, user, side)
    if me is None:
        return None, f"could not tell which side you played ({h.get('White', '?')} vs {h.get('Black', '?')}); choose White or Black"
    res = h.get("Result", "*")
    outcome = "D" if res not in ("1-0", "0-1") else "W" if (res == "1-0") == (me == "w") else "L"
    board = game.end().board()
    if board.is_checkmate():
        term = "Checkmate"
    elif board.is_stalemate():
        term = "Stalemate"
    elif res == "*":
        term = "Unfinished"
    else:
        m = re.search(r"by (.+)$", h.get("Termination", ""))
        term = (m.group(1).strip().capitalize() if m else (h.get("Termination") or "Not recorded").strip().capitalize())
    d = re.match(r"^(\d{4})\.(\d{2})\.(\d{2})$", h.get("Date", ""))
    when = f"{d.group(1)}-{d.group(2)}-{d.group(3)}" if d else date.today().isoformat()
    clock = (h.get("StartTime") or h.get("UTCTime") or h.get("EndTime") or "00:00")[:5]
    tc_raw = h.get("TimeControl", "")
    exporter = chess.pgn.StringExporter(headers=True, variations=False, comments=True)  # comments keep the clock times
    text = game.accept(exporter)
    gid = "pgn-" + hashlib.sha1(text.encode("utf-8")).hexdigest()[:10]
    mine, theirs = ("White", "Black") if me == "w" else ("Black", "White")
    return {
        "id": gid, "date": when, "time": clock if re.match(r"^\d\d:\d\d$", clock) else "00:00",
        "tc": format_tc(tc_raw), "cat": class_from_tc(tc_raw), "color": me,
        "opp": h.get(theirs, "?"), "oppRating": elo(h.get(theirs + "Elo")), "rating": elo(h.get(mine + "Elo")),
        "result": res if res in ("1-0", "0-1", "1/2-1/2") else "1/2-1/2", "outcome": outcome, "term": term,
        "opening": parse_opening(h), "pgn": text, "source": "pgn",
    }, None


# ---------------------------------------------------------------- analysis

CLASS_KEYS = ["book", "brilliant", "great", "best", "good", "inaccuracy", "mistake", "blunder"]


def classify(loss: float) -> str:
    return "best" if loss < 0.1 else "good" if loss < 0.4 else "inaccuracy" if loss < 1.0 else "mistake" if loss < 2.0 else "blunder"


def win_pct(pawns: float) -> float:
    return 50 + 50 * (2 / (1 + math.exp(-0.00368208 * pawns * 100)) - 1)


def move_accuracy(before: float, after: float) -> float:
    return max(0.0, min(100.0, 103.1668 * math.exp(-0.04354 * (win_pct(before) - win_pct(after))) - 3.1669))


def pawns(score: chess.engine.PovScore, color: chess.Color) -> float:
    return max(-15.0, min(15.0, score.pov(color).score(mate_score=1500) / 100))


def shown_ev(score: chess.engine.PovScore) -> float:
    w = score.white()
    if w.is_mate():
        return 30.0 if (w.mate() or 0) > 0 else -30.0
    return pawns(score, chess.WHITE)


class Cancelled(Exception):
    pass


def alternatives(engine, board: chess.Board, limit, color: chess.Color, played: chess.Move) -> list:
    """Other moves nearly as good as the engine's best (within 0.3 pawns), so Training can accept them."""
    try:
        infos = engine.analyse(board, limit, multipv=3)
    except chess.engine.EngineError:
        return []
    if not isinstance(infos, list) or not infos or not infos[0].get("pv"):
        return []
    top = pawns(infos[0]["score"], color)
    out = []
    for info in infos[1:]:
        if not info.get("pv"):
            continue
        mv = info["pv"][0]
        if mv != played and pawns(info["score"], color) >= top - 0.3:
            out.append({"san": board.san(mv), "from": chess.square_name(mv.from_square), "to": chess.square_name(mv.to_square)})
    return out


def second_best(engine, board: chess.Board, limit, color: chess.Color):
    """Evaluation (pawns, for `color`) of the engine's second-best move, or None if there is only one sensible move."""
    try:
        infos = engine.analyse(board, limit, multipv=2)
    except chess.engine.EngineError:
        return None
    if isinstance(infos, list) and len(infos) >= 2 and infos[1].get("pv"):
        return pawns(infos[1]["score"], color)
    return None


def analyse_game(engine, rec: dict, depth: int, progress, cancelled) -> dict:
    game = chess.pgn.read_game(io.StringIO(rec["pgn"]))
    board = game.board()
    nodes = list(game.mainline())
    moves = [n.move for n in nodes]
    limit = chess.engine.Limit(depth=depth)

    if board.fen() == chess.STARTING_FEN:   # real opening name and where the named lines end
        found = opening_book.classify(moves)
        if found:
            rec = {**rec, "opening": found}
    base, inc = clocks.parse_tc(game.headers.get("TimeControl", ""))
    clock = clocks.clock_data(nodes, base, inc)

    before_info = engine.analyse(board, limit)
    plies, accs = [], {"w": [], "b": []}
    counts = {s: {k: 0 for k in CLASS_KEYS} for s in "wb"}
    book_plies = rec["opening"]["plies"]

    for i, mv in enumerate(moves):
        if cancelled():
            raise Cancelled()
        progress(i + 1, len(moves))
        color = board.turn
        side = "w" if color == chess.WHITE else "b"
        san = board.san(mv)
        best_mv = (before_info.get("pv") or [None])[0]
        best_san = board.san(best_mv) if best_mv else None
        before = pawns(before_info["score"], color)
        mate_before = before_info["score"].pov(color).is_mate() and (before_info["score"].pov(color).mate() or 0) > 0
        board_before = board.copy(stack=False)
        board.push(mv)

        reply, mate_after = None, False
        if board.is_checkmate():
            after, ev, after_info = 15.0, (30.0 if color == chess.WHITE else -30.0), None
        elif board.is_game_over(claim_draw=False):
            after, ev, after_info = 0.0, 0.0, None
        else:
            after_info = engine.analyse(board, limit)
            after, ev = pawns(after_info["score"], color), shown_ev(after_info["score"])
            reply = (after_info.get("pv") or [None])[0]
            ps = after_info["score"].pov(color)
            mate_after = ps.is_mate() and (ps.mate() or 0) < 0

        same = best_mv is not None and mv == best_mv
        loss = 0.0 if same else min(12.0, max(0.0, before - after))
        cls = "best" if same else classify(loss)
        if i + 1 <= book_plies and loss < 0.3:   # still in named opening lines and nothing lost: not graded
            cls, loss = "book", 0.0
        elif same:                                # best moves can be upgraded to brilliant or great
            win_before = win_pct(before)
            if quality.is_brilliant(board_before, mv, reply, win_before=win_before, after_pawns=after, mate_after=mate_after):
                cls = "brilliant"
            elif 3 < win_before < 97:
                second = second_best(engine, board_before, limit, color)
                if second is not None and quality.is_great(win_best=win_pct(before), win_second=win_pct(second)):
                    cls = "great"
        counts[side][cls] += 1
        if cls != "book":
            accs[side].append(100.0 if same else move_accuracy(before, after))

        ply = {
            "n": i + 1, "c": side, "san": san, "from": chess.square_name(mv.from_square), "to": chess.square_name(mv.to_square),
            "fen": board.fen(), "ev": round(ev, 2), "loss": round(loss, 2), "cls": cls,
            "best": ({"san": best_san, "from": chess.square_name(best_mv.from_square), "to": chess.square_name(best_mv.to_square)}
                     if best_mv and not same and loss >= 0.4 else None),
        }
        if cls in ("mistake", "blunder"):
            ply["tag"] = tagging.tag_mistake(board_before, mv, best_mv, reply, mate_before=mate_before, mate_after=mate_after)
            if best_mv is not None and not same:
                ply["alts"] = alternatives(engine, board_before, limit, color, mv)
        clk, spent = clock[i] if i < len(clock) else (None, None)
        if clk is not None:
            ply["clk"] = clk
        if spent is not None:
            ply["t"] = spent
        plies.append(ply)
        if after_info is not None:
            before_info = after_info

    avg = lambda xs: round(sum(xs) / len(xs), 1) if xs else 100.0
    return {**rec, "acc": {"w": avg(accs["w"]), "b": avg(accs["b"])}, "counts": counts, "plies": plies,
            "tcBase": base, "tcInc": inc, "v": SCHEMA,
            "depth": depth, "analysedAt": datetime.now().isoformat(timespec="seconds")}


def open_engine(path: str, threads: int, hash_mb: int):
    engine = chess.engine.SimpleEngine.popen_uci(path)
    opts = {}
    if "Threads" in engine.options:
        opts["Threads"] = max(1, threads)
    if "Hash" in engine.options:
        opts["Hash"] = max(16, hash_mb)
    if opts:
        engine.configure(opts)
    return engine


class PositionStalled(Exception):
    """The engine could not finish a position even after a restart."""


class GuardedEngine:
    """A Stockfish wrapper for batch analysis that cannot hang the run.

    - Every search has a time cap, so a hard position cannot take forever.
    - A watchdog thread kills the engine if a search overruns its cap by a wide margin, or if you press Stop.
    - A killed or crashed engine is restarted and the position is tried once more.
    """

    def __init__(self, path: str, threads: int, hash_mb: int, cancelled, cap: float = 30.0, grace: float = 25.0):
        self.args = (path, threads, hash_mb)
        self.cancelled, self.cap, self.grace = cancelled, cap, grace
        self.engine = open_engine(*self.args)
        self.id = self.engine.id
        self.busy_since = None
        self.stop = threading.Event()
        self.thread = threading.Thread(target=self._watch, daemon=True)
        self.thread.start()

    def _watch(self):
        while not self.stop.wait(0.4):
            since = self.busy_since
            if since is not None and (self.cancelled() or time.monotonic() - since > self.cap + self.grace):
                self._kill()

    def _kill(self):
        try:
            self.engine.close()
        except Exception:
            pass

    def _restart(self):
        self._kill()
        self.engine = open_engine(*self.args)
        self.id = self.engine.id

    def analyse(self, board, limit, **kw):
        lim = chess.engine.Limit(depth=limit.depth, time=self.cap)
        for attempt in (1, 2):
            self.busy_since = time.monotonic()
            try:
                return self.engine.analyse(board, lim, **kw)
            except (chess.engine.EngineTerminatedError, chess.engine.EngineError, OSError, RuntimeError):
                if self.cancelled():
                    raise Cancelled()
                if attempt == 2:
                    raise PositionStalled("Stockfish stopped responding on this position.")
                self._restart()
            finally:
                self.busy_since = None
        raise PositionStalled("Stockfish stopped responding on this position.")

    def quit(self):
        self.stop.set()
        self._kill()


# ---------------------------------------------------------------- job runner

lock = threading.Lock()
cancel_flag = threading.Event()
job = {"phase": "idle", "message": "", "done": 0, "total": 0, "current": None, "ply": 0, "plies": 0,
       "error": None, "eta": None, "user": None}


def set_job(**kw):
    with lock:
        job.update(kw)


class RunRequest(BaseModel):
    user: str = Field(min_length=1)
    start: Optional[str] = None      # "YYYY-MM"
    end: Optional[str] = None
    path: str
    depth: int = Field(18, ge=6, le=32)
    threads: int = Field(2, ge=1, le=64)
    hash: int = Field(256, ge=16, le=16384)
    skip: bool = True
    classes: list[str] = Field(default_factory=lambda: list(ALL_CLASSES))   # rapid / blitz / bullet / daily
    mode: str = "both"                # both | download | analyse
    limit: Optional[int] = Field(None, ge=1)   # analyse at most this many (newest first)
    ids: Optional[list[str]] = None   # analyse exactly these games (used after a PGN import)


class ImportRequest(BaseModel):
    user: str = Field(min_length=1)
    pgn: str = Field(min_length=1)
    side: str = "auto"                # auto | w | b : used when your name is not in the PGN


def sync_games(user: str, start: Optional[str], end: Optional[str], classes) -> int:
    set_job(phase="syncing", message="Looking up your chess.com archives", done=0, total=0)
    try:
        archives = fetch_json(f"https://api.chess.com/pub/player/{user.lower()}/games/archives")["archives"]
    except LookupError:
        raise RuntimeError(f"chess.com has no player called “{user}”. Check the username.")
    keep = []
    for url in archives:
        ym = "-".join(url.rstrip("/").split("/")[-2:])
        if (not start or ym >= start) and (not end or ym <= end):
            keep.append((ym, url))
    saved = 0
    for k, (ym, url) in enumerate(keep):
        if cancel_flag.is_set():
            raise Cancelled()
        set_job(message=f"Downloading {ym}", done=k, total=len(keep))
        for g in fetch_json(url).get("games", []):
            rec = skeleton(g, user)
            if rec is None or rec["cat"].lower() not in classes:
                continue
            f = RAW / safe(user) / f"{rec['id']}.json"
            if not f.exists():
                write_json(f, rec)
                saved += 1
        time.sleep(0.3)
    return saved


def run_job(req: RunRequest):
    try:
        cancel_flag.clear()
        user = req.user.strip()
        set_job(error=None, user=user, eta=None, current=None)
        classes = {c.lower() for c in req.classes} or set(ALL_CLASSES)
        saved = 0
        if req.mode in ("both", "download"):
            saved = sync_games(user, req.start, req.end, classes)
            if req.mode == "download":
                write_json(STATE, {"user": user})
                set_job(phase="done", message=f"Downloaded {saved} new games. Press “Analyse downloaded games” when you want them reviewed.", done=0, total=0)
                return

        todo = []
        for f in (RAW / safe(user)).glob("*.json"):
            rec = read_json(f)
            if not rec:
                continue
            if req.ids is not None:
                if rec["id"] not in req.ids:
                    continue
            elif rec.get("source", "chess.com") == "chess.com":
                if req.start and rec["date"][:7] < req.start or req.end and rec["date"][:7] > req.end:
                    continue
                if rec["cat"].lower() not in classes:
                    continue
            done = read_json(OUT / safe(user) / f.name)
            if req.skip and done and done.get("depth", 0) >= req.depth:
                continue
            todo.append(rec)
        todo.sort(key=lambda r: r["date"] + r["time"], reverse=True)
        if req.limit:
            todo = todo[: req.limit]
        if not todo:
            write_json(STATE, {"user": user})
            what = f"Downloaded {saved} new games. " if req.mode == "both" else ""
            set_job(phase="done", message=f"{what}Nothing new to analyse for these settings.", done=0, total=0)
            return

        set_job(phase="analysing", message="Starting Stockfish", done=0, total=len(todo))
        engine = GuardedEngine(req.path, req.threads, req.hash, cancel_flag.is_set,
                               cap=float(os.environ.get("TABIYA_SEARCH_CAP", 30)), grace=float(os.environ.get("TABIYA_SEARCH_GRACE", 25)))
        name = engine.id.get("name", "Stockfish")
        t0 = time.time()
        skipped = []
        try:
            for k, rec in enumerate(todo):
                set_job(done=k, current=f"vs {rec['opp']} on {rec['date']}", message=f"Analysing game {k + 1} of {len(todo)}")
                try:
                    result = analyse_game(engine, rec, req.depth, lambda p, n: set_job(ply=p, plies=n), cancel_flag.is_set)
                except Cancelled:
                    raise
                except Exception as e:   # one bad game must not stop the whole run
                    traceback.print_exc()
                    skipped.append(f"vs {rec['opp']} on {rec['date']} ({e.__class__.__name__})")
                    set_job(done=k + 1)
                    continue
                result["engine"] = name
                write_json(OUT / safe(user) / f"{rec['id']}.json", result)
                per = (time.time() - t0) / (k + 1)
                set_job(done=k + 1, eta=round(per * (len(todo) - k - 1)))
        finally:
            engine.quit()
        write_json(STATE, {"user": user})
        note = f" Skipped {len(skipped)} the engine could not finish: {'; '.join(skipped[:3])}{'…' if len(skipped) > 3 else ''}." if skipped else ""
        set_job(phase="done", message=f"Analysed {len(todo) - len(skipped)} of {len(todo)} games.{note}", current=None)
    except Cancelled:
        set_job(phase="cancelled", message="Stopped. Games finished so far are saved.", current=None)
    except FileNotFoundError:
        set_job(phase="error", error=f"Stockfish was not found at {req.path}. Check the path on the Engine and sync screen.")
    except Exception as e:  # report anything else to the UI, keep a full trace in the terminal
        traceback.print_exc()
        set_job(phase="error", error=str(e) or e.__class__.__name__)


# ---------------------------------------------------------------- API

app = FastAPI(title="Tabiya")
app.add_middleware(CORSMiddleware, allow_origins=["http://127.0.0.1:5173", "http://localhost:5173"], allow_methods=["*"], allow_headers=["*"])


@app.get("/api/health")
def health(path: str = ""):
    try:
        import websockets  # noqa: F401  (uvicorn needs it for live analysis)
        live_ok = True
    except ImportError:
        try:
            import wsproto  # noqa: F401
            live_ok = True
        except ImportError:
            live_ok = False
    out = {"ok": True, "stockfish": None, "live": live_ok}
    p = path.strip().strip('"')
    if p:
        if not Path(p).is_file():
            out["stockfish"] = {"found": False, "reason": "No file at that path."}
        else:
            try:
                eng = chess.engine.SimpleEngine.popen_uci(p)
                out["stockfish"] = {"found": True, "name": eng.id.get("name", "UCI engine")}
                eng.quit()
            except Exception as e:
                out["stockfish"] = {"found": False, "reason": f"That file did not start as a chess engine ({e.__class__.__name__})."}
    return out


@app.websocket("/api/live")
async def live_analysis(ws: WebSocket):
    """Live top-lines analysis for the Review board. See live.py for the message format."""
    await ws.accept()
    loop = asyncio.get_running_loop()
    session = live.LiveSession(loop, ws.send_json)
    try:
        while True:
            msg = await ws.receive_json()
            kind = msg.get("type")
            if kind == "config":
                await loop.run_in_executor(None, session.configure, msg.get("path", ""), msg.get("threads", 2), msg.get("hash", 256))
            elif kind == "analyse":
                session.analyse(msg)
            elif kind == "stop":
                session.stop()
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        await loop.run_in_executor(None, session.close)


@app.get("/api/status")
def status(user: str = ""):
    with lock:
        snap = dict(job)
    u = user or snap.get("user") or (read_json(STATE, {}) or {}).get("user") or ""
    snap["downloaded"] = len(list((RAW / safe(u)).glob("*.json"))) if u else 0
    snap["analysed"] = len(list((OUT / safe(u)).glob("*.json"))) if u else 0
    return snap


@app.post("/api/run")
def run(req: RunRequest):
    with lock:
        if job["phase"] in ("syncing", "analysing"):
            raise HTTPException(409, "A run is already in progress.")
        job.update(phase="syncing", message="Starting", done=0, total=0, error=None, user=req.user.strip())
    req.path = req.path.strip().strip('"')
    threading.Thread(target=run_job, args=(req,), daemon=True).start()
    return {"started": True}


@app.post("/api/import")
def import_pgn(req: ImportRequest):
    """Save games from pasted or uploaded PGN text. Analysis is started separately with /api/run."""
    user = req.user.strip()
    stream = io.StringIO(req.pgn)
    ids, imported, duplicates, problems, n = [], 0, 0, [], 0
    while True:
        try:
            game = chess.pgn.read_game(stream)
        except Exception as e:  # a badly broken game: stop reading rather than loop forever
            problems.append(f"Stopped reading the file: {e.__class__.__name__}")
            break
        if game is None:
            break
        n += 1
        rec, why = record_from_pgn(game, user, req.side)
        if rec is None:
            if len(problems) < 8:
                problems.append(f"Game {n}: {why}")
            continue
        f = RAW / safe(user) / f"{rec['id']}.json"
        if f.exists():
            duplicates += 1
        else:
            write_json(f, rec)
            imported += 1
        ids.append(rec["id"])
    return {"found": n, "imported": imported, "duplicates": duplicates, "skipped": n - len(ids), "ids": ids, "problems": problems}


@app.post("/api/cancel")
def cancel():
    cancel_flag.set()
    return {"ok": True}


@app.get("/api/games")
def games(user: str = ""):
    u = user or (read_json(STATE, {}) or {}).get("user") or job.get("user") or ""
    folder = OUT / safe(u) if u else None
    items = []
    for f in (folder.glob("*.json") if folder and folder.is_dir() else []):
        g = read_json(f)
        if g and g.get("v", 1) < SCHEMA:       # analysed by an older version: add names, clocks, tags (no engine needed)
            try:
                g = upgrade_record(g)
                write_json(f, g)
            except Exception:
                traceback.print_exc()
        items.append(g)
    items = sorted([g for g in items if g], key=lambda g: g["date"] + g["time"], reverse=True)
    depth = min((g.get("depth", 0) for g in items), default=0)
    engine = items[0].get("engine", "Stockfish") if items else "Stockfish"
    return {"meta": {"player": u, "platform": "chess.com", "engine": engine, "depth": depth,
                     "generatedAt": datetime.now().strftime("%Y-%m-%d")}, "games": items}


dist = ROOT.parent / "dist"
if dist.is_dir():  # after `npm run build`, one process serves both the API and the app
    app.mount("/", StaticFiles(directory=dist, html=True), name="web")

if __name__ == "__main__":
    DATA.mkdir(exist_ok=True)
    print("Tabiya backend on http://127.0.0.1:8000")
    uvicorn.run(app, host="127.0.0.1", port=8000, log_level="warning")
