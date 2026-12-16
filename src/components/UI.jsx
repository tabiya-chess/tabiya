import { CLASSES } from '../lib/stats.js';
import MoveIcon from './MoveIcon.jsx';

export const ClassTag = ({ cls, children }) => {
  const c = CLASSES[cls];
  return <span className="ctag" style={{ '--c': c.color, '--s': c.soft }}><MoveIcon cls={cls} size={16} />{children ?? c.label}</span>;
};

export const ResultPill = ({ outcome }) => {
  const t = { W: 'Won', L: 'Lost', D: 'Draw' }[outcome];
  return <span className={`rpill r-${outcome}`}>{t}</span>;
};

export const ColorChip = ({ color }) => <span className={`cchip c-${color}`} role="img" aria-label={color === 'w' ? 'White' : 'Black'} title={color === 'w' ? 'You played White' : 'You played Black'} />;

// Stacked win / draw / loss bar with a 2px gap between segments.
export function WDLBar({ w, d, l }) {
  const n = w + d + l || 1;
  const seg = (v, cls, label) => v > 0 && <span className={`wdl-seg ${cls}`} style={{ flexGrow: v }} title={`${label}: ${v}`} />;
  return <div className="wdl" role="img" aria-label={`${w} won, ${d} drawn, ${l} lost out of ${n}`}>{seg(w, 'w', 'Won')}{seg(d, 'd', 'Drawn')}{seg(l, 'l', 'Lost')}</div>;
}

export const AccBar = ({ value }) => (
  <span className="accbar"><span className="accbar-track"><span style={{ width: `${value}%` }} /></span><b>{value.toFixed(0)}</b></span>
);

export const PageHead = ({ title, children, actions }) => (
  <header className="pagehead">
    <div><h1>{title}</h1>{children && <p>{children}</p>}</div>
    {actions && <div className="pagehead-actions">{actions}</div>}
  </header>
);

export const Empty = ({ title, children, action }) => (
  <div className="empty"><h3>{title}</h3><p>{children}</p>{action}</div>
);
