"""Extra move labels in the style of chess.com's review: Brilliant and Great.

Both are heuristics layered on the engine's numbers, and both only apply to moves that are already
the engine's best.

Brilliant: a real material sacrifice that the engine still prefers, in a position that was not already won.
Great: the best move when the next-best move is clearly worse, so it was close to the only good choice.
"""
import chess

from tagging import VAL, _victim


def is_sacrifice(board_before: chess.Board, move: chess.Move, reply) -> bool:
    """Does the move give up at least two pawns of material that the opponent's best reply simply takes?"""
    if reply is None:
        return False
    after = board_before.copy(stack=False)
    after.push(move)
    if not after.is_capture(reply):
        return False
    lost = _victim(after, reply)
    if lost < 3:
        return False
    won = _victim(board_before, move)
    return won - lost <= -2


def is_brilliant(board_before, move, reply, *, win_before: float, after_pawns: float, mate_after: bool) -> bool:
    return (not mate_after and win_before < 80 and after_pawns >= -0.2
            and is_sacrifice(board_before, move, reply))


def is_great(*, win_best: float, win_second: float) -> bool:
    """`win_best` and `win_second` are win percentages for the side to move after its best and second-best moves."""
    return win_best >= 35 and win_best - win_second >= 15
