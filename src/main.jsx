import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/hanken-grotesk';
import './styles.css';
import App from './App.jsx';
import { initStorage, state } from './lib/db.js';
import { refreshGames } from './lib/data.js';
import { mirrorStatus } from './lib/backup.js';
import { restorePrefs, watchPrefs } from './lib/prefs.js';

async function boot() {
  try {
    await initStorage();
    await restorePrefs();          // brings back training progress if localStorage alone was cleared
    await refreshGames();
    await mirrorStatus();
    watchPrefs();
  } catch (e) { state.error = state.error || e.message; /* the app still opens, with the sample games */ }
  createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);
}
boot();
