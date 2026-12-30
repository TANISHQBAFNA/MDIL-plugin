// React/TSX adapter: components from a library's exports and props types; usage from JSX in a project.
// Same shapes as the core-ds path (Library, ProtoMap), so the web, the wiki and the queries are shared.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, sep } from 'node:path';
import { summarise } from './protoMap.mjs';
import { lineAt, newlineIndex } from './lines.mjs';
import { skipQuoted } from './js-scan.mjs';

const walk = (d        )           => readdirSync(d).sort().flatMap((n) => { const p = join(d, n); return n.startsWith('.') || n === 'node_modules' || n === 'dist' ? [] : statSync(p).isDirectory() ? walk(p) : [p]; });
const SRC = /\.(tsx|jsx|ts|js)$/;
/** Skip a balanced {...} starting at i (code[i] === '{'); strings and template literals are skipped whole. */
function skipBraces(code        , i        )         {
  let d = 0;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') { const q = c; i++; while (i < code.length && code[i] !== q) { if (code[i] === '\\') i++; i++; } continue; }
    if (c === '{') d++; else if (c === '}' && --d === 0) return i + 1;
  }
  return code.length;
}

/** Attributes of a JSX open tag starting after its name; returns attrs, end index and whether it self-closes. */
function readAttrs(code        , i        )                                                        {
  const attrs            = [];
  while (i < code.length) {
    while (/\s/.test(code[i])) i++;
    if (code[i] === '/' && code[i + 1] === '>') return { attrs, end: i + 2, selfClose: true };
    if (code[i] === '>') return { attrs, end: i + 1, selfClose: false };
    if (code[i] === '{') { const e = skipBraces(code, i); attrs.push({ name: '...', value: code.slice(i + 1, e - 1).trim(), literal: false }); i = e; continue; }
    const m = /^[A-Za-z_][\w-]*/.exec(code.slice(i)); if (!m) { i++; continue; }
    const name = m[0]; i += name.length;
    while (/\s/.test(code[i])) i++;
    if (code[i] !== '=') { attrs.push({ name, value: 'true', literal: true }); continue; }
    i++; while (/\s/.test(code[i])) i++;
    if (code[i] === '"' || code[i] === "'") { const q = code[i]; const e = code.indexOf(q, i + 1); attrs.push({ name, value: code.slice(i + 1, e), literal: true }); i = e + 1; continue; }
    if (code[i] === '{') {
      const e = skipBraces(code, i); const inner = code.slice(i + 1, e - 1).trim();
      const lit = /^(['"])(.*)\1$/.exec(inner) ?? (/^(true|false|-?\d+(\.\d+)?)$/.test(inner) ? [inner, '', inner] : null);
      attrs.push({ name, value: lit ? lit[2] : inner, literal: Boolean(lit) }); i = e; continue;
    }
  }
  return { attrs, end: i, selfClose: false };
}

// ---------- library: exported components and their props types ----------

/** The parts of `code` from i, split at `seps` outside every bracket, up to the bracket that closes the enclosing block. Comments are dropped; a doc comment stays with the part after it (in the text when nested). */
function splitTop(code, i, seps) {
  const out = []; let text = ''; let doc = ''; let depth = 0;
  const unionGoesOn = /(?:\s|\/\/.*|\/\*[\s\S]*?\*\/)*[|&]/y;
  const push = () => { if (text.trim()) { out.push({ text: text.trim(), doc }); doc = ''; } text = ''; };
  while (i < code.length) {
    const c = code[i];
    if (c === '"' || c === "'" || c === '`') { const e = skipQuoted(code, i); text += code.slice(i, e); i = e; continue; }
    if (c === '/' && (code[i + 1] === '/' || code[i + 1] === '*')) {
      const line = code[i + 1] === '/'; const at = code.indexOf(line ? '\n' : '*/', i + 2); const e = at < 0 ? code.length : at + (line ? 0 : 2);
      if (depth && code.startsWith('/**', i)) text += code.slice(i, e);
      else if (code.startsWith('/**', i) && !text.trim()) doc = code.slice(i + 3, e - 2).replace(/\s*\n\s*\*?\s*/g, ' ').trim();
      i = e; continue;
    }
    if ('([{<'.includes(c)) depth++;
    else if (')]}>'.includes(c) && !(c === '>' && code[i - 1] === '=') && --depth < 0) break;
    unionGoesOn.lastIndex = i;
    if (!depth && seps.includes(c) && !(c === '\n' && (/^\s*$|(?:[:=|&]|=>)\s*$/.test(text) || unionGoesOn.test(code)))) push(); else text += c;
    i++;
  }
  push();
  return out;
}

const members = (code, i) => splitTop(code, i, ';,\n').flatMap(({ text, doc }) => {
  const p = /^(?:readonly\s+)?(?:(\w+)|(['"])([A-Za-z_][\w-]*)\2)(\?)?\s*:\s*([\s\S]+)$/.exec(text);
  return p ? [{ name: p[1] ?? p[3], type: p[5].replace(/\s+/g, ' ').replace(/^\| */, ''), optional: Boolean(p[4]), doc }] : [];
});

/** key -> value text of an object literal; null when it is not a plain one (spread, shorthand, computed key, a variable). */
function entries(text = '') {
  if (text[0] !== '{' || !text.endsWith('}')) return null;
  const all = splitTop(text, 1, ',').map((p) => /^(?:(\w+)|(['"])([^'"]*)\2)\s*:\s*([\s\S]*)$/.exec(p.text));
  return all.every(Boolean) ? new Map(all.map((m) => [m[1] ?? m[3], m[4]])) : null;
}

/** The variants of `const v = cva(base, { variants, defaultVariants })` in this file. */
function cvaProps(code, v) {
  const m = new RegExp(`\\bconst\\s+${v}\\s*=\\s*cva\\s*\\(`).exec(code); if (!m) return [];
  const config = entries(splitTop(code, m.index + m[0].length, ',')[1]?.text);
  const defaults = entries(config?.get('defaultVariants'));
  return [...entries(config?.get('variants')) ?? []].flatMap(([name, text]) => {
    const opts = [...entries(text)?.keys() ?? []]; if (!opts.length) return [];
    const def = /^(?:(['"])(.*)\1|(true|false|\d+))$/.exec(defaults?.get(name) ?? '');
    const type = opts.every((o) => o === 'true' || o === 'false') ? 'boolean' : opts.map((o) => `'${o}'`).join(' | ');
    return [{ name, type, optional: true, doc: '', ...(def ? { def: def[2] ?? def[3] } : {}) }];
  });
}

/** Props of a type expression: object literals, `VariantProps<typeof v>` and types declared in this file, joined by `&`. Anything else is left out. */
function propsOf(code, expr, seen = new Set()) {
  if (splitTop(expr, 0, '|').length > 1) return []; // a union: no member is certain
  return splitTop(expr, 0, '&').flatMap(({ text: t }) => {
    if (t[0] === '{') return t.endsWith('}') ? members(t, 1) : [];
    const v = /^VariantProps<\s*typeof\s+(\w+)\s*>$/.exec(t); if (v) return cvaProps(code, v[1]);
    const n = /^(\w+)\s*(?:<[\s\S]*>)?$/.exec(t)?.[1]; if (!n || seen.has(n)) return [];
    seen.add(n);
    const i = new RegExp(`\\binterface\\s+${n}\\b([^{]*)\\{`).exec(code);
    if (i) {
      if (i[1].split('<').length !== i[1].split('>').length) return []; // that `{` sits inside a generic argument, not the body
      return [...members(code, i.index + i[0].length), ...splitTop(i[1].split(/\bextends\b/)[1] ?? '', 0, ',').flatMap((x) => propsOf(code, x.text, seen))];
    }
    const a = new RegExp(`\\btype\\s+${n}\\b\\s*(?:<[^=]*>)?\\s*=`).exec(code);
    return a ? propsOf(code, splitTop(code, a.index + a[0].length, ';\n')[0]?.text ?? '', seen) : [];
  });
}

// first segments of utility classes (`inline-flex`, `bg-card`): never a component's namespace
const UTILITY = /^(?:p[xytblr]?|m[xytblr]?|w|h|z|d|to|no|not|sr|min|max|top|left|right|bottom|inset|bg|text|font|border|ring|outline|shadow|rounded|fill|stroke|inline|flex|grid|col|row|gap|space|divide|items|justify|content|self|place|order|basis|auto|overflow|object|align|list|table|line|leading|tracking|whitespace|break|cursor|select|pointer|touch|scroll|snap|from|via|accent|caret|decoration|placeholder|drop|backdrop|mix|transition|animate|will)$/;
const abbreviates = (s, word) => s.length > 2 && s[0] === word[0] && s.at(-1) === word.at(-1) && new RegExp(`^${[...s].join('.*')}`).test(word);

/** A class identifies a component only when it is plainly its own: named after it, and namespaced (`r-btn`) or BEM (`btn--ghost`). In doubt, none. */
// ponytail: judged by name alone, so bare `card` or `btn` identify nothing; read the library's CSS selectors if that misses too much
function ownClass(name, body) {
  const m = /className=(?:"([^"]*)"|\{`([^`]*)`)/.exec(body);
  return (m?.[1] ?? m?.[2] ?? '').split(/\s+/).find((c) => {
    if (!/^[a-z][a-z0-9]*(?:(?:--?|__)[a-z0-9]+)*$/.test(c)) return false;
    const base = c.split(/--|__/)[0]; const parts = base.split('-');
    return parts.some((_, i) => abbreviates(parts.slice(i).join(''), name.toLowerCase()))
      && (c !== base || body.includes(`${base}--`) || body.includes(`${base}__`) || (parts.length > 1 && !UTILITY.test(parts[0])));
  }) ?? null;
}

// a top-level function, class component or function-valued const; group 2 is set when it is exported where it is declared
const DECL = /^([ \t]*)(export\s+(default\s+)?)?(?:(?:async\s+)?function\s+([A-Z]\w*)\s*(?=[<(])|class\s+([A-Z]\w*)\b(?=[^{]*\bextends\s+(?:React\.)?(?:Pure)?Component\b)|const\s+([A-Z]\w*)\s*(?::[^=]+)?=\s*(?:(?:React\.)?(?:forwardRef|memo)\s*(?:<(?:[^<>]|<(?:[^<>]|<[^<>]*>)*>)*>)?\s*\(\s*)*(?:async\s+)?(?:function\s*\w*\s*)?(?:<[^()=]*>)?\()/gm;
const names = (list) => list.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').split(',').flatMap((x) => { const m = /^(\w+)(?:\s+as\s+(\w+))?$/.exec(x.trim()); return m ? [[m[1], m[2] ?? m[1]]] : []; });

export function reactLibrary(cfg                )                                    {
  const src = join(cfg.root, cfg.srcDir ?? 'src'); const files = walk(src).filter((f) => SRC.test(f));
  const tags                                       = [];
  const exported = new Map(); // file -> export name -> component
  const reexports = new Map(); // file -> [{ from, name, as }]
  const fileOf = (f, spec) => { const p = join(dirname(f), spec.replace(/\.jsx?$/, '')); return ['', '.tsx', '.ts', '.jsx', '.js', `${sep}index.tsx`, `${sep}index.ts`, `${sep}index.js`].map((e) => p + e).find((x) => files.includes(x)); };
  for (const f of files) {
    const code = readFileSync(f, 'utf8'); const rel = relative(cfg.root, f).split(sep).join('/'); const nl = newlineIndex(code);
    const local = new Map(); const out = new Map(); const passed = [];
    for (const m of code.matchAll(DECL)) {
      const name = m[4] ?? m[5] ?? m[6]; const indent = m[1].length; const at = m.index + indent;
      if (local.get(name)?.indent <= indent) continue; // an export list names the outermost binding
      const next = new RegExp(`\\n[ \\t]{0,${indent}}(?:export|(?:async\\s+)?function|class|const|let|var|interface|type)\\b`, 'g'); next.lastIndex = at;
      const body = code.slice(at, next.exec(code)?.index ?? code.length).replace(/(^|[\s{])\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '$1');
      const head = body.slice(0, 600);
      // DECL ends just before a function's parameter list, or just after a const's opening '('.
      const params = head.slice(m[0].length - indent - (m[6] ? 1 : 0));
      const sig = m[5] ? null : /^(?:<[^()]*>)?\s*\(\s*(?:\{([^}]*)\}|\w+)\s*:/.exec(params);
      const ref = /forwardRef\s*</.exec(head);
      const propsType = (sig && splitTop(params, sig[0].length, ',')[0]?.text) ?? /(?:FC|FunctionComponent|Component)<(\w+)\b/.exec(head)?.[1] ?? (ref && splitTop(head, ref.index + ref[0].length, ',')[1]?.text) ?? null;
      const props = propsType ? propsOf(code, propsType) : [];
      const defaults                         = Object.fromEntries(props.filter((p) => p.def !== undefined).map((p) => [p.name, p.def]));
      const paramChunk = sig?.[1] ?? (m[5] ? '' : /^(?:<[^()]*>)?\s*\(\s*\{([^}]*)\}/.exec(params)?.[1] ?? '');
      for (const d of paramChunk.split(',')) { const x = /^\s*(\w+)\s*=\s*(.+?)\s*$/.exec(d); if (x) defaults[x[1]] = x[2].replace(/^['"]|['"]$/g, ''); }
      const before = code.slice(0, at).trimEnd(); const open = before.endsWith('*/') ? before.lastIndexOf('/**') : -1;
      const doc = open < 0 ? '' : before.slice(open + 3, -2);
      const c = { local: name, indent, code, nl, file: rel, at, props, defaults, doc: doc.includes('*/') ? '' : doc.replace(/\s*\*\s*/g, ' ').trim(), body };
      local.set(name, c);
      if (m[2]) out.set(name, c);
      if (m[3]) out.set('default', c);
    }
    const imports = new Map();
    for (const m of code.matchAll(/^[ \t]*import\s+(\w+)?\s*,?\s*(?:\{([^}]*)\})?\s*from\s*['"](\.[^'"]*)['"]/gm)) {
      if (m[1]) imports.set(m[1], ['default', m[3]]);
      for (const [name, as] of names(m[2] ?? '')) imports.set(as, [name, m[3]]);
    }
    for (const m of code.matchAll(/^[ \t]*export\s*\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?/gm)) for (const [name, as] of names(m[1])) {
      if (!m[2] && local.has(name)) { out.set(as, local.get(name)); continue; }
      const [orig, spec] = m[2] ? [name, m[2]] : imports.get(name) ?? [];
      if (spec?.startsWith('.')) passed.push({ from: fileOf(f, spec), name: orig, as });
    }
    for (const m of code.matchAll(/^[ \t]*export\s+default\s+(?:(?:React\.)?(?:memo|forwardRef)\s*\(\s*)?([A-Z]\w*)\s*\)?[ \t]*;?[ \t]*(?:\/\/.*)?$/gm)) if (local.has(m[1])) out.set('default', local.get(m[1]));
    exported.set(f, out); reexports.set(f, passed);
  }
  // a barrel may publish a component under another name; that is the name projects import
  const lookup = (file, name, seen) => exported.get(file)?.get(name)
    ?? (reexports.get(file) ?? []).filter((r) => r.as === name && !seen.has(r)).map((r) => { seen.add(r); return lookup(r.from, r.name, seen); }).find(Boolean);
  for (const list of reexports.values()) for (const r of list) if (r.as !== r.name && r.as !== 'default') { const c = lookup(r.from, r.name, new Set()); if (c) c.as ??= r.as; }
  const found = new Map(); const renamed = new Map();
  for (const out of exported.values()) for (const c of new Set(out.values())) {
    const as = [...out].filter(([k, v]) => v === c && k !== 'default').map(([k]) => k);
    const name = c.as ?? (as.includes(c.local) ? c.local : as[0] ?? c.local);
    if (!/^[A-Z]/.test(name)) continue;
    found.set(name, c); renamed.set(c.local, name);
  }
  for (const [name, c] of [...found].sort((a, b) => a[0].localeCompare(b[0]))) {
    const inner = [...c.body.matchAll(/<([A-Z]\w*)\b/g)].map((x) => renamed.get(x[1]) ?? x[1]).filter((x) => x !== name && found.has(x));
    const madeOf = [...new Set(inner)].map((x) => ({ id: x, tag: x, kind: 'ingredient', count: String(inner.filter((y) => y === x).length) }));
    const root = ownClass(name, c.body);
    const props = c.props.filter((p, i) => c.props.findIndex((q) => q.name === p.name) === i).map((p) => {
      const opts = [...p.type.matchAll(/(['"])([^'"]+)\1/g)].map((x) => x[2]);
      const kind = /^on[A-Z]/.test(p.name) ? 'event' : /ReactNode/.test(p.type) ? 'slot' : p.type === 'boolean' ? 'boolean' : opts.length && /^\s*(['"])[^'"]+\1(\s*\|\s*(['"])[^'"]+\3)*\s*$/.test(p.type) ? 'variant' : 'text';
      return { name: p.name, attr: p.name, property: p.name, kind, options: kind === 'variant' ? opts : [], type: p.type, use: p.doc, ...(c.defaults[p.name] !== undefined ? { default: kind === 'boolean' ? c.defaults[p.name] === 'true' : c.defaults[p.name] } : {}), ...(p.optional ? {} : { required: true }) };
    });
    const shown = props.filter((p) => p.kind !== 'event' && p.kind !== 'slot');
    const example = `import { ${name} } from '${cfg.name}';\n\n<${name}${shown.map((p) => ` ${p.name}=${p.kind === 'boolean' ? `{${(p                         ).default ?? false}}` : `"${(p                         ).default ?? (p.options[0] ?? name)}"`}`).join('')}${props.some((p) => p.kind === 'slot') ? `>\n  {/* children */}\n</${name}>` : ' />'}`;
    tags.push({
      tag: name, id: name, kind: madeOf.length ? 'recipe' : 'ingredient', fn: name, name, summary: c.doc, rootClass: root, props, madeOf, builtOn: null,
      events: props.filter((p) => p.kind === 'event').map((p) => p.name), ...(posix.dirname(c.file) !== (cfg.srcDir ?? 'src') && posix.dirname(c.file) !== '.' ? { family: posix.dirname(c.file) } : {}), source: `${c.file}:${lineAt(c.nl, c.at)}`,
      code: { tsx: example }, slots: props.filter((p) => p.kind === 'slot').map((p) => p.name),
    }                                    );
  }
  // a class two components share identifies neither
  const roots = tags.map((t) => t.rootClass);
  for (const t of tags) if (roots.indexOf(t.rootClass) !== roots.lastIndexOf(t.rootClass)) t.rootClass = null;
  return { lib: { tags, untagged: [] }, files };
}

// ---------- project: JSX usage of the library's components ----------

export function mapReactUsage(input                 )           {
  const byTag = new Map(input.library.tags.map((t) => [t.tag, t]));
  const roots = new Map                (); for (const t of input.library.tags) if (t.rootClass) roots.set(t.rootClass, t.tag);
  const uses        = []; const screens = new Map                     ();
  for (const f of input.files) {
    const code = readFileSync(join(input.root, f), 'utf8'); const nl = newlineIndex(code);
    const imported = new Map(); // the name used in this file -> the library's name for it
    const namespaces = new Set();
    for (const m of code.matchAll(/(?:^|;)[ \t]*import\s*(?:[\w$]+\s*,\s*)?(?:\{([^}]*)\}|\*\s+as\s+(\w+))\s*from\s*['"]([^'"]+)['"]/gm)) {
      if (m[3] !== input.libraryName && !m[3].startsWith(`${input.libraryName}/`)) continue;
      if (m[2]) namespaces.add(m[2]);
      else for (const [name, as] of names(m[1])) imported.set(as, name);
    }
    const decls = [...code.matchAll(/^(?:export\s+)?(?:function\s+(\w+)|const\s+(\w+)\s*=)/gm)].map((m) => ({ pos: m.index , name: m[1] ?? m[2] }));
    const region = (pos        ) => [...decls].reverse().find((d) => d.pos <= pos)?.name ?? '(top level)';
    const screen = input.screenOf(f); screens.set(screen, (screens.get(screen) ?? new Set()).add(f));
    const stack                                                                                = []; const order = new Map                ();
    for (let i = 0; i < code.length; i++) {
      if (code[i] !== '<') continue;
      const close = /^<\/([A-Za-z][\w.]*)\s*>/.exec(code.slice(i, i + 80));
      if (close) { const at = stack.map((s) => s.name).lastIndexOf(close[1]); if (at >= 0) stack.splice(at); continue; }
      const open = /^<([A-Za-z][\w.]*)/.exec(code.slice(i, i + 80)); if (!open || /[\w)\]]/.test(code[i - 1] ?? '')) continue;
      const name = open[1]; const { attrs, end, selfClose } = readAttrs(code, i + name.length + 1);
      const line = lineAt(nl, i); const cls = attrs.find((a) => a.name === 'className')?.value.replace(/^`|`$/g, '') ?? null;
      const rep = /\.map\(\s*\(?[\w,\s]*\)?\s*=>\s*\(?\s*$/.test(code.slice(Math.max(0, i - 200), i)) || stack.some((s) => s.rep);
      const parentUse = [...stack].reverse().find((s) => s.use)?.use;
      const plain = [...stack].reverse().find((s) => !s.use);
      const parts = name.split('.');
      const tag = parts.length === 2 && namespaces.has(parts[0]) ? parts[1] : imported.get(name);
      const libTag = byTag.get(tag) ?? null;
      const handTag = !libTag && /^[a-z]/.test(name) && cls ? cls.split(/\s+/).map((c) => roots.get(c)).find(Boolean) : undefined;
      let use                 ;
      if (libTag || handTag) {
        const t = libTag ?? byTag.get(handTag ) ;
        const settings            = []; const behaviour           = [];
        if (libTag) for (const a of attrs) {
          if (a.name === 'key' || a.name === 'className') continue;
          const p = t.props.find((x) => x.attr === a.name);
          if (p?.kind === 'event' || (!p && /^on[A-Z]/.test(a.name))) { behaviour.push(a.name); continue; }
          const ok = Boolean(p) && (!a.literal || !p .options.length || p .options.includes(a.value));
          settings.push({ name: a.name, value: a.value, bound: !a.literal, ok, ...(ok ? {} : { note: p ? `not one of ${p.options.join(', ')}` : `not a prop of ${t.tag}` }) });
        } else for (const c of (cls ?? '').split(/\s+/)) {
          const mod = c.startsWith(`${t.rootClass}--`) ? c.slice(t.rootClass .length + 2) : null; if (!mod) continue;
          const p = t.props.find((x) => x.options.includes(mod)); if (p) settings.push({ name: p.attr, value: mod, bound: false, ok: true });
        }
        const k = `${parentUse?.id ?? plain?.line ?? 0}`; const o = (order.get(k) ?? 0) + 1; order.set(k, o);
        use = { id: uses.length + 1, screen, file: f, line, region: region(i), tag: t.tag, kind: t.kind, how: libTag ? 'tag' : 'hand-built', parent: parentUse?.id ?? null,
          slot: parentUse ? 'children' : null, container: null, order: o, repeated: rep,
          settings, slots: [], behaviour, htmlSlot: null, inTag: plain ? { name: plain.name, cls: plain.cls?.split(/\s+/)[0] ?? null, line: plain.line } : null };
        uses.push(use);
      }
      if (!selfClose) stack.push({ name, use, cls, line, rep });
      i = end - 1;
    }
  }
  const list = [...screens].map(([screen, fs]) => ({ screen, files: [...fs].sort(), sharedModules: []             })).sort((a, b) => a.screen.localeCompare(b.screen));
  return summarise(input.library, uses, list);
}
export const isReactLibrary = (dir        ) => {
  const pj = join(dir, 'package.json'); if (!existsSync(pj)) return false;
  const p = JSON.parse(readFileSync(pj, 'utf8')); return Boolean(p.peerDependencies?.react);
};
