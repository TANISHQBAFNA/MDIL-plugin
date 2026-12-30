// Detection: what a folder is (a component library, a project that uses components, or a theme) and which adapter reads it.
// Everything comes from the files. When the files do not settle a question, it is returned as a question for the user.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve as resolvePath, sep } from 'node:path';

import { DEFINE } from './wc.mjs';
import { ADAPTERS, adapterOf } from './adapters.mjs';
import { cssShape } from './css.mjs';
import { copySkips, copyWarnings, findCopies } from './copies.mjs';
import { themeFiles } from './theme.mjs';
import { inside, sameFolder } from './paths.mjs';
import { projectFiles } from './web.mjs';
import { lineAt, newlineIndex } from './lines.mjs';
import { cmpVer, keyOf, nameOf, satisfies, verOf } from './semver.mjs';
import { lockedVersion } from './lockfiles.mjs';

/** library: a pinned key (name@version) when the project itself fixes a version; a bare library name when a client, product or the core default decides. */

const IGNORE = new Set(['node_modules', 'dist', 'build', 'coverage', '.git']);
/** Finder copy: "index 2.html" beside "index.html". Skip the copy when the original sibling exists. */
export const numberedDup = (dir, name) => { const m = /^(.*) \d+(\.[^./]+)?$/.exec(name); return Boolean(m && existsSync(join(dir, m[1] + (m[2] ?? '')))); };
const walk = (d        , depth = 8)           => (depth < 0 ? [] : readdirSync(d).sort().flatMap((n) => { const p = join(d, n); return n.startsWith('.') || IGNORE.has(n) || numberedDup(d, n) ? [] : statSync(p).isDirectory() ? walk(p, depth - 1) : [p]; }));
const rel = (root        , f        ) => relative(root, f).split(sep).join('/');
const slug = (s        ) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const pkg = (dir        ) => (existsSync(join(dir, 'package.json')) ? JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) : null);
export const DEFAULT_SKIP = ['(^|/)\\._', '(^|/)(tools|scripts|screenshots|__tests__|tests?|fixtures)/', '\\.(test|spec|stories)\\.'];
const isPageHtml = (f) => { try { const h = readFileSync(f, 'utf8').slice(0, 240).toLowerCase(); return h.includes('<html') || h.includes('<!doctype'); } catch { return false; } };
function themeFolder(dir        , files          )          {
  // helper scripts (icon-map.js, a theme loader) are not component use; other script files still mean a project
  const helper = (f) => /\.figma\.js$/.test(f) || /(^|\/)icon-map\.js$/.test(f) || !/\.render\s*\(|<[a-z][\w]*-[\w-]+/.test(readFileSync(f, 'utf8'));
  const code = files.filter((f) => /\.(m?js|tsx?|jsx)$/.test(f) && !helper(f));
  const css = files.filter((f) => f.endsWith('.css'));
  const mode = /(?:\[data-[\w-]+="[^"]*"\]|:root\[data-[\w-]+="[^"]*"\]|:is\([\s\S]*?\[data-[\w-]+="[^"]*"\][\s\S]*?\))\s*\{[^}]*--[\w-]+\s*:/;
  return !code.length && (css.some((f) => mode.test(readFileSync(f, 'utf8'))) || (!files.some((f) => f.endsWith('.html')) && themeFiles(dir).some((f) => /\.tokens(\.json)?$/.test(f))));
}

/** Folders and screens of a project folder, from its layout. */
function layout(dir        , files          , copies)                                                                             {
  const notes           = []; const skip = [...DEFAULT_SKIP];
  const isCopy = (path) => copies.some((c) => !c.differs.length && (path === c.path || path.startsWith(`${c.path}/`)));
  for (const c of copies.filter((x) => !x.differs.length)) notes.push(`${c.path}/: a copy of ${c.key} (files match), not product screens`);
  notes.push(...copyWarnings(copies));
  const hasIndex = (d        ) => existsSync(join(d, 'index.html'));
  const subdirs = (d        ) => readdirSync(d).sort().filter((n) => !n.startsWith('.') && !IGNORE.has(n) && !numberedDup(d, n) && statSync(join(d, n)).isDirectory());
  const own = files.map((f) => rel(dir, f));
  const pageHtml = (paths) => paths.filter((f) => f.endsWith('.html') && isPageHtml(join(dir, f)));
  // plain HTML pages side by side (client screens/, a features/<area>/ folder with index.html plus sibling pages)
  const rootPages = pageHtml(own.filter((f) => !f.includes('/')));
  if (rootPages.length >= 2 && !subdirs(dir).some((n) => hasIndex(join(dir, n)))) {
    notes.push(`${basename(dir)}/: each HTML file is a screen`);
    return { root: dir, folders: [{ id: basename(dir), path: '', screens: 'html' }], skip, notes };
  }
  // one screen on its own (an index.html, no sub-screens): the parent folder is the root
  // (pages in sub-folders make it a whole app, not one screen)
  if (hasIndex(dir) && !subdirs(dir).some((n) => hasIndex(join(dir, n))) && !pageHtml(own.filter((f) => f.includes('/') && !isCopy(f))).length) {
    notes.push(`${basename(dir)}/index.html with no sub-screens: one screen`);
    return { root: dirname(dir), folders: [{ id: basename(dir), path: basename(dir), screens: 'self' }], skip, notes };
  }
  const folders                 = [];
  const top = subdirs(dir).filter((n) => !/^(tools|scripts|screenshots|tests?|__tests__|fixtures)$/.test(n) && !isCopy(n));
  for (const n of top) {
    const d = join(dir, n); const subs = subdirs(d);
    const inside = own.filter((f) => f.startsWith(`${n}/`) && !isCopy(f));
    if (!inside.length) continue;
    const screenSubs = subs.filter((x) => hasIndex(join(d, x)));
    const pages = pageHtml(inside);
    const nestedPages = pages.filter((f) => f.split('/').length > 2);
    const sideBySide = pages.filter((f) => f.split('/').length === 2);
    if (sideBySide.length >= 2 || (nestedPages.length >= 2 && screenSubs.some((x) => pageHtml(own.filter((f) => f.startsWith(`${n}/${x}/`))).length >= 2))) {
      folders.push({ id: n, path: n, screens: 'html' });
      notes.push(`${n}/: each HTML file is a screen`);
    } else if (screenSubs.length) {
      folders.push({ id: n, path: n, screens: 'subdirs', ...(subs.length > screenSubs.length ? { shared: subs.filter((x) => !screenSubs.includes(x)) } : {}) });
      notes.push(`${n}/: ${screenSubs.length} sub-folders with index.html are screens${subs.length > screenSubs.length ? `; ${((xs) => `${xs.join(', ')} ${xs.length === 1 ? 'holds' : 'hold'} shared modules`)(subs.filter((x) => !screenSubs.includes(x)))}` : ''}`);
    } else if (inside.some((f) => /\.(tsx|jsx)$/.test(f))) {
      for (const sub of [...new Set(inside.filter((f) => /\.(tsx|jsx)$/.test(f)).map((f) => f.slice(0, f.lastIndexOf('/'))))].sort()) { folders.push({ id: sub.replace(/^src\//, ''), path: sub, screens: 'files' }); notes.push(`${sub}/: each .tsx/.jsx file is a screen`); }
    } else { folders.push({ id: n, path: n, screens: 'none' }); notes.push(`${n}/: shared modules, no screens`); }
  }
  // a folder whose screens are copies of another folder's screens (same sub-folder names, identical files)
  for (const f of folders.filter((x) => x.screens === 'subdirs')) {
    for (const g of folders.filter((x) => x !== f && x.screens === 'subdirs' && !x.copyOf)) {
      const fs = subdirs(join(dir, f.path)).filter((x) => hasIndex(join(dir, f.path, x)));
      const same = fs.filter((x) => existsSync(join(dir, g.path, x)) && readdirSync(join(dir, f.path, x)).filter((file) => !file.startsWith('.')).some((file) => existsSync(join(dir, g.path, x, file)) && statSync(join(dir, f.path, x, file)).isFile() && readFileSync(join(dir, f.path, x, file)).equals(readFileSync(join(dir, g.path, x, file)))));
      if (fs.length && same.length === fs.length && !f.copyOf) {
        const also = readdirSync(join(dir, f.path)).sort().filter((x) => !x.startsWith('.') && /\.m?js$/.test(x) && statSync(join(dir, f.path, x)).isFile());
        f.copyOf = g.id; if (also.length) f.alsoLoads = also;
        skip.push(`^${f.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/(?!(${also.map((x) => x.replace('.', '\\.')).join('|')})$)`);
        notes.push(`${f.path}/: its screens are copies of ${g.path}/ (same sub-folders, identical files); it also loads ${also.join(', ') || 'nothing else'}`);
      }
    }
  }
  return { root: dir, folders, skip, notes };
}

/** Tag-building helpers in the code: const NAME = (tag, props, extra, inner) => `<prefix${tag}...` */
function helpers(root        , files          , prefix        )                                            {
  const out              = []; const notes           = [];
  for (const f of files.filter((x) => /\.m?[jt]s$/.test(x))) {
    const code = readFileSync(f, 'utf8'); const nl = newlineIndex(code);
    for (const m of code.matchAll(/const\s+([A-Za-z_]\w*)\s*=\s*\(([^)]*)\)\s*=>\s*`<([\w-]*)\$\{(\w+)\}/g)) {
      const params = m[2].split(',').map((x) => x.trim().split(/\s*=/)[0]).filter(Boolean);
      if (m[3] !== prefix || params[0] !== m[4] || out.some((h) => h.name === m[1])) continue;
      out.push({ name: m[1], tagPrefix: prefix, propsArg: 1, ...(params.length > 2 ? { extraArg: 2 } : {}), ...(params.length > 3 ? { contentArg: 3 } : {}) });
      notes.push(`${rel(root, f)}:${lineAt(nl, m.index)}: ${m[1]}(${params.join(', ')}) builds <${prefix}…> tags`);
    }
  }
  return { helpers: out, notes };
}

/** Copies of the library outside the project that its code loads by a relative path, with the version each declares. */
function loadedCopies(dir, files, name) {
  const found = new Map();
  for (const f of files.filter((x) => /\.(html|m?js|tsx?|jsx)$/.test(x))) {
    for (const m of readFileSync(f, 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\bsrc=|\bhref=)["']((?:\.\.\/)+[^"'?#\s]*)/g)) {
      // the nearest package.json above the file that is loaded
      for (let d = resolvePath(dirname(f), m[1]); d !== dirname(d) && !inside(dir, d); d = dirname(d)) {
        let q; try { q = pkg(d); } catch { break; }
        if (!q) continue;
        if (q.name === name && q.version) found.set(d, { name, version: String(q.version), from: rel(dir, d) });
        break;
      }
    }
  }
  return [...found.values()].sort((a, b) => a.from.localeCompare(b.from));
}

/** The library version a project's code says it uses: lockfile, package.json dependency, an import path, a copied library folder, or a REFERENCE.md header. */

export function pinFromCode(dir        , files          , text        , name        , mapped          )                                              {
  const pick = (spec        , how        )                                       => {
    const exact = mapped.find((v) => v === spec.replace(/^[v=]/, ''));
    const m = exact ?? [...mapped].sort((a, b) => cmpVer(b, a)).find((v) => satisfies(v, spec));
    return { found: { version: m ?? spec.replace(/^[\^~>=<v]+/, ''), how }, ...(m ? { mapped: m } : {}) };
  };
  const esc = name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  const rel = (f        ) => relative(dir, f).split(sep).join('/');
  const p = pkg(dir);
  const spec = p?.dependencies?.[name] ?? p?.devDependencies?.[name] ?? p?.peerDependencies?.[name];
  // 1. lockfiles
  const locked = lockedVersion(dir, name, spec);
  if (locked) return pick(locked.version, `${locked.file}: ${name} ${locked.version}`);
  // 2. package.json dependency
  if (typeof spec === 'string') {
    const fileSpec = /^(?:file|link|portal):(.+)$/.exec(spec);
    if (fileSpec) { const q = pkg(resolvePath(dir, fileSpec[1])); if (q?.version) return pick(String(q.version), `package.json ${name} ${spec} → that folder's package.json ${q.version}`); }
    else if (!/^(workspace|npm|git|github|https?):/.test(spec)) return pick(spec, `package.json dependency ${name} ${spec}`);
  }
  // 3. an import path or URL that names the version: core-ds@26.1.2/...
  const imp = [...new Set([...text.matchAll(new RegExp(`${esc}@(\\d+(?:\\.\\d+)+)`, 'g'))].map((m) => m[1]))].sort(cmpVer);
  if (imp.length) return pick(imp[imp.length - 1], `import path ${name}@${imp[imp.length - 1]}${imp.length > 1 ? ` (also ${imp.slice(0, -1).join(', ')}; the newest is taken)` : ''}`);
  // 4. a copied library folder inside the project
  const copies = [...files.filter((f) => f.endsWith('/package.json')), join(dir, 'node_modules', name, 'package.json')].filter((f) => existsSync(f) && f !== join(dir, 'package.json'));
  for (const f of copies) { try { const q = JSON.parse(readFileSync(f, 'utf8')); if (q.name === name && q.version) return pick(String(q.version), `copied ${name} folder (${rel(f)}) declares ${q.version}`); } catch { /* skip */ } }
  // 5. a generated REFERENCE.md that states its version
  for (const f of files.filter((x) => /(^|\/)REFERENCE\.md$/.test(x))) {
    const head = readFileSync(f, 'utf8').split('\n').slice(0, 12).join('\n'); const m = /(?:^#.*\bv?|\bversion:?\s*v?)(\d+\.\d+(?:\.\d+)?)/im.exec(head);
    if (m) return pick(m[1], `REFERENCE.md (${rel(f)}) states version ${m[1]}`);
  }
  // 6. a VERSION file (VERSION, core_VERSION, ...) at the project root or one folder down
  for (const f of files.filter((x) => /(^|\/)([A-Z]+_)?VERSION$/.test(x) && rel(x).split('/').length <= 2)) {
    const v = readFileSync(f, 'utf8').trim().split('\n')[0]; if (/^\d+(\.\d+)+/.test(v)) return pick(v, `${rel(f)} states version ${v}`);
  }
  return { found: null };
}

/**
 * Files in a project that define a mapped library's tags: a copy of the library, whose own markup would be counted as use of it.
 * Only files the mapper would read are looked at, so synced copies under _shared/…ds/, core-ds/, tests and generated bundles are fine.
 */
function tagCopies(dir, files, known) {
  const owner = new Map(known.flatMap((k) => (k.tags ?? []).map((t) => [t, k.name])));
  if (!owner.size) return [];
  const copied = findCopies(dir, known).map((c) => `${c.path}/`);
  const listed = new Set(files.map((f) => rel(dir, f)).filter((f) => !copied.some((c) => f.startsWith(c))));
  const names = [...new Set(owner.values())];
  const read = names.map((library) => new Set(projectFiles({ folders: [{ path: '' }], skip: DEFAULT_SKIP, include: '\\.(m?js|tsx?)$', library }, dir).kept));
  const out = [];
  for (const f of [...read[0]].filter((x) => listed.has(x) && read.every((r) => r.has(x)))) {
    const file = join(dir, f);
    const tag = [...readFileSync(file, 'utf8').matchAll(DEFINE)].map((m) => m[1]).find((t) => owner.has(t));
    if (!tag) continue;
    // report the package the file belongs to, else the folder of the project it sits in
    let path = dirname(file); while (path !== dir && !existsSync(join(path, 'package.json'))) path = dirname(path);
    if (path === dir) path = f.includes('/') ? join(dir, f.split('/')[0]) : file;
    out.push({ path, file, tag, name: owner.get(tag) });
  }
  return out;
}

/** Code that already belongs to a layer of its own: a library (registered, or found by its files) or another registered project. */

/**
 * A project is the layer above its library. Its folder must not contain the library's own code (or another project's), or the same component would be read
 * twice, once as library code and once as "use". Returns the explanation when it does, so the folder is mapped piece by piece instead.
 */
export function layerOverlap(dir        , files          , known                , others                                )                {
  const owners          = [];
  for (const k of known) {
    if (inside(dir, k.root) || inside(k.root, dir)) owners.push({ path: k.root, what: `library ${k.key}`, by: 'registered' });
    if (k.dsRoot && (inside(dir, k.dsRoot) || inside(k.dsRoot, dir))) owners.push({ path: k.dsRoot, what: `design-system code of library ${k.key}`, by: 'registered' });
  }
  for (const o of others) if (!sameFolder(o.root, dir) && (inside(dir, o.root) || inside(o.root, dir))) owners.push({ path: o.root, what: `project ${o.id}`, by: 'registered' });
  // libraries found in the folder by their files, not registered yet (a copy of a mapped one is handled by the copy check)
  const copied = findCopies(dir, known).map((c) => join(dir, c.path));
  for (const f of files) {
    const sub = f.endsWith('/playground/specs.json') || f.endsWith('/playground/playground-data.js') ? dirname(dirname(f)) : /\/(package|custom-elements)\.json$/.test(f) ? dirname(f) : '';
    if (!sub || sub === dir || copied.some((c) => inside(c, sub)) || owners.some((o) => inside(o.path, sub))) continue;
    // web components are matched by the tags they define, below; stylesheets by the copy check
    const lib = ['core-ds', 'cem', 'react'].map((id) => adapterOf(id).detect(sub, {})).find(Boolean);
    if (lib) { owners.push({ path: sub, what: `library ${lib.name}@${lib.version}`, by: 'found in the files' }); if (lib.dsRoot) owners.push({ path: lib.dsRoot, what: `design-system code of library ${lib.name}@${lib.version}`, by: 'found in the files' }); }
  }
  for (const c of tagCopies(dir, files, known)) if (!owners.some((o) => inside(o.path, c.file))) owners.push({ path: c.path, what: `code of library ${c.name} (${rel(dir, c.file)} defines <${c.tag}>)`, by: 'found in the files' });
  const hit = owners.filter((o, i) => owners.findIndex((x) => x.path === o.path) === i).filter((o) => inside(dir, o.path) || inside(o.path, dir)).sort((a, b) => a.path.localeCompare(b.path));
  if (!hit.length) return null;
  const kids = readdirSync(dir).sort().filter((n) => !n.startsWith('.') && !IGNORE.has(n) && statSync(join(dir, n)).isDirectory());
  const part = (n        ) => hit.find((o) => inside(join(dir, n), o.path) || inside(o.path, join(dir, n)));
  return [
    `${dir} holds code that belongs to a layer of its own, so it is not mapped as one project:`,
    ...hit.map((o) => `- ${o.what}: ${o.path} (${o.by})`),
    '',
    'A library is the base layer. A project is the layer above it and only records how its screens use the library; it must not contain the library\'s code, or every component would be read twice (once as library code, once as a use) and the usage counts would double.',
    'Map the pieces one at a time, base layer first:',
    '1. the library folder (mdil map <library folder>);',
    '2. its tokens folder, if it has one, as a theme (mdil map <tokens folder> --kind theme);',
    ...kids.filter((n) => !part(n)).map((n, i) => `${i + 3}. ${n}/, if it holds product screens, as a project of its own (mdil map ${join(dir, n)} --kind project --product <id> --client none --library <library name>).`),
    ...(kids.filter((n) => !part(n)).length ? [] : ['3. each product folder inside it as a project of its own (mdil map <folder> --kind project --product <id> --client none).']),
    ...(kids.some((n) => part(n)) ? ['', `Already part of a library, not a project: ${kids.filter((n) => part(n)).map((n) => `${n}/`).join(', ')}.`] : []),
  ].join('\n');
}

export function detect(dirIn        , known                , products          , clients          , a          = {}, others                                 = [])            {
  const dir = dirIn.replace(/\/+$/, '');
  const files = walk(dir);
  const reasons           = []; const questions             = [];
  const structural = a.kind && a.kind !== 'library' ? null : ADAPTERS.filter((x) => x.id !== 'css').reduce((hit, x) => hit ?? x.detect(dir, a), null);
  if (structural) { reasons.push(...structural.detected); return { kind: 'library', reasons, questions, library: structural }; }
  const text = files.filter((f) => /\.(html|m?js|tsx?|jsx)$/.test(f)).map((f) => readFileSync(f, 'utf8')).join('\n');
  const p = pkg(dir);
  // tokens beside a few styled classes are still a theme; stylesheets spread over component folders are a library
  const theme = a.kind === 'theme' || (!a.kind && themeFolder(dir, files) && cssShape(dir).families < 3);
  // naming a product or client says this is a project
  if (!theme && (a.kind === 'library' || (!a.kind && !a.product && a.client === undefined))) {
    const css = adapterOf('css').detect(dir, a);
    const copy = css && !a.name && !a.version ? findCopies(dirname(dir), known.filter((k) => k.adapter === 'css')).find((c) => !c.differs.length && c.path === basename(dir)) : null;
    if (copy) return { kind: 'library', reasons: [`its files match ${copy.key}`], questions, refused: `${dir} is a copy of ${copy.key}, not the library source. Map the real library folder, or give this one its own --name or --version.`, library: css };
    // a project that uses a mapped library may style BEM classes of its own; a folder holding copies of its own files is a container, not one library
    const usesKnown = findCopies(dir, known).length > 0 || ADAPTERS.some((x) => { const ks = known.filter((k) => k.adapter === x.id); return ks.length && x.count(ks, text, p) > 0; });
    const sheets = files.filter((f) => f.endsWith('.css')).map((f) => readFileSync(f, 'utf8')).filter(Boolean);
    if (css && (a.kind === 'library' || a.name || (!usesKnown && new Set(sheets).size === sheets.length))) { reasons.push(...css.detected); return { kind: 'library', reasons, questions, library: css }; }
  }
  if (theme) {
    reasons.push(themeFolder(dir, files) ? 'custom properties in [data-…] modes, or design-token JSON, and no component scripts: a theme (tokens)' : 'taken as a theme because of --kind theme');
    // the tokens sit inside a mapped library's design-system folder: that library version is the one they belong to
    const within = known.filter((k) => k.dsRoot && inside(k.dsRoot, dir));
    // stored as a full name@version key: a bare name or an unmapped version would leave the tokens out of every page
    const asked = a.library ? known.filter((k) => k.key === a.library || k.name === a.library) : within.length === 1 ? within : known;
    const libKey = asked.length === 1 ? asked[0].key : undefined;
    if (!libKey) questions.push({ key: 'library', ask: a.library && !asked.length ? `${a.library} is not mapped. Which mapped library are these tokens for?` : 'Which library are these tokens for?', options: (asked.length ? asked : known).map((k) => k.key) });
    return { kind: 'theme', reasons, questions, ...(libKey ? { theme: { id: a.id ?? slug(`${basename(dirname(dir))}-${basename(dir)}`), adapter: 'css-tokens', root: dir, library: libKey, detected: reasons } } : {}) };
  }
  // a project is the layer above a library: refuse a folder that contains library code (or another project)
  { const why = layerOverlap(dir, files, known, others); if (why) return { kind: null, reasons: [...reasons, 'the folder contains code that belongs to another layer'], questions: [], refused: why }; }
  // a project: which registered library does the code use?
  const names = [...new Set(known.map((k) => k.name))].sort();
  const hits = names.map((name) => { const ks = known.filter((k) => k.name === name); const k0 = ks[0];
    const n = adapterOf(k0.adapter).count(ks, text, p);
    return { name, ks, n }; }).filter((x) => x.n > 0);
  if (!hits.length && !a.library) {
    if (!a.kind) questions.push({ key: 'kind', ask: 'What is this folder?', options: ['library', 'project', 'theme'] });
    if (!known.length) reasons.push('no library is mapped yet: map the component library first');
    else reasons.push(`no code here uses a mapped library (${[...new Set(known.map((k) => k.name))].join(', ')})`);
    return { kind: a.kind ?? null, reasons, questions };
  }
  const libName = a.library ? nameOf(a.library) : hits.length === 1 ? hits[0].name : undefined;
  for (const h of hits) { const unit = adapterOf(h.ks[0].adapter).unit; reasons.push(`uses ${h.name} ${unit === 'imports' ? '(imports it)' : `(${h.n} of its ${unit} appear)`}`); }
  if (!libName) questions.push({ key: 'library', ask: 'The code uses more than one mapped library. Which one does this project build on?', options: hits.map((h) => h.name) });
  if (!a.product) questions.push({ key: 'product', ask: 'Which product is this project part of?', options: products });
  if (a.client === undefined) questions.push({ key: 'client', ask: 'Which client is this project delivered for? Answer "none" if it is not for one client.', options: [...clients, 'none'] });
  // the version: an answer, else the code, else left to the layers (client, product, core default)
  let libKey                    ; let pinBy                    ;
  const mappedVers = known.filter((k) => k.name === libName).map((k) => k.version);
  if (verOf(a.library ?? '') && libName) { libKey = a.library; pinBy = 'project pin given by the user'; if (!known.some((k) => k.key === libKey)) questions.push({ key: 'library', ask: `${libKey} is not mapped. Which mapped version should this project pin?`, options: known.filter((k) => k.name === libName).map((k) => k.key) }); }
  else if (libName) {
    const ev = pinFromCode(dir, files, text, libName, mappedVers);
    if (ev.found && ev.mapped) { libKey = keyOf(libName, ev.mapped); pinBy = `project pin, from the code: ${ev.found.how}`; reasons.push(`version from the code: ${ev.found.how} → ${libKey}`); }
    else if (ev.found) { reasons.push(`the code says ${libName} ${ev.found.version} (${ev.found.how}), which is not mapped`); questions.push({ key: 'library', ask: `The code says ${libName} ${ev.found.version}, which is not mapped. Map that version first, or choose a mapped version for this project.`, options: known.filter((k) => k.name === libName).map((k) => k.key) }); }
    else { libKey = libName; reasons.push(`no version in the code: the client pin, then the product pin, then the core default of ${libName} decides`); }
  }
  const loads = libName ? loadedCopies(dir, files, libName) : [];
  for (const x of loads) reasons.push(`the code loads ${x.name} ${x.version} from ${x.from}/`);
  const known1 = known.find((k) => k.key === libKey) ?? known.find((k) => k.name === libName);
  const lay = layout(dir, files, findCopies(dir, known.filter((k) => k.name === libName)));
  const adapter = known1?.adapter ?? 'wc';
  const h = adapter !== 'react' && known1 ? helpers(lay.root, lay.folders.flatMap((f) => walk(join(lay.root, f.path))), known1.prefix) : { helpers: [], notes: [] };
  reasons.push(...lay.notes, ...h.notes);
  const id = a.id ?? slug(basename(dir));
  return { kind: 'project', reasons, questions, ...(libKey ? { project: { id, name: a.name ?? basename(dir), root: lay.root, library: libKey, ...(pinBy ? { pinBy } : {}), adapter, product: a.product ?? '', client: a.client && a.client !== 'none' ? a.client : null, ...(loads.length ? { loads } : {}), folders: lay.folders, skip: lay.skip, ...(adapter === 'react' ? { include: '\\.(tsx|jsx)$' } : {}), ...(h.helpers.length ? { helpers: h.helpers } : {}), detected: reasons } } : {}) };
}
