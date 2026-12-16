#!/usr/bin/env bash
# One-command start: installs packages if needed, then opens Tabiya. No Python or Stockfish install required.
set -e
cd "$(dirname "$0")"
[ -d node_modules ] || npm install
(sleep 2; (command -v open >/dev/null && open http://127.0.0.1:5173) || (command -v xdg-open >/dev/null && xdg-open http://127.0.0.1:5173) || true) &
npm run dev
