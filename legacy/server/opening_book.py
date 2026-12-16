"""Opening names from the Lichess chess-openings dataset (CC0), matched by position.

Matching by position (not move order) means transpositions are recognised. The deepest named
position a game reaches gives its opening name and the point where it leaves the named lines.
"""
import re
from pathlib import Path
from typing import Optional

import chess

DIR = Path(__file__).resolve().parent / "openings"
_table: Optional[dict] = None


def table() -> dict:
    global _table
    if _table is None:
        t = {}
        for f in sorted(DIR.glob("*.tsv")):
            for line in f.read_text(encoding="utf-8").splitlines()[1:]:
                parts = line.split("\t")
                if len(parts) < 3:
                    continue
                eco, name, pgn = parts[0], parts[1], re.sub(r"\d+\.+", " ", parts[2])
                board = chess.Board()
                try:
                    for san in pgn.split():
                        board.push_san(san)
                except ValueError:
                    continue
                t.setdefault(board.epd(), (eco, name))
        _table = t
    return _table


def classify(moves: list) -> Optional[dict]:
    """moves: the game's moves from the standard start position. None if no named line is reached."""
    t = table()
    board = chess.Board()
    found = None
    for ply, mv in enumerate(moves[:40], 1):
        board.push(mv)
        hit = t.get(board.epd())
        if hit:
            found = (ply, hit)
    if not found:
        return None
    ply, (eco, name) = found
    family, _, variation = name.partition(":")
    return {"eco": eco, "name": family.strip(), "full": name, "variation": variation.strip(), "plies": ply}
