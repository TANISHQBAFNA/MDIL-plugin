// Rebuild graph parts whose sources changed, then rewrite the wiki views.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { themeNotes, themePart } from './theme.mjs';
import { buildWiki, writeWiki } from './wiki.mjs';
import { isPin } from './pins.mjs';
import { breakingChanges } from './versions.mjs';
import { cmpVer, keyOf, nameOf, verOf } from './semver.mjs';
import { detect } from './detect.mjs';
import { adapterOf } from './adapters.mjs';
import { copySkips, copyWarnings, findCopies } from './copies.mjs';
import { packPath, packRegistry } from './paths.mjs';
import { writeAtomic } from './lock.mjs';
import { libraryFromStore, libraryPart, projectPart } from './web.mjs';
import { loadStore, writePart } from './graph.mjs';
import { absentParts, declaredVersion, keptParts, movedLibraries, movedThemes, hashAll, libPart, librarySources, manifestFile, posixPath, projectSources, readManifest, sha, toolHash, writeStamp } from './freshness.mjs';
import { themeFiles } from './theme.mjs';
import { knownLibraries, loadWeb, openHome, pinOfProject, registryOverlaps, saveRegistry, wikiInfo, writing } from './home.mjs';

const overlapMsg = (xs) => `${xs.join('; ')}. A project is the layer above its library and must not contain library code or another project, or every use would be counted twice. Remove the project that sits on top (mdil unmap project <id>) and map the library and each product folder separately.`;
const unresolvedMsg = (p, u) => `project ${p.id}: ${u.why}. Pin one: mdil pin project|client|product|core <id> ${nameOf(p.library)}@<version>, or map it again with --library ${nameOf(p.library)}@<version>`;
const cmpKeyOrder = (a, b) => nameOf(a).localeCompare(nameOf(b)) || cmpVer(verOf(a), verOf(b));

/** What makes a component the same component: its node, its settings and what it is made of. Paths are left out (a copy of the library elsewhere is still the same component). */
function fingerprints(part) {
  const tagTypes = new Set(['recipe', 'ingredient', 'base', 'item']); const out = new Map();
  const strip = (n) => JSON.stringify({ t: n.type, l: n.label, a: n.attrs });
  for (const n of part.nodes.filter((x) => tagTypes.has(x.type) && x.id.startsWith('tag:'))) {
    const prefix = `set:${n.id.slice(4)}/`;
    const sets = part.nodes.filter((x) => x.id.startsWith(prefix)).map(strip).sort();
    const made = part.edges.filter((e) => e.type === 'made-of' && e.from === n.id).map((e) => `${e.to}|${JSON.stringify(e.attrs)}`);
    out.set(n.id, sha(JSON.stringify([strip(n), sets, made])));
  }
  return out;
}

const changelogOf = (l) => {
  const f = join(l.root, 'CHANGELOG.md'); const breaking = existsSync(f) ? breakingChanges(readFileSync(f, 'utf8')) : [];
  return breaking.length ? { breaking } : {};
};
async function buildLibrary(l, key, prior) {
  const { lib, reference = '' } = await adapterOf(l.adapter).readLibrary(l);
  let part = libraryPart(key, lib, reference);
  // the same component version with different content in an older library version of this name: the newer one gets the library version added to its id, so nothing collides and nothing older changes.
  // A component made of one that was renamed this way differs too (it points at another node), so this repeats until no new clash appears.
  const bad = new Set();
  for (;;) {
    const clash = [...fingerprints(part)].filter(([id, f]) => prior.has(id) && prior.get(id) !== f && !bad.has(id)).map(([id]) => id);
    if (!clash.length) break;
    for (const id of clash) bad.add(id);
    for (const t of lib.tags) { const own = `tag:${l.name}/${t.tag}@${t.version ?? l.version}`; if (bad.has(own)) t.version = `${t.version ?? l.version}+${l.version}`; }
    part = libraryPart(key, lib, reference);
  }
  part.name = libPart(key);
  part.nodes[0].attrs = { version: l.version, adapter: l.adapter, root: packPath(posixPath(l.root)), ...(l.dsRoot ? { dsRoot: packPath(posixPath(l.dsRoot)) } : {}), name: l.name, ...changelogOf(l), ...(lib.deprecatedClasses ? { deprecatedClasses: lib.deprecatedClasses } : {}), ...(lib.classes?.length ? { classes: lib.classes } : {}) };
  return part;
}

