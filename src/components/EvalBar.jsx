import { fmtEval, winProb } from '../lib/stats.js';

export default function EvalBar({ ev, flipped = false }) {
  const white = winProb(ev);
  const label = fmtEval(ev);
  const whiteLeads = ev >= 0;
  return (
    <div className={`evalbar ${flipped ? 'is-flipped' : ''}`} role="img" aria-label={`Evaluation ${label}, ${whiteLeads ? 'White' : 'Black'} is better`}>
      <div className="evalbar-white" style={{ height: `${white}%` }} />
      <span className={`evalbar-num ${whiteLeads ? 'at-bottom' : 'at-top'}`}>{label}</span>
    </div>
  );
}
