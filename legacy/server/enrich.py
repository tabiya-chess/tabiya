"""Brings an older analysed game up to the current format without running the engine.

Adds the real opening name, clock times (when the PGN has them) and a blunder type for each mistake.
Without engine lines, the opponent's actual reply stands in for the refutation, so these tags are approximate.
Games analysed by the current version already carry exact tags and are left alone.
"""
import io

import chess
import chess.pgn

import clocks
import opening_book
import tagging

SCHEMA = 2


def upgrade_record(rec: dict) -> dict:
    if rec.get("v", 1) >= SCHEMA:
        return rec
    game = chess.pgn.read_game(io.StringIO(rec["pgn"]))
    nodes = list(game.mainline())
    moves = [n.move for n in nodes]
    board = game.board()

    if board.fen() == chess.STARTING_FEN:
        found = opening_book.classify(moves)
        if found:
            rec["opening"] = found

    base, inc = clocks.parse_tc(game.headers.get("TimeControl", ""))
    rec["tcBase"], rec["tcInc"] = base, inc
    for p, (clk, spent) in zip(rec["plies"], clocks.clock_data(nodes, base, inc)):
        if clk is not None:
            p["clk"] = clk
        if spent is not None:
            p["t"] = spent

    for i, p in enumerate(rec["plies"][: len(moves)]):
        if p["cls"] in ("mistake", "blunder"):
            best = chess.Move.from_uci(p["best"]["from"] + p["best"]["to"]) if p.get("best") else None
            reply = moves[i + 1] if i + 1 < len(moves) else None
            p["tag"] = tagging.tag_mistake(board.copy(stack=False), moves[i], best, reply)
        board.push(moves[i])
    rec["v"] = SCHEMA
    return rec