function buildProject(h, p, lib, key, warnings) {
  const l = h.reg.libraries[key]; const copies = findCopies(p.root, [{ ...l, key }]);
  warnings.push(...copyWarnings(copies).map((w) => `project ${p.id}: ${w}`));
  p = { ...p, library: key, skip: [...(p.skip ?? []), ...copySkips(copies)] };
  return projectPart(p, lib, p.root, (input) => adapterOf(l.adapter).readUsage({ ...input, libraryName: l.name }));
}

/** The registry's layer structure as a part: products, clients and which layer each project pins. */
function layersPart(r, pinOf) {
  const nodes = []; const edges = [];
  for (const [id, x] of Object.entries(r.products)) { nodes.push({ k: 'n', id: `product:${id}`, type: 'product', label: x.name }); for (const [n, v] of Object.entries(x.pins ?? {})) edges.push({ k: 'e', id: `pin:product:${id}>${n}`, type: 'pins-library', from: `product:${id}`, to: `library:${keyOf(n, v)}`, attrs: { layer: 'product' } }); }
  for (const [id, x] of Object.entries(r.clients)) {
    nodes.push({ k: 'n', id: `client:${id}`, type: 'client', label: x.name, ...(x.products?.length ? { attrs: { products: x.products } } : {}) });
    for (const pr of x.products ?? []) edges.push({ k: 'e', id: `cp:${id}>${pr}`, type: 'serves', from: `client:${id}`, to: `product:${pr}` });
    for (const [n, v] of Object.entries(x.pins ?? {})) edges.push({ k: 'e', id: `pin:client:${id}>${n}`, type: 'pins-library', from: `client:${id}`, to: `library:${keyOf(n, v)}`, attrs: { layer: 'client' } });
  }
  nodes.push({ k: 'n', id: 'layer:core', type: 'layer', label: 'Core' });
  for (const [n, v] of Object.entries(r.defaults)) edges.push({ k: 'e', id: `pin:core>${n}`, type: 'pins-library', from: 'layer:core', to: `library:${keyOf(n, v)}`, attrs: { layer: 'core' } });
  for (const p of r.projects) {
    const pin = pinOf(p);
    if (isPin(pin)) edges.push({ k: 'e', id: `pin:${p.id}>lib`, type: 'pins-library', from: `project:${p.id}`, to: `library:${pin.key}`, attrs: { layer: pin.layer, why: pin.why } });
    if (p.product) edges.push({ k: 'e', id: `pin:${p.id}>product`, type: 'part-of-product', from: `project:${p.id}`, to: `product:${p.product}` });
    if (p.client) edges.push({ k: 'e', id: `pin:${p.id}>client`, type: 'pins-client', from: `project:${p.id}`, to: `client:${p.client}` });
  }
  for (const t of r.themes) edges.push({ k: 'e', id: `pin:theme:${t.id}>lib`, type: 'theme-for', from: `theme:${t.id}`, to: `library:${t.library}` });
  return { name: 'layers', nodes, edges };
}

/** A library's part as it is on disk, rebuilt from the store (its component nodes, settings and made-of edges), to compare ids. */
function libraryPartFromStore(s, key) {
  const members = s.out(`library:${key}`, 'contains').map((e) => s.nodes.get(e.to)).filter((n) => n.id.startsWith('tag:'));
  const nodes = [...members]; const edges = [];
  for (const m of members) { for (const e of s.out(m.id, 'has-setting')) nodes.push(s.nodes.get(e.to)); for (const e of s.out(m.id, 'made-of')) edges.push(e); }
  return { name: libPart(key), nodes, edges };
}

