// The one place a kind of component library is defined. Each adapter has:
//   detect(dir, answers)  → the library's config, or null. Decided from the files' structure and standards, never from folder names.
//   readLibrary(cfg)      → { lib, reference? }: the components, in the shape web, wiki and queries share.
//   readUsage(input)      → a ProtoMap: where a project uses them.
//   sources(cfg)          → the files whose change makes the library stale, and that identify a bundled copy of it.
//   count(libs, text, pkg)→ how many of this library's components a project's text uses (to tell which library it builds on).
// To support another framework (Vue, Angular ...), add one object with these five to ADAPTERS (or call register()).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { cemLibrary, manifestOf } from './cem.mjs';
import { cssLibrary, cssShape, cssSources } from './css.mjs';
import { mapReactUsage, reactLibrary } from './react.mjs';
import { isWcLibrary, wcLibrary } from './wc.mjs';
import { mapPrototype } from './protoMap.mjs';
import { buildTagMap } from './tagMap.mjs';
import { readPlacement } from './placement.mjs';

const pkg = (dir) => (existsSync(join(dir, 'package.json')) ? JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) : null);
const walk = (d) => (!existsSync(d) ? [] : readdirSync(d).sort().flatMap((n) => { const p = join(d, n); return n.startsWith('.') || n === 'node_modules' ? [] : statSync(p).isDirectory() ? walk(p) : [p]; }));
const named = (dir, a) => { const p = pkg(dir); return { name: a.name ?? p?.name ?? basename(dir), version: a.version ?? p?.version ?? '1.0.0' }; };
const byTag = (libs, text) => [...new Set(libs.flatMap((k) => k.tags.map((t, i) => [t, k.fns?.[i]]).filter(([t, fn]) => text.includes(`<${t}`) || (fn && text.includes(`${fn}.render(`))).map(([t]) => t)))].length;
const tags = { readUsage: mapPrototype, count: byTag, unit: 'tags' };

/** Preset: a core-ds library, which ships generated specs beside its element table. */
const coreDs = {
  id: 'core-ds', label: 'core-ds web components', ...tags,
  detect(dir, a) {
    const specs = ['playground/specs.json', 'playground/playground-data.js'].map((f) => join(dir, f)).find(existsSync);
    const items = ['items.ts', 'items.js'].map((f) => join(dir, 'src/elements', f)).find(existsSync);
    if (!specs || !items) return null;
    // the design-system folder with the render() code, catalog and tokens sits inside the library, or beside it
    const parent = dirname(dir);
    const ds = existsSync(join(dir, 'ds/catalog.json')) ? join(dir, 'ds') : readdirSync(parent).sort().map((n) => join(parent, n)).find((p) => p !== dir && statSync(p).isDirectory() && existsSync(join(p, 'catalog.json')));
    const reference = ['REFERENCE.md', 'docs/REFERENCE.md'].map((f) => join(dir, f)).find(existsSync);
    const p = pkg(dir) ?? {};
    return { adapter: 'core-ds', root: dir, name: a.name ?? p.name ?? basename(dir), version: a.version ?? p.version ?? '0.0.0', specs, items, ...(ds ? { catalog: join(ds, 'catalog.json'), dsRoot: ds } : {}), ...(reference ? { reference } : {}), ...(p.name ? { package: join(dir, 'package.json') } : {}),
      detected: [`${basename(specs)} and src/elements/${basename(items)}: a core-ds web-component library`, ...(ds ? [`design-system code beside it: ${basename(ds)}/catalog.json`] : [])] };
  },
  async readLibrary(l) {
    const items = (await import(pathToFileURL(l.items).href)).ITEMS;
    const itemChild = Object.fromEntries(Object.entries(items).filter(([, v]) => v.child && v.child !== '*').map(([k, v]) => [k, v.child]));
    const lib = buildTagMap({ specsFile: l.specs, catalogFile: l.catalog, dsRoot: l.dsRoot, itemChild });
    const placement = await readPlacement(l.items, l.specs, l.reference, lib.tokens?.prefix);
    for (const t of lib.tags) if (placement.tags[t.tag]) t.placement = placement.tags[t.tag];
    return { lib, reference: l.reference ? readFileSync(l.reference, 'utf8') : '' };
  },
  sources(l) {
    const nested = l.items ? join(dirname(l.items), 'nested.ts') : '';
    return [...new Set([l.specs, l.catalog, l.items, l.reference, l.package, ...(l.dsRoot ? walk(l.dsRoot).filter((f) => /\.(js|css|json)$/.test(f)) : []), ...(nested && existsSync(nested) ? [nested] : [])].filter(Boolean))].sort();
  },
};

