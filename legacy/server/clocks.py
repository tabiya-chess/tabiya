"""Reads the clock times that chess.com and lichess write into PGN comments ([%clk 0:09:58.7])."""
from typing import Optional


def parse_tc(tc: str):
    """'600+5' -> (600, 5). Daily and unknown controls -> (None, None)."""
    try:
        if not tc or "/" in tc or tc in ("-", "?"):
            return None, None
        base, _, inc = tc.partition("+")
        return int(base), int(inc or 0)
    except ValueError:
        return None, None


def clock_data(nodes: list, base: Optional[int], inc: Optional[int]) -> list:
    """One (seconds_left, seconds_spent) pair per move. Values are None when the PGN has no clock."""
    inc = inc or 0
    prev = {True: base, False: base}
    out = []
    for node in nodes:
        mover = node.parent.turn()
        clk = node.clock()
        if clk is None:
            out.append((None, None))
            continue
        before = prev[mover]
        spent = max(0.0, before + inc - clk) if before is not None else None
        prev[mover] = clk
        out.append((round(clk, 1), round(spent, 1) if spent is not None else None))
    return out
