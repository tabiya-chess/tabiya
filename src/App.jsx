import { useSyncExternalStore } from 'react';
import { IconEngine, IconGames, IconOpenings, IconOverview, IconPatterns, IconTraining, Logo } from './components/Icons.jsx';
import SoundToggle from './components/SoundToggle.jsx';
import Overview from './views/Overview.jsx';
import Games from './views/Games.jsx';
import Review from './views/Review.jsx';
import Patterns from './views/Patterns.jsx';
import Openings from './views/Openings.jsx';
import Training from './views/Training.jsx';
import Engine from './views/Engine.jsx';
import Data from './views/Data.jsx';
import { state as dbState } from './lib/db.js';
import { go, useHashRoute } from './lib/hooks.js';
import { dataVersion, games, meta, subscribeData } from './lib/stats.js';

const NAV = [
  { id: 'overview', label: 'Overview', Icon: IconOverview },
  { id: 'games', label: 'Games', Icon: IconGames },
  { id: 'patterns', label: 'Patterns', Icon: IconPatterns },
  { id: 'openings', label: 'Openings', Icon: IconOpenings },
  { id: 'training', label: 'Training', Icon: IconTraining },
  { id: 'engine', label: 'Engine and sync', Icon: IconEngine },
  { id: 'data', label: 'Backup and storage', Icon: IconGames },
];

export default function App() {
  const { name, arg } = useHashRoute();
  const version = useSyncExternalStore(subscribeData, dataVersion);
  const active = name === 'review' ? 'games' : name;
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to content</a>
      <nav className="side" aria-label="Main">
        <button className="brand" onClick={() => go('overview')}><Logo /><span>Tabiya</span></button>
        <ul>
          {NAV.map(({ id, label, Icon }) => (
            <li key={id}><a href={`#/${id}`} className={active === id ? 'on' : ''} aria-current={active === id ? 'page' : undefined}><Icon />{label}</a></li>
          ))}
        </ul>
        <SoundToggle />
        <div className="side-foot">
          <b>{games.length} games</b>
          <span>{meta.source === 'real' ? `${meta.player}. ${meta.engine}, depth ${meta.depth}. Saved in this browser.` : 'Sample data. Run an analysis to see your own games.'}</span>
        </div>
      </nav>
      <main id="main" className="main">
        <div className="wrap" key={version}>
          {dbState.wasEmptied && name !== 'data' && <div className="notice"><b>Your saved games are gone.</b> This browser cleared its site data. <a href="#/data">Restore from a backup</a>.</div>}
          {dbState.mode === 'memory' && name !== 'data' && <div className="notice"><b>Games are not being saved</b> in this browser session. <a href="#/data">See why</a>.</div>}
          {name === 'overview' && <Overview />}
          {name === 'games' && <Games />}
          {name === 'review' && <Review id={arg} />}
          {name === 'patterns' && <Patterns />}
          {name === 'openings' && <Openings />}
          {name === 'training' && <Training arg={arg} />}
          {name === 'engine' && <Engine />}
          {name === 'data' && <Data />}
          {!['overview', 'games', 'review', 'patterns', 'openings', 'training', 'engine', 'data'].includes(name) && <Overview />}
        </div>
      </main>
    </div>
  );
}
