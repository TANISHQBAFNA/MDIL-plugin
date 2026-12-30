// MDIL home: one shared folder (MDIL_HOME, default ~/MDIL-knowledge) that every mapped library, theme and project writes into.
// The registry is the only setup. The graph is built only from code; approvals.json is the one hand-written file.
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { resolvePin } from './pins.mjs';
import { nameOf } from './semver.mjs';
import { loadStore } from './graph.mjs';
import { loadWeb as loadWebFromApprovals } from './approvals.mjs';
import { inside, packRegistry, sameFolder, unpackRegistry } from './paths.mjs';
import { withLock, writeAtomic } from './lock.mjs';

export const tokens = (text) => Math.round(text.length / 4); // chars / 4; no tokenizer is shipped

/** The shared folder: --home, else MDIL_HOME, else the path in ~/.config/mdil/home (one line), else ~/MDIL-knowledge. An old ~/MDIL home is never used or moved by default; status mentions it. */
export function homeDir(flag) {
  const conf = join(homedir(), '.config', 'mdil', 'home');
  const fromConf = existsSync(conf) ? readFileSync(conf, 'utf8').trim().replace(/^~(?=\/|$)/, homedir()) : '';
  return resolve(flag || process.env.MDIL_HOME || fromConf || join(homedir(), 'MDIL-knowledge'));
}
export function openHome(dir) {
  dir = dir ?? homeDir();
  const regFile = join(dir, 'system', 'registry.json');
  const reg = unpackRegistry(existsSync(regFile) ? JSON.parse(readFileSync(regFile, 'utf8')) : { 'mdil': 1, isolation: 'walled', libraries: {}, defaults: {}, products: {}, clients: {}, themes: [], projects: [] });
  reg.isolation ??= 'walled'; reg.defaults ??= {}; reg.themes ??= []; reg.products ??= {}; reg.clients ??= {};
  reg.libraries ??= {}; reg.projects ??= [];
  return { dir, regFile, reg, graph: join(dir, 'graph') };
}
/** Every command that writes goes through here: never into someone else's folder (a rebuild replaces projects/, libraries/ …), and always on the registry as it is on disk now. */
export async function writing(h, fn) {
  if (!existsSync(h.regFile) && existsSync(h.dir) && readdirSync(h.dir).some((n) => !n.startsWith('.') && n !== 'system')) throw new Error(`${h.dir} is not an MDIL folder and is not empty, so nothing was written. Use an empty folder for --home.`);
  mkdirSync(join(h.dir, 'system'), { recursive: true });
  return withLock(join(h.dir, 'system', '.lock.db'), () => {
    if (existsSync(h.regFile)) h.reg = openHome(h.dir).reg; // another command may have written while this one waited
    return fn();
  });
}
const sortPins = (x) => (x.pins ? { ...x, pins: Object.fromEntries(Object.entries(x.pins).sort()) } : x);
export function saveRegistry(h) {
  mkdirSync(dirname(h.regFile), { recursive: true });
  const r = h.reg; const sorted = { 'mdil': 1, isolation: r.isolation, ...(r.clientLabel ? { clientLabel: r.clientLabel } : {}), libraries: Object.fromEntries(Object.entries(r.libraries).sort()), defaults: Object.fromEntries(Object.entries(r.defaults).sort()), products: Object.fromEntries(Object.entries(r.products).sort().map(([k, v]) => [k, sortPins(v)])), clients: Object.fromEntries(Object.entries(r.clients).sort().map(([k, v]) => [k, sortPins(v)])), themes: [...r.themes].sort((a, b) => a.id.localeCompare(b.id)), projects: [...r.projects].sort((a, b) => a.id.localeCompare(b.id)) };
  writeAtomic(h.regFile, JSON.stringify(packRegistry(sorted), null, 2) + '\n');
}

export const pinRegistry = (r) => ({ libraries: r.libraries, defaults: r.defaults, products: r.products, clients: r.clients, projects: r.projects });
/** The library version a project uses and the layer that decided it. */
export const pinOfProject = (r, p) => resolvePin(pinRegistry(r), nameOf(p.library), { project: p.id });

/** Registered layers that overlap: a project whose folder holds a library's code or another project's. Reading such a registry would count the same uses twice. */
export function registryOverlaps(r) {
  const out = [];
  for (const p of r.projects) {
    for (const l of Object.entries(r.libraries)) {
      for (const [what, root] of [['library', l[1].root], ['design-system code of library', l[1].dsRoot]]) if (root && (inside(p.root, root) || inside(root, p.root))) out.push(`project ${p.id} (${p.root}) overlaps ${what} ${l[0]} (${root})`);
    }
    // the same folder delivered to two different clients is two projects; nested folders, or the same folder twice for one client, read the same code twice
    for (const q of r.projects) if (p.id < q.id && (sameFolder(p.root, q.root) ? (p.client ?? null) === (q.client ?? null) : inside(p.root, q.root) || inside(q.root, p.root))) out.push(`project ${p.id} (${p.root}) overlaps project ${q.id} (${q.root})`);
  }
  return out;
}

export const loadWeb = loadWebFromApprovals;
// what the generated pages see: ~/ paths, because the pages are shared between Macs
export function wikiInfo(h) { const r = packRegistry(h.reg); return { ...(r.clientLabel ? { clientLabel: r.clientLabel } : {}), isolation: r.isolation, libraries: r.libraries, defaults: r.defaults, products: r.products, clients: r.clients, themes: r.themes, projects: r.projects, pins: Object.fromEntries(r.projects.map((p) => [p.id, pinOfProject(h.reg, p)])) }; }

export function knownLibraries(h) {
  const s = existsSync(join(h.graph, 'parts')) ? loadStore(h.graph) : null;
  return Object.entries(h.reg.libraries).sort().map(([key, l]) => {
    const members = s ? s.out(`library:${key}`, 'contains').map((e) => s.nodes.get(e.to)).filter((n) => ['recipe', 'ingredient', 'base', 'item'].includes(n.type) && !(n.attrs)?.noTag) : [];
    const tags = members.map((n) => n.label);
    const fns = members.map((n) => n.attrs?.fn ?? '');
    const baseTags = tags.filter((t) => !/^recipes?-/i.test(t));
    let prefix = baseTags[0] ?? ''; for (const t of baseTags) while (!t.startsWith(prefix)) prefix = prefix.slice(0, -1);
    return { ...l, key, tags, fns, prefix };
  });
}

export { sourceStamp } from './freshness.mjs';
export { refresh, refreshDetectedNotes, viewsStale } from './refresh.mjs';
export { mapFolder, setPin, unmap } from './map.mjs';
