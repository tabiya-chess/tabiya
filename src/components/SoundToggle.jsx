import { useEffect, useState } from 'react';
import { getSound, playMove, setSound, subscribeSound } from '../lib/sound.js';
import { IconSound, IconMute } from './Icons.jsx';

export default function SoundToggle() {
  const [s, setS] = useState(getSound);
  useEffect(() => subscribeSound(setS), []);
  return (
    <div className="sound">
      <button className="sound-btn" aria-pressed={s.on} aria-label={s.on ? 'Mute move sounds' : 'Turn on move sounds'} onClick={() => { setSound({ on: !s.on }); if (!s.on) setTimeout(() => playMove('Nxe5'), 30); }}>
        {s.on ? <IconSound /> : <IconMute />}
      </button>
      <input type="range" min="0" max="1" step="0.05" value={s.volume} aria-label="Sound volume" disabled={!s.on}
        onChange={(e) => setSound({ volume: +e.target.value })} onPointerUp={() => playMove('e4')} />
    </div>
  );
}
