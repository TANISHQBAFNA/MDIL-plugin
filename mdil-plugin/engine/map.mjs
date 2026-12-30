// Map a folder into the registry, pin a library version, or take a project/theme out.
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { detect } from './detect.mjs';
import { inside, sameFolder } from './paths.mjs';
import { themeNotes } from './theme.mjs';
import { isPin, resolvePin, versionsOf } from './pins.mjs';
import { keyOf, nameOf, verOf } from './semver.mjs';
import { refreshHeld } from './refresh.mjs';
import { declaredVersion, movedLibraries } from './freshness.mjs';
import { loadStore } from './graph.mjs';
import { knownLibraries, openHome, pinOfProject, pinRegistry, saveRegistry, writing } from './home.mjs';

const title = (id) => (/^[a-z]{2,4}$/.test(id) ? id.toUpperCase() : id.split(/[-_]/).map((w) => w[0]?.toUpperCase() + w.slice(1)).join(' '));

/**
 * Save the changed registry and build it. If the build fails, or `check` finds it produced nothing, the registry
 * that was on disk before is put back and rebuilt, so one bad map cannot block every later command.
 */
async function saveAndBuild(h, check) {
  const before = openHome(h.dir).reg; // still the file on disk: the changes in h.reg are not saved yet
  const save = () => { saveRegistry(h); h.reg = openHome(h.dir).reg; }; // hash what is on disk, so the next read finds it current
  const undo = async () => { h.reg = before; save(); await refreshHeld(h, { rebuild: true }).catch(() => {}); };
  save();
  let refresh;
  try { refresh = await refreshHeld(h, { rebuild: true }); } catch (e) { await undo(); throw e; }
  const refused = check?.();
  if (refused) await undo();
  return { refresh, refused };
}

/** A map that read nothing is a failure, not a success: the code is in a shape the reader does not know. */
function nothingFound(h, d, dir) {
  const s = loadStore(h.graph); const no = (what, lookedFor) => `No ${what} found in ${dir}. ${lookedFor} Nothing was recorded.`;
  const lib = d.library; const p = d.project;
  if (lib && !s.out(`library:${keyOf(lib.name, lib.version)}`, 'contains').length) return no('components', {
    react: `The React reader finds \`export function Name(\` and \`export const Name = (\` under ${lib.srcDir}/. \`export { Name }\` lists are not read yet.`,
    wc: "The web-component reader finds `class Name` with `define('x-name', Name)` in .ts and .tsx files under src/.",
    cem: 'The manifest reader takes declarations that have a `tagName`.',
    css: 'The CSS reader takes classes that selectors start with and that have --modifiers, __elements, or a file or folder of their own name.',
    'core-ds': 'The core-ds reader takes its components from the specs in playground/.',
  }[lib.adapter] ?? '');
  if (p && !s.ofType('instance').some((i) => i.project === p.id)) return no(`use of ${nameOf(p.library)}`, `Files read: ${s.nodes.get(`project:${p.id}`)?.attrs?.files ?? 0}. ${p.adapter === 'react'
    ? "The React reader counts components from a named import (`import { Name } from '<library>'`) in .tsx and .jsx files. Default and `* as` imports are not read yet."
    : 'The reader finds <tag> elements and render() calls in .js, .ts and .html files. .tsx, .jsx, .vue and .svelte files are not read yet.'}`);
  if (d.theme && !s.out(`theme:${d.theme.id}`, 'contains').length) return no('token modes', 'The theme reader takes .css files with `:root`, `[data-name="value"]`, `.dark`, `.light` or `.theme-name` blocks that set custom properties. Token JSON, SCSS, other class selectors and `@theme` blocks are not read yet.');
  return null;
}

/** Take a project or a theme out of the registry. Its entries disappear at the refresh that follows; the code folder is not touched. */
export const unmap = (h, what, id) => writing(h, () => unmapHeld(h, what, id));
async function unmapHeld(h, what, id) {
  const list = what === 'project' ? h.reg.projects : h.reg.themes;
  if (!list.some((x) => x.id === id)) throw new Error(`no ${what} "${id}" in the registry (${what}s: ${list.map((x) => x.id).sort().join(', ') || 'none'})`);
  if (what === 'project') h.reg.projects = h.reg.projects.filter((x) => x.id !== id); else h.reg.themes = h.reg.themes.filter((x) => x.id !== id);
  saveRegistry(h); h.reg = openHome(h.dir).reg;
  return { recorded: `removed ${what} ${id} from the registry (its code folder was not touched)`, refresh: await refreshHeld(h, { rebuild: true }) };
}

/** Pin a library version at one layer. Stored in the registry; every later answer names that layer. */
export const setPin = (h, layer, id, libKey) => writing(h, () => setPinHeld(h, layer, id, libKey));
async function setPinHeld(h, layer, id, libKey) {
  const name = nameOf(libKey); const ver = verOf(libKey);
  if (!ver) throw new Error(`give the library as <name>@<version>, for example ${name || 'core-ds'}@1.0.0`);
  if (!h.reg.libraries[libKey]) throw new Error(`${libKey} is not mapped. Mapped: ${versionsOf(h.reg, name).map((v) => keyOf(name, v)).join(', ') || 'none'}`);
  if (layer === 'core') h.reg.defaults[name] = ver;
  else if (layer === 'client') { const c = h.reg.clients[id]; if (!c) throw new Error(`no client "${id}" in the registry (${Object.keys(h.reg.clients).sort().join(', ') || 'none'})`); (c.pins ??= {})[name] = ver; }
  else if (layer === 'product') { const x = h.reg.products[id]; if (!x) throw new Error(`no product "${id}" in the registry (${Object.keys(h.reg.products).sort().join(', ') || 'none'})`); (x.pins ??= {})[name] = ver; }
  else { const p = h.reg.projects.find((x) => x.id === id); if (!p) throw new Error(`no project "${id}" in the registry`); p.library = libKey; p.pinBy = 'project pin, set by hand'; }
  const { refresh } = await saveAndBuild(h);
  return { recorded: `${layer === 'core' ? 'core default' : `${layer} ${id}`}: ${libKey}`, refresh };
}

