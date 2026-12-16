// Clock times that chess.com and lichess write into PGN comments: [%clk 0:09:58.7]
export function parseTc(tc) {
  try {
    if (!tc || tc.includes('/') || tc === '-' || tc === '?') return [null, null];
    const [base, inc = ''] = tc.split('+');
    const b = parseInt(base, 10), i = parseInt(inc || '0', 10);
    return Number.isNaN(b) || Number.isNaN(i) || !/^\d+$/.test(base) ? [null, null] : [b, i];
  } catch { return [null, null]; }
}

export function parseClk(comment) {
  const m = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/.exec(comment || '');
  return m ? +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]) : null;
}

// moves: [{ color: 'w'|'b', clk: seconds|null }]. Returns one [secondsLeft, secondsSpent] per move (null when unknown).
export function clockData(moves, base, inc) {
  inc = inc || 0;
  const prev = { w: base, b: base };
  return moves.map(({ color, clk }) => {
    if (clk == null) return [null, null];
    const before = prev[color];
    const spent = before != null ? Math.max(0, before + inc - clk) : null;
    prev[color] = clk;
    return [Math.round(clk * 10) / 10, spent != null ? Math.round(spent * 10) / 10 : null];
  });
}
