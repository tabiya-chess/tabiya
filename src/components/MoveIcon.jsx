import { CLASSES } from '../lib/stats.js';

const star = (() => {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? 6.6 : 2.9, a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push(`${(12 + r * Math.cos(a)).toFixed(2)},${(12.4 + r * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
})();

const TEXT = { brilliant: '!!', great: '!', inaccuracy: '?!', mistake: '?', blunder: '??' };

// Round badge for a move class, in the style of chess.com's review: a coloured disc with a white symbol.
export default function MoveIcon({ cls, size = 18, className = '' }) {
  const c = CLASSES[cls];
  if (!c) return null;
  const t = TEXT[cls];
  return (
    <svg className={`micon ${className}`} width={size} height={size} viewBox="0 0 24 24" role="img" aria-label={c.label}>
      <circle cx="12" cy="12" r="11.5" fill={c.color} />
      {t && <text x="12" y={t.length > 1 ? 16.6 : 17} textAnchor="middle" fontSize={t.length > 1 ? 12.5 : 15.5} fontWeight="800" fill="#fff" fontFamily="Arial, Helvetica, sans-serif">{t}</text>}
      {cls === 'best' && <polygon points={star} fill="#fff" />}
      {cls === 'good' && <path d="M7.2 12.6l3.2 3.2 6.4-6.8" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />}
      {cls === 'book' && <path d="M5.8 7.6c2.2-1 4.2-.9 6.2.6 2-1.5 4-1.6 6.2-.6v9c-2.2-1-4.2-.9-6.2.6-2-1.5-4-1.6-6.2-.6zM12 8.2v9" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}
