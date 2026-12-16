import { Chessboard, defaultArrowOptions } from 'react-chessboard';
import MoveIcon from './MoveIcon.jsx';

const LIGHT = '#e4ebe5';
const DARK = '#6d9082';

export default function Board({ fen, flipped = false, arrows = [], highlights = {}, interactive = false, onDrop, id = 'board', badge = null, children }) {
  const squareStyles = {};
  for (const [sq, color] of Object.entries(highlights)) squareStyles[sq] = { boxShadow: `inset 0 0 0 4px ${color}`, background: `${color}33` };
  let badgeStyle = null;
  if (badge?.square) {
    const f = badge.square.charCodeAt(0) - 97, r = +badge.square[1] - 1;
    badgeStyle = { left: `${(flipped ? 7 - f : f) * 12.5}%`, top: `${(flipped ? r : 7 - r) * 12.5}%` };
  }
  return (
    <div className="board-wrap">
      <Chessboard
        options={{
          id,
          position: fen,
          boardOrientation: flipped ? 'black' : 'white',
          arrows,
          squareStyles,
          allowDragging: interactive,
          allowDrawingArrows: false,
          clearArrowsOnPositionChange: false,
          clearArrowsOnClick: false,
          showAnimations: true,
          animationDurationInMs: 160,
          lightSquareStyle: { backgroundColor: LIGHT },
          darkSquareStyle: { backgroundColor: DARK },
          boardStyle: { borderRadius: 8, overflow: 'hidden', boxShadow: '0 1px 0 rgba(20,35,30,.08), 0 14px 30px -18px rgba(20,35,30,.55)' },
          lightSquareNotationStyle: { color: DARK, fontWeight: 700, fontSize: 11 },
          darkSquareNotationStyle: { color: LIGHT, fontWeight: 700, fontSize: 11 },
          arrowOptions: { ...defaultArrowOptions, opacity: 0.85 },
          onPieceDrop: onDrop,
        }}
      />
      {badge && <span className="board-badge" style={badgeStyle}><MoveIcon cls={badge.cls} size="100%" /></span>}
      {children}
    </div>
  );
}
