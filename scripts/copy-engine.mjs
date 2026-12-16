// Copies the single-threaded lite Stockfish (JS + WASM) from node_modules into public/engine so Vite serves it.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
const from = new URL('../node_modules/stockfish/bin/', import.meta.url), to = new URL('../public/engine/', import.meta.url);
mkdirSync(to, { recursive: true });
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
  if (!existsSync(new URL(f, from))) { console.error(`Missing ${f}. Run npm install first.`); process.exit(1); }
  cpSync(new URL(f, from), new URL(f, to));
}
console.log('Stockfish engine files are in public/engine/');
