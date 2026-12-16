import { useState } from 'react';
import { CLASSES, fmtDate, pct } from '../lib/stats.js';
import { useWidth } from '../lib/hooks.js';

const SERIES = '#1c5a47';   // one hue for the one thing being measured
const MUTED = '#9aa8a1';

export function AccuracyTrend({ series, onOpen }) {
  const [ref, w] = useWidth();
  const [hi, setHi] = useState(null);
  const h = 240, m = { t: 14, r: 14, b: 28, l: 38 };
  const iw = Math.max(10, w - m.l - m.r), ih = h - m.t - m.b;
  const all = series.flatMap((s) => [s.acc, s.avg]);
  const lo = Math.max(0, Math.floor((Math.min(...all) - 3) / 10) * 10), top = 100;
  const x = (i) => m.l + (series.length > 1 ? (i / (series.length - 1)) * iw : iw / 2);
  const y = (v) => m.t + (1 - (v - lo) / (top - lo)) * ih;
  const ticks = []; for (let t = lo; t <= top; t += 10) ticks.push(t);
  const avgPath = series.map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(s.avg).toFixed(1)}`).join('');
  const labelEvery = Math.ceil(series.length / Math.max(2, Math.floor(iw / 90)));
  const hs = hi != null ? series[hi] : null;

  const nearest = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const f = (e.clientX - r.left - m.l) / iw;
    return Math.max(0, Math.min(series.length - 1, Math.round(f * (series.length - 1))));
  };

  return (
    <div className="chart" ref={ref}>
      <div className="legend">
        <span><i className="lg-dot" style={{ background: MUTED }} />Each game</span>
        <span><i className="lg-line" style={{ background: SERIES }} />5-game average</span>
      </div>
      <svg width={w} height={h} role="img" aria-label="Accuracy per game with a 5-game rolling average"
        onPointerMove={(e) => setHi(nearest(e))} onPointerLeave={() => setHi(null)} onClick={() => hs && onOpen?.(hs.id)}
        style={{ cursor: hs ? 'pointer' : 'default' }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={m.l} x2={w - m.r} y1={y(t)} y2={y(t)} stroke="#d9dedb" strokeOpacity={t === lo ? 1 : 0.6} />
            <text x={m.l - 8} y={y(t) + 4} textAnchor="end" className="axis">{t}%</text>
          </g>
        ))}
        {series.map((s, i) => i % labelEvery === 0 && <text key={s.id} x={x(i)} y={h - 8} textAnchor="middle" className="axis">{fmtDate(s.date)}</text>)}
        {series.map((s, i) => <circle key={s.id} cx={x(i)} cy={y(s.acc)} r="3.5" fill={MUTED} stroke="#fbfcfb" strokeWidth="2" />)}
        <path d={avgPath} fill="none" stroke={SERIES} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {hs && (
          <g>
            <line x1={x(hi)} x2={x(hi)} y1={m.t} y2={h - m.b} stroke={SERIES} strokeOpacity=".35" />
            <circle cx={x(hi)} cy={y(hs.acc)} r="5.5" fill={MUTED} stroke="#fbfcfb" strokeWidth="2" />
            <circle cx={x(hi)} cy={y(hs.avg)} r="5.5" fill={SERIES} stroke="#fbfcfb" strokeWidth="2" />
          </g>
        )}
      </svg>
      {hs && (
        <div className="tip" style={{ left: Math.min(Math.max(x(hi), 90), w - 90), top: 34 }}>
          <b>{fmtDate(hs.date)} vs {hs.opp}</b>
          <span>Game accuracy {hs.acc.toFixed(1)}%</span>
          <span>5-game average {hs.avg.toFixed(1)}%</span>
          <em>Click to review</em>
        </div>
      )}
    </div>
  );
}

// One-measure horizontal bars with direct labels: where the centipawns go.
export function PhaseBars({ rows }) {
  const max = Math.max(...rows.map((r) => r.share));
  return (
    <ul className="hbars">
      {rows.map((r) => (
        <li key={r.name}>
          <div className="hbars-head"><span>{r.name}</span><b>{pct(r.share)}</b></div>
          <div className="hbars-track"><span style={{ width: `${(r.share / max) * 100}%` }} /></div>
          <small>{r.acpl.toFixed(0)} lost per move · {r.errors} mistakes and blunders</small>
        </li>
      ))}
    </ul>
  );
}

export function QualityMix({ mix }) {
  const shown = mix.filter((m) => m.count > 0);
  return (
    <div>
      <div className="qbar" role="img" aria-label={shown.map((m) => `${CLASSES[m.key].label} ${pct(m.share)}`).join(', ')}>
        {shown.map((m) => <span key={m.key} style={{ flexGrow: m.count, background: CLASSES[m.key].color }} title={`${CLASSES[m.key].label}: ${m.count}`} />)}
      </div>
      <ul className="qlegend">
        {shown.map((m) => (
          <li key={m.key}>
            <i style={{ background: CLASSES[m.key].color }} /><span>{CLASSES[m.key].label}</span><b>{pct(m.share, m.share < 0.1 ? 1 : 0)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
