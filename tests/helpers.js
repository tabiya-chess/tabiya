import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { buildTable, setTable } from '../src/lib/opening.js';

const require = createRequire(import.meta.url);

export function loadOpenings() {
  const texts = 'abcde'.split('').map((l) => readFileSync(new URL(`../src/data/openings/${l}.tsv`, import.meta.url), 'utf8'));
  setTable(buildTable(texts));
}

// Real WASM Stockfish (lite, single-threaded), one Node process per engine, as a spawn() for UciEngine.
export const nodeSpawn = () => {
  let cb = () => {};
  const path = require('stockfish').findEngine('lite-single');
  const child = spawn(process.execPath, [path], { stdio: ['pipe', 'pipe', 'ignore'] });
  createInterface({ input: child.stdout }).on('line', (l) => cb(l.trim()));
  return { send: (c) => child.stdin.write(`${c}\n`), onLine: (f) => { cb = f; }, terminate: () => child.kill() };
};