const cem = {
  id: 'cem', label: 'web components from a Custom Elements Manifest', ...tags,
  detect(dir, a) {
    const manifest = manifestOf(dir);
    return manifest ? { adapter: 'cem', root: dir, ...named(dir, a), manifest, detected: [`${basename(manifest)}: a Custom Elements Manifest`] } : null;
  },
  readLibrary: cemLibrary,
  sources: (l) => [l.manifest],
};

const wc = {
  id: 'wc', label: 'TypeScript web components', ...tags,
  detect(dir, a) {
    if (!isWcLibrary(dir)) return null;
    return { adapter: 'wc', root: dir, ...named(dir, a), srcDir: 'src', ...(pkg(dir) ? { package: join(dir, 'package.json') } : {}), detected: ["src/ holds TypeScript custom elements (observedAttributes + define('x-y', Class)): a web-component design system"] };
  },
  readLibrary: (l) => wcLibrary({ root: l.root, name: l.name, version: l.version, srcDir: l.srcDir }),
  sources: (l) => walk(join(l.root, l.srcDir ?? 'src')).filter((f) => /\.(tsx?|css)$/.test(f)).sort(),
};

const react = {
  id: 'react', label: 'React components', unit: 'imports',
  detect(dir, a) {
    if (!pkg(dir)?.peerDependencies?.react) return null;
    return { adapter: 'react', root: dir, ...named(dir, a), srcDir: existsSync(join(dir, 'src')) ? 'src' : '.', package: join(dir, 'package.json'), detected: ['package.json lists react as a peer dependency: a React component library'] };
  },
  readLibrary: (l) => reactLibrary({ root: l.root, name: l.name, version: l.version, srcDir: l.srcDir }),
  readUsage: (input) => mapReactUsage({ library: input.library, libraryName: input.libraryName, root: input.root, files: input.files, screenOf: input.screenOf }),
  sources: (l) => [...walk(join(l.root, l.srcDir ?? 'src')).filter((f) => /\.(tsx?|jsx?)$/.test(f)), ...(l.package ? [l.package] : [])].sort(),
  count: (libs, text, p) => (p?.dependencies?.[libs[0].name] || p?.devDependencies?.[libs[0].name] || new RegExp(`from ['"]${libs[0].name}['"]`).test(text) ? 1 : 0),
};

// last: any stylesheet can look like this, so every structural reader gets the folder first
const css = {
  id: 'css', label: 'CSS classes', unit: 'classes',
  detect(dir, a) {
    if (cssShape(dir).bem < 2) return null;
    return { adapter: 'css', root: dir, dsRoot: dir, ...named(dir, a), detected: ['stylesheets define BEM classes (root, --modifier, __element): a CSS-class design system'] };
  },
  readLibrary: (l) => cssLibrary({ root: l.root }),
  // class names are the components, so an element such as <header> or <input> is never one by its name
  readUsage: (input) => mapPrototype({ ...input, classOnly: true }),
  sources: (l) => cssSources(l.root),
  count: (libs, text) => [...new Set(libs.flatMap((k) => k.tags))].filter((t) => new RegExp(`class=["'](?:[^"']*\\s)?${t}(?![\\w-])`).test(text)).length,
};

export const ADAPTERS = [coreDs, cem, wc, react, css];
export const register = (adapter) => ADAPTERS.splice(-1, 0, adapter);
export const adapterOf = (id) => {
  const a = ADAPTERS.find((x) => x.id === id);
  if (!a) throw new Error(`no adapter "${id}" (adapters: ${ADAPTERS.map((x) => x.id).join(', ')})`);
  return a;
};
