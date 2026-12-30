// Bundled copies: a project often carries its library's files. A copy is recognised by content, whatever its folder is called.
// A copy that matches the mapped library is not product code and is skipped; one that has diverged is read, with a warning.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { adapterOf } from './adapters.mjs';
import { inside } from './paths.mjs';

const walk = (d, depth = 8) => (depth < 0 ? [] : readdirSync(d).sort().flatMap((n) => { const p = join(d, n); return n.startsWith('.') || n === 'node_modules' || n === 'dist' ? [] : statSync(p).isDirectory() ? walk(p, depth - 1) : [p]; }));
const posix = (from, f) => relative(from, f).split(sep).join('/');
const same = (a, b) => statSync(a).size === statSync(b).size && readFileSync(a).equals(readFileSync(b));
export const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Copies of the given libraries inside `dir`: [{ path (relative to dir), key, differs: [files that are not the library's] }]. */
export function findCopies(dir, libs) {
  if (!existsSync(dir)) return [];
  const own = walk(dir).map((f) => posix(dir, f));
  const out = new Map();
  for (const l of libs) {
    if (!l.root || !existsSync(l.root) || inside(l.root, dir)) continue;
    const sources = adapterOf(l.adapter).sources(l);
    // apps often copy only a library's source or design-system folder
    for (const base of [l.root, l.dsRoot, l.srcDir && join(l.root, l.srcDir)].filter((x, i, xs) => x && existsSync(x) && xs.indexOf(x) === i)) {
      // files below a folder of the library: a bare `index.css` would match anywhere
      const rels = sources.filter((f) => inside(base, f)).map((f) => posix(base, f)).filter((r) => r.includes('/'));
      const hits = new Map();
      for (const f of own) for (const r of rels) if (f === r || f.endsWith(`/${r}`)) { const at = f.slice(0, -r.length).replace(/\/$/, ''); if (at) hits.set(at, [...(hits.get(at) ?? []), r]); }
      for (const [path, shared] of hits) {
        if (shared.length < Math.min(2, rels.length)) continue;
        const differs = shared.filter((r) => !same(join(dir, path, r), join(base, r)));
        if (differs.length * 2 > shared.length) continue; // mostly different files under the same names: not this library
        const prev = out.get(path);
        if (!prev || differs.length < prev.differs.length) out.set(path, { path, key: l.key ?? `${l.name}@${l.version}`, differs });
      }
    }
  }
  return [...out.values()].sort((a, b) => a.path.localeCompare(b.path));
}
export const copySkips = (copies) => copies.filter((c) => !c.differs.length).map((c) => `^${escapeRe(c.path)}/`);
export const copyWarnings = (copies) => copies.filter((c) => c.differs.length).map((c) => `WARNING: ${c.path}/ is a copy of ${c.key} that has diverged (${c.differs.length} file${c.differs.length === 1 ? '' : 's'} differ, e.g. ${c.differs[0]}), so it is read as project code. Sync it, or map it as its own version.`);