export const mapFolder = (h, folder, a = {}) => writing(h, () => mapHeld(h, folder, a));
async function mapHeld(h, folder, a) {
  const dir = resolve(folder);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) throw new Error(`not a folder: ${dir}`);
  const d = detect(dir, knownLibraries(h), Object.keys(h.reg.products), Object.keys(h.reg.clients), a, h.reg.projects.map((p) => ({ id: p.id, root: p.root })));
  if (d.refused || d.questions.length || !d.kind) return { detection: d };
  let recorded = '';
  if (d.library) {
    const key = keyOf(d.library.name, d.library.version);
    // a second version arrives: what the name meant until now (its only version) is kept as the core default, so nothing already mapped changes meaning
    const had = versionsOf(h.reg, d.library.name);
    if (had.length === 1 && !h.reg.libraries[key] && !h.reg.defaults[d.library.name]) h.reg.defaults[d.library.name] = had[0];
    const declared = declaredVersion(d.library.root);
    h.reg.libraries[key] = { ...d.library, ...(declared && declared !== d.library.version ? { declared } : {}) }; recorded = `library ${key}`;
    // one folder holds one version at a time: earlier versions mapped from it are kept as built (see movedLibraries)
    for (const [k, l] of Object.entries(h.reg.libraries)) if (k !== key && l.name === d.library.name && sameFolder(l.root, d.library.root)) h.reg.libraries[k] = { ...l, superseded: key };
  }
  if (d.theme) {
    const t = d.theme; const lib = h.reg.libraries[t.library]; const moved = movedLibraries(h.reg).find((m) => m.key === t.library);
    if (moved && inside(lib.root, t.root)) return { detection: { ...d, refused: `${t.root} is inside ${lib.root}, which now holds ${moved.now}, so these are not the tokens of ${t.library} any more. Nothing was changed. To map them for the version the folder holds: --library ${lib.name}@${moved.now}` } };
    // a theme map may name the clients whose modes are in it (--client bank-a,bank-b); each becomes a client entry
    for (const c of (a.client ?? '').split(',').map((x) => x.trim()).filter((x) => x && x !== 'none')) h.reg.clients[c] ??= { name: title(c) };
    d.reasons.push(...themeNotes(d.theme.root));
    // one theme per folder and library version: a folder mapped for another version of the same library keeps that entry
    const otherVersion = (x) => nameOf(x.library) === nameOf(t.library) && x.library !== t.library;
    const here = h.reg.themes.find((x) => x.library === t.library && sameFolder(x.root, t.root));
    const rest = h.reg.themes.filter((x) => otherVersion(x) || (x.id !== t.id && !sameFolder(x.root, t.root)));
    t.id = a.id ?? here?.id ?? t.id;
    while (rest.some((x) => x.id === t.id)) t.id = `${t.id}-${verOf(t.library)}`;
    h.reg.themes = [...rest, t]; recorded = `theme ${t.id} (for ${t.library})`;
  }
  if (d.project) {
    const p = d.project; const sameBank = (x) => (x.client ?? null) === (p.client ?? null); const prev = h.reg.projects.find((x) => sameFolder(x.root, p.root) && sameBank(x) && JSON.stringify(x.folders.map((f) => f.path)) === JSON.stringify(p.folders.map((f) => f.path)));
    if (prev) { p.id = a.id ?? prev.id; p.name = a.name ?? prev.name; p.root = prev.root; } // the same folder by another spelling or a link: one project
    const clash = h.reg.projects.find((x) => x.id === p.id && (!sameFolder(x.root, p.root) || !sameBank(x)));
    if (clash) { d.refused = `project id "${p.id}" is already used by ${clash.root} (client ${clash.client ?? 'none'}). Pass --id with a unique name (product and client, for example) so this map does not replace that project. To change that project's client, unmap it first.`; return { detection: d }; }
    // a bare library name: no pin in the code, so the client, product and core layers decide. If none does and several versions are mapped, ask.
    if (!verOf(p.library)) {
      const probe = { ...h.reg, projects: [...h.reg.projects.filter((x) => x !== prev && x.id !== p.id), p] };
      const x = resolvePin(pinRegistry(probe), p.library, { project: p.id });
      if (!isPin(x)) { d.questions.push({ key: 'library', ask: `${x.why}. Which version does this project use? Answer with --library <name>@<version> (a project pin), or pin it for its client, product or the core default first.`, options: x.ambiguous }); return { detection: d }; }
    }
    h.reg.projects = [...h.reg.projects.filter((x) => x !== prev && x.id !== p.id), p];
    h.reg.products[p.product] ??= { name: title(p.product) };
    if (p.client) { const c = (h.reg.clients[p.client] ??= { name: title(p.client) }); c.products = [...new Set([...(c.products ?? []), p.product])].sort(); }
    { const x = pinOfProject(h.reg, p); recorded = `project ${p.id} (product ${p.product}, client ${p.client ?? 'none'}, ${isPin(x) ? `${x.key}, decided by the ${x.layer} layer` : p.library})`; }
  }
  const { refresh, refused } = await saveAndBuild(h, () => nothingFound(h, d, dir));
  return refused ? { detection: { ...d, refused } } : { detection: d, recorded, refresh };
}