const useNote = (s) => /^(uses |no version |version from |the code says |the code loads )/.test(s);
/** Re-read detection notes from the code. Project layout stays as mapped: a later detector change must not rewrite folders until the project is mapped again. */
export function refreshDetectedNotes(h) {
  const known = knownLibraries(h); const products = Object.keys(h.reg.products); const clients = Object.keys(h.reg.clients);
  const others = h.reg.projects.map((p) => ({ id: p.id, root: p.root }));
  let changed = false;
  const set = (obj, notes) => { if (notes && JSON.stringify(obj.detected) !== JSON.stringify(notes)) { obj.detected = notes; changed = true; } };
  const moved = movedLibraries(h.reg).map((m) => m.key);
  for (const [key, lib] of Object.entries(h.reg.libraries)) {
    if (!lib.root || !existsSync(lib.root) || moved.includes(key)) continue;
    const d = detect(lib.root, known, products, clients, { kind: 'library', name: lib.name, version: lib.version }, others);
    if (d.library?.detected) set(lib, d.library.detected);
  }
  for (const t of h.reg.themes) {
    // a theme recorded under a bare library name has no token page: with one mapped version there is only one it can mean
    const named = known.filter((k) => k.name === t.library);
    if (!h.reg.libraries[t.library] && named.length === 1) { t.library = named[0].key; changed = true; }
    if (!t.root || !existsSync(t.root) || movedThemes(h.reg).includes(t)) continue;
    const d = detect(t.root, known, products, clients, { kind: 'theme', library: t.library, id: t.id }, others);
    if (d.kind !== 'theme') continue;
    set(t, [...d.reasons, ...themeNotes(t.root)]);
  }
  for (const p of h.reg.projects) {
    if (!p.root || !existsSync(p.root)) continue;
    const d = detect(p.root, known, products, clients, { kind: 'project', library: p.library, product: p.product, client: p.client ?? 'none', id: p.id, name: p.name }, others);
    if (!d.project?.detected) continue;
    const sameLayout = JSON.stringify(d.project.folders) === JSON.stringify(p.folders);
    if (JSON.stringify(d.project.loads) !== JSON.stringify(p.loads)) { p.loads = d.project.loads; changed = true; }
    set(p, sameLayout ? d.project.detected : [...d.project.detected.filter(useNote), ...(p.detected ?? []).filter((x) => !useNote(x))]);
  }
  if (changed) { saveRegistry(h); h.reg = openHome(h.dir).reg; }
  return changed;
}

const approvalsFile = (h) => join(h.dir, 'system', 'approvals.json');
const viewsSources = (h) => ({ ...Object.fromEntries(readdirSync(join(h.graph, 'parts')).filter((f) => f.endsWith('.jsonl')).sort().map((f) => [f, sha(readFileSync(join(h.graph, 'parts', f)))])), ...(existsSync(approvalsFile(h)) ? { 'approvals.json': sha(readFileSync(approvalsFile(h))) } : {}), registry: sha(JSON.stringify(wikiInfo(h))), tool: toolHash() });
const viewsFile = (h) => join(h.graph, 'parts', 'views.sources.json');
export const viewsStale = (h) => !existsSync(join(h.graph, 'parts')) || !existsSync(viewsFile(h)) || readFileSync(viewsFile(h), 'utf8') !== JSON.stringify(viewsSources(h), null, 1) + '\n';
function writeViews(h, s) {
  writeWiki(h.dir, buildWiki(s, wikiInfo(h)));
  writeAtomic(viewsFile(h), JSON.stringify(viewsSources(h), null, 1) + '\n');
}

export async function refresh(h, opts = {}) {
  return opts.rebuild ? writing(h, () => refreshHeld(h, opts)) : refreshHeld(h, opts);
}

