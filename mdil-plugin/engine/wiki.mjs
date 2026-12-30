// MDIL wiki: a linked knowledge base, built only from the web (itself built only from code) plus the approvals file.
// Plain Markdown entries that link to each other, with the JSONL graph underneath. Entries describe; they do not instruct.
// No scores, picks or ratings: plain facts and plain counts, lists in a fixed order (A–Z or file order).
import { existsSync, mkdirSync, readdirSync, rmdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { writeAtomic } from './lock.mjs';
import { slug } from './wiki/util.mjs';

export { slug } from './wiki/util.mjs';
export { confirmedRecipes } from './wiki/recipes.mjs';
export { patternEntries } from './wiki/patterns.mjs';
export { buildWiki, LAYER_RULE, VERSION_RULE, ISOLATION_TEXT } from './wiki/build.mjs';

// long entries: write repeated link targets once as reference links ([label][n])
export function refLinks(text) {
  if (text.length < 6000) return text;
  const targets = new Map();
  for (const m of text.matchAll(/\]\(([^)\s]+\.md)\)/g)) targets.set(m[1], (targets.get(m[1]) ?? 0) + 1);
  const defs = []; const id = new Map();
  for (const [t, n] of [...targets].sort((a, b) => a[0].localeCompare(b[0]))) {
    const saving = (n - 1) * (t.length + 2) - (t.length + 8);
    if (n >= 3 && saving > 0) { id.set(t, id.size + 1); defs.push(`[${id.get(t)}]: ${t}`); }
  }
  if (!defs.length) return text;
  const out = text.replace(/(\[(?:[^\]\\]|\\.)+\])\(([^)\s]+\.md)\)/g, (m, label, t) => (id.has(t) ? `${label}[${id.get(t)}]` : m));
  return `${out.replace(/\n+$/, '')}\n\n${defs.join('\n')}\n`;
}

/** Reference links ([label][n] with [n]: path lines at the end) written out as plain links again. */
export function expandRefs(text) {
  const defs = new Map(); for (const m of text.matchAll(/^\[(\d+)\]: (\S+)$/gm)) defs.set(m[1], m[2]);
  if (!defs.size) return text;
  return text.replace(/(\[(?:[^\]\\]|\\.)+\])\[(\d+)\]/g, (m, label, n) => (defs.has(n) ? `${label}(${defs.get(n)})` : m)).replace(/\n*(^\[\d+\]: \S+$\n?)+$/m, '\n');
}
/**
 * The short form of a component entry: its tag line, properties with defaults and allowed values, usage rules, tokens read, and the snippet.
 * The long lists (where it is used, versions, structure, patterns, recipes) stay in the full entry; one line says how big they are.
 */
export function summaryOf(text) {
  const full = expandRefs(text); const parts = full.split(/^(?=## )/m);
  const keep = (h) => /^## (Properties|Tokens|Usage notes|Code)\b/.test(h);
  const head = parts[0].replace(/^Layers: .*\n\n?/m, '');
  const used = parts.find((x) => x.startsWith('## Where it is used'))?.split('\n')[2] ?? '';
  const left = parts.slice(1).filter((x) => !keep(x)).map((x) => x.split('\n')[0].replace(/^## /, '').replace(/ \(.*$/, '')).filter((x, i, a) => a.indexOf(x) === i);
  return [head.trimEnd(), '', ...parts.slice(1).filter((x) => keep(x)).map((x) => x.trimEnd() + '\n'),
    `---\nSummary form.${used ? ` Use: ${used.replace(/ Grouped by.*$/, '')}` : ''}${left.length ? ` Left out, in the full entry: ${left.join('; ')}.` : ''} Ask for the full entry (summary=false, or --full on the command line) to load them.\n`].join('\n').replace(/\n{3,}/g, '\n\n');
}

export const SECTIONS = ['overview', 'index.md', 'entries.json', 'layers', 'design-systems', 'implementations', 'libraries', 'clients', 'products', 'projects', 'patterns', 'recipes']; // the last six are the old flat layout, removed on the next write
// case is ignored: on a Mac, x.md and X.md are one file
function prune(path, keep) {
  if (!existsSync(path)) return;
  if (!statSync(path).isDirectory()) { if (!keep.has(path.toLowerCase())) rmSync(path, { force: true }); return; }
  for (const n of readdirSync(path)) prune(join(path, n), keep);
  if (!readdirSync(path).length) rmdirSync(path);
}
/** Write the entries into the shared folder. Only the generated sections are replaced; registry, approvals and graph stay. */
export function writeWiki(home, entries) {
  const written = new Set();
  for (const e of entries) {
    const file = join(home, e.path); const md = refLinks(e.text);
    mkdirSync(dirname(file), { recursive: true }); writeAtomic(file, md.endsWith('\n') ? md : `${md}\n`);
    written.add(file.toLowerCase());
  }
  mkdirSync(join(home, 'system'), { recursive: true });
  writeAtomic(join(home, 'system', 'entries.json'), entriesJson(entries));
  for (const x of SECTIONS) prune(join(home, x), written);
}
export const entriesJson = (entries) => JSON.stringify(entries.map((e) => ({ id: e.id, kind: e.kind, title: e.title, path: e.path, layer: e.layer, links: e.links, ...(e.lib ? { lib: e.lib, tag: e.tag, ver: e.ver, keys: e.keys } : {}) })), null, 0).replace(/\},\{/g, '},\n{') + '\n';

/** Find an entry by id, title or path; exact match first, then ids or titles containing the words (A–Z, no ranking). */
export function findEntry(entries, name) {
  const q = name.trim().toLowerCase();
  const hit = entries.find((e) => e.id.toLowerCase() === q) ?? entries.find((e) => e.title.toLowerCase() === q) ?? entries.find((e) => e.path.toLowerCase() === q)
    ?? ['component', 'library', 'versions', 'product', 'client', 'project', 'screen', 'tokens'].map((k) => entries.find((e) => e.id.toLowerCase() === `${k}:${q}`)).find(Boolean)
    ?? entries.find((e) => e.id.toLowerCase() === `recipe:${slug(q)}`);
  if (hit) return { hit, others: [] };
  const words = q.split(/\s+/).filter(Boolean);
  return { others: entries.filter((e) => words.every((w) => `${e.id} ${e.title}`.toLowerCase().includes(w))).sort((a, b) => a.id.localeCompare(b.id)) };
}
