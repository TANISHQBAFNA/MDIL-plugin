// CSS/BEM reader: components are the root classes of a stylesheet library, with --modifier and __element classes,
// and optional showcase pages beside them. No folder names are assumed: what makes a class a component is how the CSS uses it.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { lineAt, newlineIndex } from './lines.mjs';

const skipped = (n) => n.startsWith('.') || n.startsWith('_') || /^(node_modules|dist|build|coverage)$/.test(n) || / \d+(\.\w+)?$/.test(n) || /\.min\.css$/.test(n);
const walk = (d) => (!existsSync(d) ? [] : readdirSync(d).sort().flatMap((n) => { const p = join(d, n); return skipped(n) ? [] : statSync(p).isDirectory() ? walk(p) : [p]; }));
/** A folder name that says its contents compose other components. A hint only: without it everything is an ingredient. */
const COMPOSITION = /(^|\/)(recipes|patterns|compositions|templates|organisms|molecules)(\/|$)/i;

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/i;
/** For each element with class \`cls\` in the page: how many of each other component sit inside it. */
function partsIn(page, cls, known) {
  const found = []; const open = [];
  for (const [, close, name, attrs, self] of page.replace(/<!--[\s\S]*?-->|<(script|style|pre)\b[\s\S]*?<\/\1>/g, '').matchAll(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^'">])*?)(\/?)>/g)) {
    if (close) { const i = open.map((o) => o.name).lastIndexOf(name); if (i >= 0) open.length = i; continue; }
    const classes = (/(?:^|\s)class\s*=\s*("[^"]*"|'[^']*')/.exec(attrs)?.[1].slice(1, -1) ?? '').split(/\s+/);
    const hosts = open.filter((o) => o.parts).map((o) => o.parts);
    for (const c of new Set(classes)) if (c !== cls && known.has(c)) for (const parts of hosts) parts.set(c, (parts.get(c) ?? 0) + 1);
    const parts = classes.includes(cls) ? new Map() : null; if (parts) found.push(parts);
    if (!self && !VOID.test(name)) open.push({ name, parts });
  }
  return found;
}
/** What a recipe is made of, as its showcase pages build it: a part in every example is fixed, else optional. */
function madeOfFrom(pages, cls, known) {
  const examples = pages.flatMap((p) => partsIn(p, cls, known));
  return [...new Set(examples.flatMap((e) => [...e.keys()]))].sort().map((id) => {
    const n = examples.map((e) => e.get(id) ?? 0); const min = Math.min(...n); const max = Math.max(...n);
    return { id, tag: id, kind: known.get(id), count: min === max ? String(min) : `${min}..n` };
  });
}

/**
 * Classes the stylesheets say are deprecated, with the comment that says so: "deprecated .x" (or "deprecated x--y") in any comment,
 * or a "Deprecated" comment on plain class rules: directly above them, or heading the file named after the class. A comment
 * set apart by a blank line is a note about its section, not about the next rule. "Deprecated .x on a .y" is true of that
 * pairing only, so it does not deprecate .x.
 */
function deprecationsIn(files, known) {
  const out = new Map();
  for (const file of files) {
    const css = readFileSync(file, 'utf8');
    for (const m of css.matchAll(/\/\*([\s\S]*?)\*\/(?=(?:(\s*)([^{};@/]*)\{)?)/g)) {
      const comment = m[1].trim(); const gap = m[2] ?? ''; const selectors = (m[3] ?? '').trim().split(',').map((s) => s.trim());
      const named = [...comment.matchAll(/deprecated\W{0,4}?(?:\.([a-zA-Z][\w-]*)|\b([a-zA-Z][\w-]*?(?:--|__)[\w-]+))(?![\w-]|\s+on\s)/gi)].map((x) => x[1] ?? x[2]);
      if (/^[\W_]*deprecated\b/i.test(comment) && selectors.every((s) => /^\.[\w-]+(::?[\w-]+)?$/.test(s))) {
        const below = selectors.map((s) => s.slice(1).split(':')[0]);
        const heads = !css.slice(0, m.index).replace(/\/\*[\s\S]*?\*\/|\s/g, '');
        named.push(...below.filter((cls) => !/\n[ \t\r]*\n/.test(gap) || (heads && cls === basename(file, '.css'))));
      }
      for (const cls of named) if (known.has(cls)) out.set(cls, comment.replace(/[=-]{3,}|^\s*\*+/gm, ' ').replace(/\s+/g, ' ').trim().slice(0, 160));
    }
  }
  return out;
}

/** Every class any stylesheet of the library defines, helpers, states and icons included: not components, but real. */
const classesIn = (files) => new Set(files.flatMap((f) => [...readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/([^{};]+)\{/g)].flatMap((m) => [...m[1].matchAll(/\.([a-zA-Z][\w-]*)/g)].map((c) => c[1]))));

export const cssSources = (root) => walk(root).filter((f) => /\.(css|html)$/.test(f));

/** A stylesheet that mainly defines the design tokens. */
const isTokenSheet = (f) => [...readFileSync(f, 'utf8').matchAll(/:root[^{]*\{([^}]*)\}/g)].reduce((n, m) => n + (m[1].match(/--[\w-]+\s*:/g)?.length ?? 0), 0) >= 20;

/** The token folder's other stylesheets style its documentation pages, not components: left out when components live elsewhere. */
function componentSheets(root, css) {
  const tokenDirs = new Set(css.filter(isTokenSheet).map(dirname).filter((d) => relative(root, d)));
  const rest = css.filter((f) => !tokenDirs.has(dirname(f)));
  return rest.some((f) => /\.[a-zA-Z][\w-]*(--|__)\w/.test(readFileSync(f, 'utf8'))) ? rest : css;
}

function scan(root) {
  const all = cssSources(root); const files = componentSheets(root, all.filter((f) => f.endsWith('.css')));
  const posix = (f) => relative(root, f).split(sep).join('/');
  const found = new Map(); const mods = new Map(); const owned = new Set(); const elements = new Map(); const known = new Set();
  for (const file of files) {
    // comments become spaces so positions (and line numbers) stay true
    const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
    const nl = newlineIndex(css); const folder = basename(dirname(file)); const stem = basename(file, '.css');
    for (const m of css.matchAll(/([^{};]+)\{/g)) {
      for (const c of m[1].matchAll(/\.([a-zA-Z][\w-]*)/g)) {
        const [base, mod] = c[1].split('--'); if (mod && !base.includes('__')) mods.set(base, (mods.get(base) ?? new Set()).add(mod));
        known.add(c[1]);
        if (!c[1].includes('__')) continue;
        owned.add(c[1].split('__')[0]);
        const host = c[1].split('__')[0].split('--')[0]; elements.set(host, (elements.get(host) ?? new Set()).add(c[1]));
      }
      for (const sel of m[1].split(',')) {
        // a component is the class a selector starts with
        const lead = /^\s*(?:[a-z][\w-]*)?\.([a-zA-Z][\w-]*)([\s\S]*)$/.exec(sel); if (!lead) continue;
        const cls = lead[1]; if (/__|--|^(is|has|ds)-|-(demo|specimen|catalog|lab|palettes|swatch(es)?)(-|$)/.test(cls)) continue;
        // defined where it is named: its own file or folder beats a composition that restyles it
        const score = (stem === cls || folder === cls ? 0 : cls.startsWith(folder) ? 1 : 2) * 10 + (COMPOSITION.test(posix(file)) ? 1 : 0);
        const at = m.index + m[1].indexOf(sel) + sel.length - sel.trimStart().length;
        const prev = found.get(cls); const alone = !lead[2].trim();
        if (!prev || score < prev.score || (score === prev.score && alone && !prev.alone)) found.set(cls, { score, alone, file, folder, stem, line: lineAt(nl, at) });
      }
    }
  }
  // a component has modifiers or elements, or a file or folder of its own. A plain class beside one (.dt-footer,
  // .toast-container) is a layout helper of that component, not a component
  const own = ([cls, x]) => mods.has(cls) || owned.has(cls) || x.folder === cls || x.stem === cls;
  const roots = [...found].filter(own).sort(([a], [b]) => a.localeCompare(b));
  return { all, files, roots, mods, owned, elements, known, posix };
}

/** How BEM-like a folder is: components with modifiers or elements, and in how many folders they are defined. */
export function cssShape(root) {
  const { roots, mods, owned } = scan(root);
  const bem = roots.filter(([c]) => mods.has(c) || owned.has(c));
  return { bem: bem.length, families: new Set(bem.map(([, x]) => dirname(x.file))).size };
}

export function cssLibrary(cfg) {
  const { all, files, roots, mods, elements, known: classes, posix } = scan(cfg.root);
  const deprecated = deprecationsIn(files, classes);
  const others = [...classesIn(all.filter((f) => f.endsWith('.css')))].filter((c) => !classes.has(c) || !roots.some(([root]) => root === c)).sort();
  const html = new Map(all.filter((f) => f.endsWith('.html')).map((f) => [f, readFileSync(f, 'utf8')]));
  const known = new Map(roots.map(([cls, x]) => [cls, COMPOSITION.test(posix(x.file)) ? 'recipe' : 'ingredient']));
  const tags = roots.map(([cls, x]) => {
    const css = readFileSync(x.file, 'utf8'); const dir = dirname(x.file);
    const page = html.get(join(dir, `${cls}.html`)) ?? html.get(join(dir, `${x.folder}.html`)) ?? html.get(join(dir, `${x.stem}.html`)) ?? '';
    const lead = (/class="[^"]*lead[^"]*">([\s\S]*?)<\/p>/.exec(page) ?? /<\/h1>\s*<p[^>]*>([\s\S]*?)<\/p>/.exec(page))?.[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const example = new RegExp(`<(\\w+)\\b[^>]*class="(?:[^"]*\\s)?${cls}(?:\\s[^"]*)?"[^>]*>[\\s\\S]{0,400}?</\\1>`).exec(page)?.[0];
    const options = [...(mods.get(cls) ?? [])].sort();
    return {
      ...(elements.has(cls) ? { elements: [...elements.get(cls)].sort() } : {}),
      // the name its source folder gives it, when that differs from the class ("data-table" holds .dt)
      ...(x.folder !== cls && dir !== cfg.root ? { folder: x.folder } : {}),
      ...(deprecated.has(cls) ? { deprecated: true } : {}),
      tag: cls, id: cls, kind: known.get(cls), fn: '', name: cls, rootClass: cls, builtOn: null,
      madeOf: known.get(cls) === 'recipe' ? madeOfFrom([...html].filter(([f]) => f.startsWith(dir + sep)).map(([, p]) => p), cls, known) : [],
      summary: lead ?? `.${cls} in ${posix(x.file)}.`,
      props: options.length ? [{ name: 'modifier', attr: 'modifier', property: 'modifier', kind: 'variant', options, type: options.map((o) => `'${o}'`).join(' | '), use: `class ${cls}--<value>` }] : [],
      family: posix(dir), source: `${posix(x.file)}:${x.line}`, code: { html: example ?? `<div class="${cls}"></div>` },
      tokens: [...new Set([...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((t) => t[1]))].sort(),
    };
  });
  return { lib: { tags, untagged: [], classes: others, ...(deprecated.size ? { deprecatedClasses: Object.fromEntries([...deprecated].sort(([a], [b]) => a.localeCompare(b))) } : {}) }, files: all };
}