/** The refresh itself, for callers already inside writing(). */
export async function refreshHeld(h, opts = {}) {
  const t0 = performance.now();
  if (opts.rebuild) refreshDetectedNotes(h);
  const tool = toolHash(); const r = h.reg; const stale = [];
  if (opts.rebuild) { const o = registryOverlaps(r); if (o.length) throw new Error(`not refreshed: ${overlapMsg(o)}`); }
  const now = {};
  const absent = absentParts(r); const packed = packRegistry(r); // hashes use ~/ paths, so they agree across Macs
  const moved = movedLibraries(r); const kept = keptParts(r);
  const check = (part, read, deps, also = false) => {
    const m = readManifest(h, part);
    if (kept.includes(part)) { now[part] = m ?? { sources: {}, deps: {} }; return; }
    now[part] = { sources: read(), deps };
    if (opts.force || also || !m || JSON.stringify(m) !== JSON.stringify(now[part])) stale.push(part);
  };
  const libKeys = Object.keys(r.libraries).sort(cmpKeyOrder);
  for (const key of libKeys) {
    // an older version of the same library can change this one's ids (a clash adds the library version), so its sources count as a dependency
    const lower = libKeys.filter((k) => nameOf(k) === nameOf(key) && cmpVer(verOf(k), verOf(key)) < 0);
    const prior = sha(lower.map((k) => JSON.stringify(now[libPart(k)].sources)).join('|'));
    check(libPart(key), () => hashAll(librarySources(r.libraries[key])), { tool, prior }, lower.some((k) => stale.includes(libPart(k))));
  }
  const clientsHash = sha(JSON.stringify(Object.entries(r.clients).sort().map(([k, v]) => [k, v.name]))); // the theme reads client ids and names only; a pin or a product link does not change it
  for (const t of r.themes) check(`theme-${t.id}`, () => hashAll(themeFiles(t.root)), { tool, clients: clientsHash });
  const keyOfProject = (p) => { const x = pinOfProject(r, p); return isPin(x) ? x.key : null; };
  for (const p of [...r.projects].sort((a, b) => a.id.localeCompare(b.id))) { const pk = keyOfProject(p); const lp = pk ? libPart(pk) : 'unresolved'; check(`project-${p.id}`, () => hashAll(projectSources(p)), { [lp]: sha(JSON.stringify(now[lp]?.sources ?? {})), tool, entry: sha(JSON.stringify(packed.projects.find((x) => x.id === p.id))), pin: pk ?? 'unresolved' }, stale.includes(lp)); }
  check('layers', () => ({}), { tool, registry: sha(JSON.stringify(packed)) });
  if (!stale.length && viewsStale(h)) stale.push('views');
  const checkMs = Math.round((performance.now() - t0) * 10) / 10; const rebuilt = []; const warnings = [];
  if (opts.rebuild && stale.length) {
    mkdirSync(join(h.graph, 'parts'), { recursive: true });
    // parts of entries no longer in the registry are removed
    const want = new Set(Object.keys(now)); for (const f of readdirSync(join(h.graph, 'parts'))) { const n = f.replace(/\.(sources\.json|jsonl)$/, ''); if (n !== 'views' && n !== 'freshness' && !want.has(n)) rmSync(join(h.graph, 'parts', f)); }
    const write = (part, name, t) => { writePart(h.graph, part); writeAtomic(manifestFile(h, name), JSON.stringify(now[name], null, 1) + '\n'); rebuilt.push({ part: name, ms: Math.round(performance.now() - t) }); };
    const libs = new Map();
    // libraries of one name are built oldest first; a newer one is compared with what the older ones hold
    const fp = new Map(); let disk = null;
    for (const key of libKeys) {
      const name = libPart(key); const lowerKeys = libKeys.filter((k) => nameOf(k) === nameOf(key) && cmpVer(verOf(k), verOf(key)) < 0);
      if (stale.includes(name)) {
        const prior = new Map();
        for (const k of lowerKeys) {
          if (!fp.has(k)) { disk ??= loadStore(h.graph); fp.set(k, fingerprints(libraryPartFromStore(disk, k))); }
          for (const [id, f] of fp.get(k)) if (!prior.has(id)) prior.set(id, f);
        }
        const t = performance.now(); const part = await buildLibrary(r.libraries[key], key, prior); write(part, name, t); fp.set(key, fingerprints(part)); disk = null;
      }
    }
    for (const th of r.themes) { const name = `theme-${th.id}`; if (!stale.includes(name)) continue; const t = performance.now(); write(themePart(th, r.clients), name, t); }
    if (stale.includes('layers')) write(layersPart(r, (p) => pinOfProject(r, p)), 'layers', performance.now());
    for (const p of [...r.projects].sort((a, b) => a.id.localeCompare(b.id))) {
      const name = `project-${p.id}`; if (!stale.includes(name)) continue; const t = performance.now();
      const pin = pinOfProject(r, p); if (!isPin(pin)) throw new Error(unresolvedMsg(p, pin));
      if (!r.libraries[pin.key]) throw new Error(`project ${p.id}: pinned to ${pin.key} (${pin.why}), which is not mapped. Map that version of the library first`);
      const lib = libs.get(pin.key) ?? libraryFromStore(loadStore(h.graph), pin.key); libs.set(pin.key, lib);
      if (!lib.tags.length) throw new Error(`project ${p.id}: library ${pin.key} is not mapped`);
      write(buildProject(h, p, lib, pin.key, warnings), name, t);
    }
    h.cache = undefined;
    const t = performance.now(); writeViews(h, loadWeb(h)); rebuilt.push({ part: 'views', ms: Math.round(performance.now() - t) });
  }
  if (!stale.length || rebuilt.length) writeStamp(h);
  return { stale, rebuilt, checkMs, absent, moved, warnings };
}
