"""Gives the sample games the same extra fields real analysis produces.

Run after `npm run demo-data`:  python scripts/enrich_demo.py
It adds real opening names, blunder types (approximate, from the moves actually played) and made-up clock times.
The clock times are random, so they show what the screens look like, not any real pattern.
"""
import json
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "legacy" / "server"))
import clocks  # noqa: E402
from enrich import upgrade_record  # noqa: E402

PATH = ROOT / "src" / "data" / "demo-games.json"
data = json.loads(PATH.read_text(encoding="utf-8"))
rng = random.Random(20261125)


TC_SECONDS = {"10+0": (600, 0), "15+10": (900, 10), "3+0": (180, 0)}


def simulate_clocks(game: dict) -> None:
    base, inc = TC_SECONDS[game["tc"]]
    game["tcBase"], game["tcInc"] = base, inc
    pace = {"w": rng.uniform(0.7, 1.7), "b": rng.uniform(0.7, 1.7)}   # some players burn time, some do not
    left = {"w": float(base), "b": float(base)}
    for p in game["plies"]:
        side = p["c"]
        move_no = (p["n"] + 1) // 2
        typical = base / 55 * (0.35 if p["cls"] == "book" else 1.0)
        if move_no > 10 and rng.random() < 0.12:          # an occasional long think
            typical *= rng.uniform(3, 6)
        spent = min(max(0.4, rng.lognormvariate(0, 0.65) * typical * pace[side]), max(0.5, left[side] - 0.5))
        left[side] = max(0.5, left[side] - spent + inc)
        p["clk"], p["t"] = round(left[side], 1), round(spent, 1)


for g in data["games"]:
    base, inc = TC_SECONDS[g["tc"]]   # real PGNs write the time control in seconds
    g["pgn"] = g["pgn"].replace(f'[TimeControl "{g["tc"]}"]', f'[TimeControl "{base}{f"+{inc}" if inc else ""}"]')
    g["v"] = 1                      # treat as an older record so the upgrader fills in the new fields
    upgrade_record(g)
    simulate_clocks(g)

data["meta"]["note"] = "Sample data: made-up games, engine evaluations and clock times."
PATH.write_text(json.dumps(data, separators=(",", ":")), encoding="utf-8")

from collections import Counter  # noqa: E402
tags = Counter(p["tag"] for g in data["games"] for p in g["plies"] if g["color"] == p["c"] and "tag" in p)
print("games:", len(data["games"]), "| user mistake tags:", dict(tags))
print("openings:", Counter(g["opening"]["name"] for g in data["games"]).most_common(6))
