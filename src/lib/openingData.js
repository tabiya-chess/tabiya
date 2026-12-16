// Vite-only: bundles the opening files as text and builds the lookup table on first use.
import a from '../data/openings/a.tsv?raw';
import b from '../data/openings/b.tsv?raw';
import c from '../data/openings/c.tsv?raw';
import d from '../data/openings/d.tsv?raw';
import e from '../data/openings/e.tsv?raw';
import { buildTable, hasTable, setTable } from './opening.js';

export function ensureOpenings() { if (!hasTable()) setTable(buildTable([a, b, c, d, e])); }
