import { useState } from 'react';
import { CLASSES, fmtEval, moveLabel, winProb } from '../lib/stats.js';
import { useWidth } from '../lib/hooks.js';

// The game as a tension line: ivory fills White's share of the position, ink fills Black's.
export default function EvalGraph({ game, cur, onSeek }) {
  const [ref, w] = useWidth();
  const [hover, setHover] = useState(null);
  const h = 150, pad = 2;
  const total = game.plies.length;
  const pts = [{ n: 0, ev: 0.2 }, ...game.plies];
  const x = (n) => pad + (n / total) * (w - pad * 2);
  const y = (ev) => h - (winProb(ev) / 100) * h;
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.n).toFixed(1)},${y(p.ev).toFixed(1)}`).join('');
  const area = `${line}L${x(total).toFixed(1)},${h}L${x(0)},${h}Z`;
  const marks = game.plies.filter((p) => p.c === game.color && (p.cls === 'mistake' || p.cls === 'blunder'));

  const seekFrom = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(total, Math.round(((e.clientX - r.left - pad) / (r.width - pad * 2)) * total)));
  };
  const hp = hover != null ? pts[hover] : null;

  return (
    <div className="evalgraph" ref={ref}>
      <svg width={w} height={h} role="img" aria-label="Evaluation over the game. Click to jump to a move."
        onPointerMove={(e) => { const n = seekFrom(e); setHover(n); if (e.buttons === 1) onSeek(n); }}
        onPointerLeave={() => setHover(null)}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture?.(e.pointerId); onSeek(seekFrom(e)); }}>
        <rect width={w} height={h} fill="#22342d" rx="8" />
        <clipPath id="eg-clip"><rect width={w} height={h} rx="8" /></clipPath>
        <g clipPath="url(#eg-clip)">
          <path d={area} fill="#eef0ec" />
          <line x1="0" x2={w} y1={h / 2} y2={h / 2} stroke="#22342d" strokeOpacity=".5" strokeDasharray="3 4" />
          <path d={line} fill="none" stroke="#e0a82e" strokeWidth="2" strokeLinejoin="round" />
        </g>
        {marks.map((p) => (
          <circle key={p.n} cx={x(p.n)} cy={y(p.ev)} r={p.n === cur ? 6 : 4.5} fill={CLASSES[p.cls].color} stroke="#fbfcfb" strokeWidth="2">
            <title>{`${moveLabel(p)} · ${CLASSES[p.cls].label}`}</title>
          </circle>
        ))}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1="0" y2={h} stroke="#fbfcfb" strokeOpacity=".35" />}
        <line x1={x(cur)} x2={x(cur)} y1="0" y2={h} stroke="#fbfcfb" strokeWidth="2" />
      </svg>
      <div className="evalgraph-readout" aria-live="off">
        {hp && hover > 0 ? `${moveLabel(hp)} · ${fmtEval(hp.ev)}` : hover === 0 ? 'Start position' : 'Hover to preview, click to jump'}
      </div>
    </div>
  );
}
