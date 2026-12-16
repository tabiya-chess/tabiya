# Tabiya

**A personal chess game-review app that runs entirely in your browser.**
Download your chess.com games (or import PGN files), have Stockfish (WebAssembly, built in) check every move,
and see the patterns across all your games: where you lose points, which openings hurt, and what to practise.
No Python, no Stockfish install, no server. Your games are saved in your browser and can be backed up to a file or a folder.

[![CI](https://github.com/tabiya-chess/tabiya/actions/workflows/ci.yml/badge.svg)](https://github.com/tabiya-chess/tabiya/actions/workflows/ci.yml)
![License: GPL v3](https://img.shields.io/badge/license-GPL--3.0-blue)
![React](https://img.shields.io/badge/React-19-61dafb)
![WebAssembly](https://img.shields.io/badge/Stockfish-WASM-654ff0)

![Overview screen](docs/screenshots/overview.png)

**Try it now: <https://tabiya-chess.github.io/tabiya/>** (no install, runs in your browser)

> The screenshots use made-up sample games that ship with the app, so you can look around before analysing your own.

---

## Contents

- [Why Tabiya](#why-tabiya)
- [Features](#features)
- [How it works](#how-it-works)
- [What you need](#what-you-need)
- [Setup](#setup)
- [Using the app](#using-the-app)
- [How moves are graded](#how-moves-are-graded)
- [Your data, backups and privacy](#your-data-backups-and-privacy)
- [Project structure](#project-structure)
- [Troubleshooting](#troubleshooting)
- [Limitations and ideas](#limitations-and-ideas)
- [License and credits](#license-and-credits)

---

## Why Tabiya

Chess.com's free game review looks at one game at a time and limits how many you can analyse.
Tabiya analyses **all** your games, at a depth you choose, and then looks across them to answer
questions a single review can't:

- Which phase of the game costs me the most: opening, middlegame or endgame?
- Which of my openings go badly, and on which move do I usually go wrong?
- Am I blundering less than I was a month ago?
- Do I play White and Black equally well?

**The name.** In chess, a *tabiya* (from the Arabic *ta'biya*, "battle formation") is the standard
position reached after a well-known opening, the point where memorised theory ends and the real game begins.
That is exactly where Tabiya focuses: it shows when you leave known theory and where you first go wrong afterwards.

## Features

| | |
|---|---|
| **Overview** | Plain-language findings about what to work on, an accuracy trend, where you lose points by game phase, a move-quality breakdown, and results by colour and time control. |
| **Patterns** | Three sections. *Why you blunder*: every mistake and blunder gets one type (hung piece, walked into a fork, back-rank weakness, allowed checkmate, missed mate, missed free capture, missed fork, missed forcing check, or positional slip), with a link to train that pattern. *Your clock*: mistakes by time left, snap moves, time per phase and games that went down to the wire. *Winning and saving positions*: how often you win games where you were clearly better (+2 or more) and save games where you were clearly worse. |
| **Games** | Every game in one sortable table. Search by opponent or opening; filter by result, colour and time control. |
| **Review** | Board with evaluation bar, a game-flow graph, a "Key moments" list, and a badge on every move (brilliant, great, best, good, book, inaccuracy, mistake, blunder). **Try your own moves:** drag a piece at any point to leave the game and explore a line. A live engine panel shows the top 1 to 5 lines for any position, grades the move you tried, and lets you click a move in an engine line to play it. "Try another move" on a mistake takes you back to the position to retry it. Nothing you try is saved. Keyboard: `←` `→` step, `Home` `End` jump, `Esc` back to the game, `F` flips the board, `N` `P` jump between your mistakes. |
| **Openings** | Real opening names from the lichess opening data, matched by position so transpositions are found. Results, accuracy, the move where you leave theory and the move of your first real mistake, per opening and colour. Open a row for its variations and games. |
| **Training** | Puzzles built from your own mistakes: the position just before you went wrong. Drag the move you think was better; any move within 0.3 pawns of the engine's best is accepted. Spaced repetition: puzzles you get right come back after 1, 3, 7 and 21 days, ones you miss come back in 10 minutes. Filter by Today, Due, New or All, by pattern and by phase. Daily count and streak included. Progress stays in your browser and is included in backups. |
| **Sounds** | Move, capture, check, castle, promotion and game-end sounds in Review, and right or wrong sounds in Training. They are generated in the browser, so there are no sound files. Mute and volume are at the bottom of the left menu. |
| **Engine and sync** | Choose where games come from and how deeply they are analysed (details below). |
| **Backup and storage** | How safe your saved games are, a one-file backup, automatic backup to a folder on your disk, restore, and import from the old Python version. |

**Choosing what to analyse**

- **From chess.com:** pick a month range and any mix of Rapid, Blitz, Bullet and Daily. Optionally limit a run to the newest N games. Choose to download and analyse, download only, or analyse games you already downloaded (no internet needed).
- **From a PGN file:** upload a file or paste text. Chess.com, lichess and most exports work, with many games per file. Your username is matched to White or Black; if it is missing from a game you can choose a side. Unusable games (Chess960, illegal moves) are skipped and listed with the reason, and re-importing never creates duplicates.
- **Engine settings:** depth, number of engines running in parallel, and hash size per engine.

<table>
<tr>
<td width="50%"><img src="docs/screenshots/review.png" alt="Game review with arrows"><br><sub><b>Review:</b> evaluation bar, arrows, key moments, game-flow graph.</sub></td>
<td width="50%"><img src="docs/screenshots/training.png" alt="Training puzzle"><br><sub><b>Training:</b> puzzles from your own mistakes.</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/games.png" alt="Games table"><br><sub><b>Games:</b> search, filter and sort everything.</sub></td>
<td><img src="docs/screenshots/openings.png" alt="Openings table"><br><sub><b>Openings:</b> where each opening goes wrong.</sub></td>
</tr>
</table>

![Engine and sync screen](docs/screenshots/engine.png)

## How it works

```
 chess.com public API ─┐
                       ├─►  your browser tab
 PGN files / pasted ───┘      ├─ Stockfish 19 lite (WebAssembly, in Web Workers, one per core you allow)
                              ├─ the grading, tagging and opening code (JavaScript, src/lib)
                              ├─ IndexedDB: every game saved as soon as it is analysed
                              └─ optional: a mirror folder on your disk + backup files
```

1. Games come in from chess.com's public API (requested straight from your browser) or from PGN text.
2. A pool of Stockfish workers analyses every position of every game. Each worker takes a whole game, so several games run at once.
3. Each of your moves is graded by how much evaluation it cost compared with the engine's best move.
4. Each finished game is written to IndexedDB immediately, so later runs only analyse new games and a closed tab loses at most the game in progress.
5. The React app reads the saved games and draws the screens. Statistics are computed from the games on each render, so changing a rule never needs a migration.

If nothing is saved yet, the app shows 40 made-up sample games so you can explore.

## What you need

- **Node.js** 20.19 or newer, or 22.12 or newer, to run or build the app: <https://nodejs.org>
- A modern browser (Chrome, Edge, Firefox, Safari). Chrome, Edge and Brave also get automatic backup to a folder.
- A chess.com username (or some PGN files)

Nothing else. There is no Python and no separate Stockfish to install. Once the app is built, any static web host (or just `npm run preview`) can serve it.

## Setup

```bash
git clone https://github.com/tabiya-chess/tabiya.git
cd tabiya
npm install
npm run dev          # open http://127.0.0.1:5173
```

Or run `start.bat` (Windows) / `./start.sh` (macOS, Linux), which do the same and open the page.

`npm run dev` and `npm run build` first copy the Stockfish engine files from the `stockfish` package into `public/engine/`.
To host it: `npm run build`, then upload the `dist/` folder anywhere that serves static files (the engine is single-threaded, so no special headers are needed).

## Using the app

1. Open **Engine and sync**.
2. Enter your chess.com username. For a quick first run, choose one month and one game type.
3. Press **Download and analyse**. Keep the tab open and visible; progress and time left are shown. **Stop** keeps everything finished so far.
4. Press **See my results**, start at **Overview**, follow the top finding, open a game in **Review**, then practise in **Training**.
5. Open **Backup and storage** once and set up a backup (see below).

**How long it takes.** The browser engine is slower and weaker than a full desktop Stockfish. On one core, measured on a laptop-class CPU, it takes roughly 0.4 s per move at depth 14, 1.1 s at depth 16 and 2.2 s at depth 18. A 40-game batch (about 3,200 moves) at depth 16 is about an hour on one core, or 15 to 20 minutes with four engines in parallel. The default is depth 16 with up to 4 engines. Use depth 14 for quick passes and run deeper only on the games that matter. Browsers may slow down hidden tabs, so keep the tab in front for long runs.

To analyse a PGN file, switch to the **From a PGN file** tab, upload or paste, and choose **Import and analyse**.

## How moves are graded

Each of your moves is compared with the engine's best move, measured in pawns of evaluation lost:

| Grade | Evaluation lost |
|---|---|
| Brilliant | the engine's best move, and a real sacrifice (at least two pawns of material given up) in a position that was not already won |
| Great | the engine's best move when the next-best move is clearly worse (about 15 points of win probability), so it was nearly the only good move |
| Best | the engine's top move, or under 0.1 |
| Good | 0.1 to 0.4 |
| Inaccuracy | 0.4 to 1 |
| Mistake | 1 to 2 |
| Blunder | more than 2 |

- Brilliant and Great are heuristics built on the engine's numbers, in the spirit of chess.com's labels. They are not the same algorithm, so expect differences. Great needs an extra engine search per best move, which adds roughly a third to analysis time. Games analysed before these labels existed do not have them until you re-analyse.
- Opening moves that lose almost nothing (under 0.3) are marked **Book** and are not graded. Where theory ends is estimated from chess.com's opening labels (about 8 half-moves when unknown), so this cut-off is approximate.
- **Accuracy** is the average of per-move scores that come from the win-probability formula lichess publishes. It will not match chess.com's accuracy number, which uses its own formula.
- **Phases** are fixed by move number: opening up to move 10, middlegame up to move 30, endgame after that.
- The better-move arrow appears for moves that lost 0.4 or more. Training puzzles are made from your mistakes and blunders (1.0 or more).

## Your data, backups and privacy

Where things live:

| What | Where |
|---|---|
| Analysed games, downloaded games | IndexedDB in this browser (`tabiya` database) |
| Settings, sound, training progress | localStorage, also mirrored into IndexedDB and included in backups |
| Optional mirror and backups | Files you choose: a folder on your disk, or downloaded backup files |

How Tabiya tries to keep your games for a long time:

- **Saved per game, immediately.** Every game is written in its own transaction the moment it is analysed.
- **Asks the browser to keep it.** Tabiya requests persistent storage, so the browser should not delete the data when disk space runs low. The Backup and storage page shows whether it agreed. Installing Tabiya as an app (or bookmarking it) makes agreement more likely.
- **Never replaced by something worse.** A shallower analysis cannot overwrite a deeper one. Nothing is deleted except by the **Delete everything** button, which needs you to type DELETE.
- **Notices a wipe.** If the browser clears site data, Tabiya tells you when you next open it, instead of silently showing the sample games.
- **Backup file.** One `.json.gz` file (or plain `.json`) with every game plus your training progress. Works in every browser.
- **Folder mirror (Chrome, Edge, Brave).** Pick a folder, for example inside Dropbox or OneDrive, and Tabiya writes each game there as its own readable JSON file, as it is analysed: `analysed/<account>/<id>.json` and `raw/<account>/<id>.json`. This is the same layout the Python version used, so you can also copy that old `server/data` folder in. The browser may ask for permission again in a new session; Tabiya shows "Paused" until you allow it.
- **Restore.** Load a backup file, loose game files, or the mirror folder. Existing games are kept when they are deeper or newer.
- **Warnings.** The page counts games that are not in any backup yet. Browsers cannot back up silently outside a folder you chose, so the file backup is manual.

Privacy: there is no server. The only network request is to chess.com's public API when you download games. Nothing else leaves your computer. The engine, your games and your statistics stay in your browser.

Honest limits: browser storage is only as durable as the browser profile. Clearing site data, uninstalling the browser, using a private window, or switching browser or computer loses it unless you made a backup. Use the folder mirror or a regular backup file for anything you care about.

## Project structure

```
tabiya/
├─ src/
│  ├─ main.jsx, App.jsx, styles.css
│  ├─ views/              Overview, Games, Review, Patterns, Openings, Training, Engine (sync and run), Data (backup and storage)
│  ├─ components/         Board, EvalBar, EvalGraph, EnginePanel, MoveIcon, SoundToggle, Charts, UI pieces, Icons
│  ├─ lib/
│  │  ├─ stats.js         all statistics and insights; holds the loaded games
│  │  ├─ analyse.js       per-game analysis (grading, accuracy, Brilliant/Great, tags, alternatives)
│  │  ├─ chessmath.js     win probability, accuracy, class thresholds, score conversion
│  │  ├─ engine/uci.js    UCI client for a Stockfish Web Worker; GuardedEngine (time cap, watchdog, restart, retry once)
│  │  ├─ runner.js        job runner: chess.com sync, PGN import, pool of engines, saving, progress, cancel
│  │  ├─ db.js            IndexedDB storage with a memory fallback, persistence request, wipe detection
│  │  ├─ backup.js        backup file, restore, folder mirror, import of old data
│  │  ├─ prefs.js         mirrors localStorage settings and training progress into the database
│  │  ├─ data.js          loads saved games into the screens
│  │  ├─ live.js          live engine for Review (its own Stockfish worker)
│  │  ├─ pgn.js, record.js, clocks.js, opening.js, openingData.js, tagging.js, quality.js, board.js, upgrade.js
│  │  └─ srs.js, sound.js, hooks.js
│  └─ data/               demo-games.json and openings/*.tsv (lichess, CC0)
├─ public/engine/         Stockfish 19 lite single-threaded .js and .wasm (copied from node_modules by npm run dev/build)
├─ tests/                 node:test suites (npm test), including a real-engine run and a runner integration test
├─ scripts/               copy-engine.mjs, generate-demo.mjs, enrich_demo.py
├─ legacy/server/         the previous Python backend. Not used by the app any more; kept as the reference the JavaScript port is checked against
├─ docs/screenshots/
├─ start.bat, start.sh    one-step launchers
└─ LICENSE, README.md
```

An analysed game is one JSON object (`id`, `date`, `tc`, `tcBase`, `tcInc`, `color`, `opp`, `outcome`, `opening`, `acc`, `counts`, `v`,
`depth`, `engine`, and a `plies` array with `san`, `from`, `to`, `fen`, `ev`, `loss`, `cls`, `best`, plus `tag`, `alts`, `clk` and `t` where they apply).
The format is unchanged from the Python version (schema 2), so files move freely between the two.
Older schema-1 games are upgraded on import. `src/data/demo-games.json` shows the exact shape.

## Tests

```bash
npm test
```

Runs 21 tests: grading maths against the numbers in the guide; a parity test that checks openings, clock data and every blunder tag of the 40 sample games against the Python original (expected values stored in `tests/fixtures/parity.json`; regenerate with `PYTHONPATH=legacy/server python3 tests/fixtures/parity_dump.py > tests/fixtures/parity.json`); PGN and record parsing; a real Stockfish WASM analysis of a short game; a hung-engine test; IndexedDB storage, backup round trip and restore; and a full run of the job runner (chess.com sync with a stubbed API, two engines, saving, skipping, cancel).

## Troubleshooting

| Problem | What to try |
|---|---|
| Engine panel says Stockfish could not be loaded | Check that `public/engine/` holds `stockfish-19-lite-single.js` and `.wasm` (run `npm run dev` or `node scripts/copy-engine.mjs`), and that your host serves `.wasm` as `application/wasm`. |
| "Could not reach chess.com" | Check your connection. Some browser extensions or networks block API calls from web pages. Use the PGN import tab as a workaround. |
| "chess.com has no player called …" | Check the username spelling. |
| chess.com rate limiting | The app retries automatically. For very large histories, download a few months at a time. |
| Analysis feels slow | Lower the depth (14 is still useful), raise the engines in parallel up to your core count, limit to the newest N games, and keep the tab visible. |
| A run seems frozen | Each search has a 30-second cap; a watchdog restarts a stuck engine and retries the position once. A game that still cannot finish is skipped and listed when the run ends. **Stop** works at any time. |
| "Another Tabiya tab is already running" | Only one tab runs an analysis at a time. Use that tab or close it. |
| "Your saved games are gone" | The browser cleared site data. Restore from your backup file or backup folder on the Backup and storage page. |
| "Your games are NOT being saved" | Private windows and some locked-down browsers refuse storage. Use a normal window. |
| PGN games skipped | The reasons are listed under the run card. Usually your name is missing (choose White or Black) or the file has an illegal move. |

## Limitations and ideas

Known limits:

- The browser engine is the lite network of Stockfish 19, single-threaded, running as WebAssembly. It is clearly weaker and slower than a full native Stockfish, so evaluations differ a little from the desktop version and from other tools. Do not mix games analysed in the two modes when comparing small differences.
- Blunder types are heuristics. They look at captures, checks, forks and mates around the move, so a few will be mislabelled.
- Conversion stats count a position as winning or losing when the engine shows +2 or −2 for two moves in a row after move 5.
- Each search is capped at 30 seconds, so a very hard position may be judged at a lower depth than the rest of the game.
- Evaluations are at a fixed depth, so they can vary slightly between runs. The engine keeps its hash between moves of one game.
- Draws by repetition or the 50-move rule are not detected as game end during analysis (only checkmate, stalemate and insufficient material), unlike python-chess's 75-move and fivefold rules in the old version. The engine itself still evaluates those positions.
- Game ids for imported PGNs are computed differently from the Python version, so re-importing the same PGN that the Python version had saved can create a duplicate.
- Browser storage can be cleared. See the backup section.
- Chess variants (Chess960 and others) are skipped.
- One person on one computer. There are no accounts and no sharing.
- The chess.com download and the in-browser UI were not exercised in a real browser during development of this port (the sandbox had none). The logic is covered by tests with stubs; please report anything odd.

Ideas if you want to contribute:

- Service worker so the app and engine work fully offline after the first visit
- A multi-threaded engine build when cross-origin isolation is available
- Better blunder-type detection (pins, skewers, discovered attacks)
- Lichess game import
- Optional spoken coaching
- Keep several variations at once in Review

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).

## License and credits

Tabiya is released under the **GNU General Public License v3.0**. See [LICENSE](LICENSE).
This fits the libraries it builds on: Stockfish, stockfish.js and python-chess are all GPL-3.0.
Stockfish.js (the WebAssembly build of Stockfish by Nathan Rugg, GPL-3.0) is installed from npm and its engine files are copied to `public/engine/` when you run or build.

Built with:

- [Stockfish](https://stockfishchess.org): the chess engine (GPL-3.0), via [stockfish.js](https://github.com/nmrugg/stockfish.js) (WebAssembly)
- [lichess chess-openings](https://github.com/lichess-org/chess-openings): opening names and moves, released under CC0
- [python-chess](https://github.com/niklasf/python-chess): the Python version's engine communication and PGN parsing, and the reference the port is tested against (GPL-3.0)
- [React](https://react.dev) and [Vite](https://vitejs.dev): the interface
- [react-chessboard](https://github.com/Clariity/react-chessboard) (MIT) and [chess.js](https://github.com/jhlywa/chess.js) (BSD-2): board and move checking
- Bricolage Grotesque and Hanken Grotesk typefaces via [Fontsource](https://fontsource.org) (SIL Open Font License)
- Win-probability and accuracy formulas as published by [lichess](https://lichess.org/page/accuracy)

Tabiya is an independent project. It is not affiliated with or endorsed by chess.com, lichess or the Stockfish team.
Please follow [chess.com's terms and API guidelines](https://www.chess.com/news/view/published-data-api) when downloading games.
