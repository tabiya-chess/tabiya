import json, io, chess, chess.pgn, opening_book, clocks, tagging
d = json.load(open('src/data/demo-games.json'))['games']
out = []
for g in d:
    game = chess.pgn.read_game(io.StringIO(g['pgn']))
    nodes = list(game.mainline()); moves = [n.move for n in nodes]
    op = opening_book.classify(moves)
    base, inc = clocks.parse_tc(game.headers.get('TimeControl', ''))
    cd = [list(x) for x in clocks.clock_data(nodes, base, inc)]
    board = game.board(); tags = {}
    for i, p in enumerate(g['plies']):
        if p['cls'] in ('mistake', 'blunder'):
            best = chess.Move.from_uci(p['best']['from'] + p['best']['to']) if p.get('best') else None
            reply = moves[i+1] if i + 1 < len(moves) else None
            tags[i] = tagging.tag_mistake(board.copy(stack=False), moves[i], best, reply)
        board.push(moves[i])
    out.append({'opening': op, 'clocks': cd, 'tags': tags})
print(json.dumps(out))
