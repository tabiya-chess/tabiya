"""Why was this move a mistake? A rough, rule-based answer for each mistake or blunder.

These are heuristics, not proof. They look at the position before the move, the move played,
the engine's preferred move, and the opponent's reply that punished it. Exactly one tag is returned.
"""
import chess

VAL = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}

TAGS = ["allowed-mate", "back-rank", "hung-piece", "allowed-fork", "missed-mate",
        "missed-capture", "missed-fork", "missed-check", "positional"]


def _victim(board: chess.Board, move: chess.Move) -> int:
    if board.is_en_passant(move):
        return 1
    p = board.piece_at(move.to_square)
    return VAL[p.piece_type] if p else 0


def capture_gain(board: chess.Board, move: chess.Move) -> int:
    """Material a capture wins, counting one recapture. `board` is the position before the move."""
    v = _victim(board, move)
    if v == 0:
        return 0
    attacker = board.piece_at(move.from_square)
    if attacker is None:
        return 0
    defended = board.is_attacked_by(not board.turn, move.to_square)
    return v - (VAL[attacker.piece_type] if defended else 0)


def is_fork(board: chess.Board, square: int, owner: chess.Color) -> bool:
    """Does the piece on `square` attack two or more things worth winning, and survive there?"""
    piece = board.piece_at(square)
    if piece is None or piece.color != owner:
        return False
    enemy = not owner
    hits = 0
    for sq in board.attacks(square):
        t = board.piece_at(sq)
        if t is None or t.color != enemy:
            continue
        if t.piece_type == chess.KING:
            hits += 1
        elif VAL[t.piece_type] >= 3 and (VAL[t.piece_type] > VAL[piece.piece_type] or not board.is_attacked_by(enemy, sq)):
            hits += 1
    if hits < 2:
        return False
    return (not board.is_attacked_by(enemy, square)) or board.is_attacked_by(owner, square)


def is_back_rank_mate(board: chess.Board, mated: chess.Color) -> bool:
    """`board` is after a checkmate. True if the king was mated on its own back rank by a rook or queen."""
    king = board.king(mated)
    back = 0 if mated == chess.WHITE else 7
    if king is None or chess.square_rank(king) != back:
        return False
    for sq in board.checkers():
        p = board.piece_at(sq)
        if p and p.piece_type in (chess.ROOK, chess.QUEEN) and chess.square_rank(sq) == back:
            return True
    return False


def tag_mistake(before: chess.Board, played: chess.Move, best, reply, *, mate_before: bool = False, mate_after: bool = False) -> str:
    mover = before.turn
    after = before.copy(stack=False)
    after.push(played)

    # The opponent's reply is the refutation: what did it do?
    punished = None
    if reply is not None:
        punished = after.copy(stack=False)
        punished.push(reply)
        if punished.is_checkmate():
            return "back-rank" if is_back_rank_mate(punished, mover) else "allowed-mate"
    if mate_after:
        return "allowed-mate"
    if reply is not None and after.is_capture(reply):
        if _victim(after, reply) >= 3 and capture_gain(after, reply) >= 2:
            return "hung-piece"
    if punished is not None and is_fork(punished, reply.to_square, not mover):
        return "allowed-fork"

    # Otherwise, what did the engine's move have that yours missed?
    if best is not None:
        best_board = before.copy(stack=False)
        best_board.push(best)
        if mate_before or best_board.is_checkmate():
            return "missed-mate"
        played_gain = capture_gain(before, played) if before.is_capture(played) else 0
        if before.is_capture(best) and capture_gain(before, best) > max(0, played_gain):
            return "missed-capture"
        if is_fork(best_board, best.to_square, mover):
            return "missed-fork"
        if before.gives_check(best):
            return "missed-check"
    return "positional"
