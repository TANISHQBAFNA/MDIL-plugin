// Source lists, content hashes, and the cheap mtime/size stamp used by reads.
import { adapterOf } from './adapters.mjs';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { projectFiles } from './web.mjs';
import { themeFiles } from './theme.mjs';
import { inside, packPath } from './paths.mjs';

export const sha = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16);
export const posixPath = (p) => p.split(sep).join('/');
export const walk = (d) => readdirSync(d).sort().flatMap((n) => { const p = join(d, n); return n.startsWith('.') || n === 'node_modules' ? [] : statSync(p).isDirectory() ? walk(p) : [p]; });

const ENGINE = dirname(fileURLToPath(import.meta.url));
const engineFiles = () => walk(ENGINE).filter((f) => /\.(m?js|ts)$/.test(f)).sort();
/** Content hash of every engine module, including wiki/ and other subfolders. A mapper change makes every part stale. */
export const toolHash = () => sha(engineFiles().map((f) => readFileSync(f, 'utf8')).join('\n'));

export const libPart = (key) => `library-${key.replace(/[^\w.@-]+/g, '_')}`;

export const librarySources = (l) => adapterOf(l.adapter).sources(l);
// stylesheets too: a bundled library copy that starts to diverge (or is synced again) changes what a project's screens are
export const projectSources = (p) => [...new Set([...projectFiles(p, p.root).kept, ...projectFiles({ ...p, include: '\\.css$', skip: [] }, p.root).all])].map((f) => join(p.root, f));
/** Content hashes keyed by portable path, so two Macs with the same code agree. */
export const hashAll = (files) => Object.fromEntries(files.map((f) => [packPath(posixPath(f)), sha(readFileSync(f))]).sort(([a], [b]) => (a < b ? -1 : 1)));

const onThisMachine = (paths) => paths.every((p) => !p || existsSync(p));
const hasLibrary = (l) => onThisMachine([l.root, l.dsRoot, l.specs, l.catalog, l.items, l.reference, l.package, l.manifest, l.srcDir ? join(l.root, l.srcDir ?? 'src') : '']);
/** Parts whose source folder is not here (a shared knowledge base, mapped on another Mac). They are kept as last built. */
export const absentParts = (r) => [
  ...Object.entries(r.libraries).filter(([, l]) => !hasLibrary(l)).map(([k]) => libPart(k)),
  ...r.themes.filter((t) => !onThisMachine([t.root])).map((t) => `theme-${t.id}`),
  ...r.projects.filter((p) => !onThisMachine([p.root])).map((p) => `project-${p.id}`),
];

/** The version the library folder's package.json declares now; undefined when it declares none. */
export const declaredVersion = (root) => { try { const v = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version; return v ? String(v) : undefined; } catch { return undefined; } };
/** Libraries whose folder now holds another version. Their part is kept as last built: rebuilding it would put the new code under the old version. */
export const movedLibraries = (r) => Object.entries(r.libraries).flatMap(([key, l]) => {
  const now = declaredVersion(l.root); const newer = r.libraries[l.superseded];
  const moved = (now && now !== (l.declared ?? l.version)) || (newer && (!now || now === (newer.declared ?? newer.version))); // the second case: no package.json, or a version given by hand
  const holds = now && now !== (l.declared ?? l.version) ? now : newer?.version;
  return moved ? [{ key, root: l.root, now: holds, added: Object.values(r.libraries).some((x) => x.name === l.name && x.root === l.root && (x.declared ?? x.version) === holds) }] : [];
});
export const movedNote = (m) => `Kept as last built: ${m.key}. ${m.root} now holds ${m.now}, so it is not rebuilt from that folder.${m.added ? '' : ` To add ${m.now}: mdil map ${m.root}`}`;
/** Themes read from inside a library folder that now holds another version: those files are no longer this version's tokens, so the theme is kept as last built. */
export const movedThemes = (r) => { const moved = new Set(movedLibraries(r).map((m) => m.key)); return r.themes.filter((t) => moved.has(t.library) && inside(r.libraries[t.library].root, t.root)); };
export const keptParts = (r) => [...new Set([...absentParts(r), ...movedLibraries(r).map((m) => libPart(m.key)), ...movedThemes(r).map((t) => `theme-${t.id}`)])];

// the manifests are in the list so that parts synced in from another Mac are checked again
function mappedFiles(h, absent) {
  const parts = join(h.graph, 'parts');
  return [h.regFile, join(h.dir, 'system', 'approvals.json'),
    ...(existsSync(parts) ? readdirSync(parts).filter((f) => f.endsWith('.sources.json')).sort().map((f) => join(parts, f)) : []),
    ...Object.entries(h.reg.libraries).filter(([k]) => !absent.includes(libPart(k))).flatMap(([, l]) => librarySources(l)),
    ...h.reg.themes.filter((t) => !absent.includes(`theme-${t.id}`)).flatMap((t) => themeFiles(t.root)),
    ...h.reg.projects.filter((p) => !absent.includes(`project-${p.id}`)).flatMap(projectSources)];
}

/** Cheap freshness key: engine content hash, what is missing here, plus path + mtime + size of every mapped source. Engine mtimes are left out so two installs of the same engine share one stamp. */
export function sourceStamp(h) {
  const absent = keptParts(h.reg);
  return `${toolHash()}|${absent.join(',')}|${mappedFiles(h, absent).filter((f) => f && existsSync(f)).map((f) => { const s = statSync(f); return `${posixPath(f)}:${s.mtimeMs}:${s.size}`; }).join('|')}`;
}

// mtimes and local paths belong to one machine, so the stamp is a local cache, never part of the shared folder
const stampFile = (h) => join(tmpdir(), `mdil-${sha(resolve(h.dir))}.stamp`);
export const stampMatches = (h) => existsSync(stampFile(h)) && readFileSync(stampFile(h), 'utf8') === sourceStamp(h);
export function writeStamp(h) { try { writeFileSync(stampFile(h), sourceStamp(h)); } catch { /* only a cache: the next read does the full check */ } }

export const manifestFile = (h, part) => join(h.graph, 'parts', `${part}.sources.json`);
export const readManifest = (h, part) => (existsSync(manifestFile(h, part)) ? JSON.parse(readFileSync(manifestFile(h, part), 'utf8')) : null);
