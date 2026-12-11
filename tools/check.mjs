// A check to run before serving the walk: every script parses, every name a module imports is exported by
// the module it names, every id the scripts ask the page for is in index.html, and the data pack is there.
//   npm run check
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
let bad = 0;
const fail = (msg) => { bad++; console.error(`  ✗ ${msg}`); };

const files = readdirSync(SRC).filter((f) => f.endsWith('.js')).map((f) => join(SRC, f));
const all = [...files, join(ROOT, 'server.mjs')];
const text = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]));

// 1. syntax
for (const f of all) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) fail(`${f}: does not parse\n${r.stderr.split('\n').slice(0, 6).join('\n')}`);
}

// 2. imports against exports
const exportsOf = new Map();
for (const [f, src] of text) {
  const names = new Set();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^export\s+const\s+([^=;]+?)\s*=/gm)) for (const n of m[1].split(',')) { const k = n.trim().split(/\s|=/)[0]; if (/^[A-Za-z_$][\w$]*$/.test(k)) names.add(k); }
  // export const a = 1, b = 2;  (several on one line)
  for (const m of src.matchAll(/^export\s+const\s+(.+);\s*(?:\/\/.*)?$/gm)) for (const part of m[1].split(/,\s*(?=[A-Za-z_$][\w$]*\s*=)/)) { const k = part.trim().split(/\s*=/)[0]; if (/^[A-Za-z_$][\w$]*$/.test(k)) names.add(k); }
  for (const m of src.matchAll(/^export\s*\{([^}]+)\}/gm)) for (const n of m[1].split(',')) names.add(n.trim().split(/\s+as\s+/).pop());
  exportsOf.set(f, names);
}
for (const [f, src] of text) {
  for (const m of src.matchAll(/^import\s+(?:\*\s+as\s+\w+|\{([^}]*)\})\s+from\s+'([^']+)'/gm)) {
    const target = resolve(dirname(f), m[2]);
    if (!existsSync(target)) { fail(`${f}: imports ${m[2]}, which is not there`); continue; }
    if (!m[1] || !exportsOf.has(target)) continue; // a namespace import, or the vendored library
    for (const n of m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean)) if (!exportsOf.get(target).has(n)) fail(`${f}: imports { ${n} } from ${m[2]}, which does not export it`);
  }
}

// 3. ids
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
for (const [f, src] of text) {
  for (const m of src.matchAll(/(?:\$|show)\('([a-z][a-z0-9-]*)'/g)) if (!ids.has(m[1])) fail(`${f}: asks the page for #${m[1]}, which index.html does not have`);
}

// 4. the pack
const pack = join(ROOT, 'data', 'kr_game_data.json');
if (!existsSync(pack)) fail('data/kr_game_data.json is missing: run "npm run data"');
else {
  const p = JSON.parse(readFileSync(pack, 'utf8'));
  for (const k of ['meta', 'design', 'towers', 'doors', 'race_gates', 'buildings', 'roads', 'paths', 'areas', 'walls', 'trees', 'points']) if (!p[k]) fail(`the pack has no "${k}"`);
  if (p.design && p.design.tour.stops.length !== 5) fail('the tour should have five stops');
  if (p.design && p.design.fun.achievements.length !== 14) fail('there should be fourteen achievements');
}

console.log(bad ? `\n${bad} problem${bad > 1 ? 's' : ''}` : `ok: ${all.length} scripts parse, imports and page ids match, the pack is in place`);
process.exit(bad ? 1 : 0);
