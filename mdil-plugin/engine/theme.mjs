// Theme adapter: CSS custom-property files with mode blocks (:root, [data-x="y"], .dark, .theme-x). Each mode is a set of token values.
// A mode whose value names a registered client (e.g. data-font="Bank A") belongs to that client's layer; the rest are core.
// Anything else that sets custom properties is listed as not read, never dropped silently.
import { packPath } from './paths.mjs';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { lineAt, newlineIndex } from './lines.mjs';

const numberedDup = (dir, name) => { const m = /^(.*) \d+(\.[^./]+)?$/.exec(name); return Boolean(m && statSync(join(dir, m[1] + (m[2] ?? '')), { throwIfNoEntry: false })); };
const walk = (d        )           => readdirSync(d).sort().flatMap((n) => { const p = join(d, n); return n.startsWith('.') || numberedDup(d, n) ? [] : statSync(p).isDirectory() ? walk(p) : [p]; });
export const themeFiles = (root        ) => walk(root).filter((f) => TOKEN_READERS.some((r) => r.match.test(f)));

/** W3C design tokens (and Style Dictionary's `value` form): every leaf with a value is a base token; `{a.b}` aliases become var(--a-b). */
function parseTokenJson(code, rel, out) {
  const tokens = []; const lines = code.split('\n');
  const visit = (node, path) => {
    const value = node?.$value ?? node?.value;
    if (value !== undefined && path.length) {
      const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
      tokens.push({ name: `--${path.join('-')}`, value: text.replace(/\{([\w.-]+)\}/g, (_, a) => `var(--${a.replace(/\./g, '-')})`), line: Math.max(1, lines.findIndex((l) => l.includes(`"${path[path.length - 1]}"`)) + 1) });
    } else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) if (!k.startsWith('$')) visit(v, [...path, k]);
  };
  try { visit(JSON.parse(code), []); } catch { out.skipped.push(`${rel} (not valid JSON)`); return; }
  if (tokens.length) out.push({ attr: 'root', value: 'base', selector: ':root', file: rel, line: 1, tokens });
}
/** Token source formats. Add one here to read another. */
export const TOKEN_READERS = [
  { match: /\.css$/, read: (code, rel, out) => { const c = code.replace(/\/\*[\s\S]*?\*\//g, (x) => x.replace(/[^\n]/g, ' ')); parseCssBlocks(c, 0, rel, out, c); } },
  { match: /(?:\.tokens(?:\.json)?|(?:^|[/\\])tokens\.json)$/, read: parseTokenJson },
];

// `when` is the @media, @supports or @container condition around a block: its values apply only then, so they never replace the unconditional ones
function parseCssBlocks(code, offset, rel, out, fullCode, nl = newlineIndex(fullCode), when = '') {
  const lineOf = (i) => lineAt(nl, i);
  let i = 0;
  while (i < code.length) {
    const open = code.indexOf('{', i);
    if (open < 0) break;
    // statements before the block (`@import url('…;…');`) are not part of its selector
    const header = code.slice(i, open).trim().replace(/^(?:@(?:import|charset|namespace|layer)\b(?:"[^"]*"|'[^']*'|\([^)]*\)|[^;"'()])*;\s*)+/, '');
    // Find matching closing brace
    let depth = 1;
    let j = open + 1;
    while (j < code.length && depth > 0) {
      if (code[j] === '"' || code[j] === "'") {
        const q = code[j++];
        while (j < code.length && code[j] !== q) { if (code[j] === '\\') j++; j++; }
      } else if (code[j] === '{') depth++;
      else if (code[j] === '}') depth--;
      j++;
    }
    const body = code.slice(open + 1, j - 1);
    const headerStart = offset + i + code.slice(i, open).search(/\S|$/);
    if (/^@(?:media|layer|supports|container)\b/i.test(header)) {
      const inner = /^@layer\b/i.test(header) ? when : [when, header.replace(/\s+/g, ' ')].filter(Boolean).join(' ');
      parseCssBlocks(body, offset + open + 1, rel, out, fullCode, nl, inner);
    } else if (!header.startsWith('@')) {
      const readRule = (text, at, cond, selectors, start) => {
        // Visit direct children only. A condition inside a local rule must never escape that rule.
        const tokens = []; const children = [];
        let from = 0; let depth = 0; let childOpen = 0;
        const declaration = (end) => {
          const m = /^\s*(--[\w-]+)\s*:\s*([\s\S]+)$/.exec(text.slice(from, end));
          if (m) tokens.push({ name: m[1], value: m[2].trim().replace(/\s+/g, ' '), line: lineOf(at + from + m[0].indexOf('--')) });
        };
        for (const m of text.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[;{}]/g)) {
          if (m[0] === '{') {
            if (depth++ === 0) childOpen = m.index;
          } else if (m[0] === '}' && --depth === 0) {
            const prefix = text.slice(from, childOpen);
            const rule = prefix.trim().replace(/\s+/g, ' ');
            const inner = text.slice(childOpen + 1, m.index);
            const pos = at + childOpen + 1;
            const childStart = at + from + prefix.search(/\S|$/);
            if (/^@(?:media|supports|container)\b/i.test(rule)) {
              children.push([inner, pos, [cond, rule].filter(Boolean).join(' '), selectors, start]);
            } else if (SETS_TOKENS.test(inner)) {
              for (const parent of selectors) for (const part of splitSelectors(rule)) {
                const selector = parent + part.slice(1);
                if (/^&(?:\.|\[)/.test(part) && modeOf(parent).length && modeOf(part.slice(1)).length && HOOKS.test(selector)) {
                  children.push([inner, pos, cond, [selector], childStart]);
                } else out.skipped.push(`${rel}:${lineOf(childStart)} ${parent} { ${part} }`);
              }
            }
            from = m.index + 1;
          } else if (m[0] === ';' && !depth) {
            declaration(m.index); from = m.index + 1;
          }
        }
        if (!depth) declaration(text.length);
        if (tokens.length) for (const selector of selectors) {
          const modes = modeOf(selector);
          if (!modes.length) out.skipped.push(`${rel}:${lineOf(start)} ${selector.replace(/\s+/g, ' ')}`);
          for (const sel of modes) {
            const prev = out.find((x) => x.selector === selector && x.attr === sel[0] && x.value === sel[1] && x.file === rel && (x.when ?? '') === cond);
            if (prev) prev.tokens.push(...tokens);
            else out.push({ attr: sel[0], value: sel[1], ...(sel[2] ? { hooks: sel[2] } : {}), selector, file: rel, line: lineOf(start), tokens: [...tokens], ...(cond ? { when: cond } : {}) });
          }
        }
        for (const child of children) readRule(...child);
      };
      const selectors = splitSelectors(header).flatMap((s) => {
        const group = /^:(?:is|where)\(([\s\S]*)\)$/.exec(s);
        return group ? splitSelectors(group[1]) : [s];
      });
      readRule(body, offset + open + 1, when, selectors, headerStart);
    } else if (!/^@(?:font-face|keyframes|property)\b/i.test(header) && SETS_TOKENS.test(body)) out.skipped.push(`${rel}:${lineOf(headerStart)} ${header.replace(/\s+/g, ' ')}`);
    i = j;
  }
}

function splitSelectors(header) {
  const out = []; let buf = ''; let depth = 0;
  for (const [ch] of header.matchAll(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[\s\S]/g)) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { if (buf.trim()) out.push(buf.trim()); buf = ''; }
    else buf += ch;
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}
const SETS_TOKENS = /--[\w-]+\s*:/;
// hooks on their own or on the page root: `[data-a="b"][data-c="d"]`, `.dark`, `html.Bank B`
const HOOKS = /^(:root|html|body)?((?:\[data-[\w-]+=(?:"[^"]*"|'[^']*'|[\w-]+)\]|\.[\w-]+)+)$/;
function modeOf(selector) {
  if (selector === ':root') return [['root', 'base']];
  const m = HOOKS.exec(selector); if (!m) return [];
  const hooks = [...m[2].matchAll(/\[data-([\w-]+)=["']?([^"'\]]*)["']?\]|\.([\w-]+)/g)].map((h) => (h[3] ? ['class', h[3]] : [h[1], h[2]]));
  // away from the page root, a class is a theme only by its name: `.card` sets a component's own properties
  if (!m[1] && hooks.some(([attr, v]) => attr === 'class' && !/^(dark|light|theme-.+)$/.test(v))) return [];
  return [[hooks.map((h) => h[0]).join('+'), hooks.map((h) => h[1]).join('+'), hooks]];
}

export function readModes(root) {
  const out = []; out.skipped = [];
  for (const f of themeFiles(root)) TOKEN_READERS.find((r) => r.match.test(f)).read(readFileSync(f, 'utf8'), relative(root, f).split(sep).join('/'), out);
  // Known sidecars are not token sources, even if their records contain a "value" field.
  for (const f of walk(root)) {
    if (!/\.(scss|sass|less|json)$/.test(f) || TOKEN_READERS.some((r) => r.match.test(f))) continue;
    if (/(^|[/\\])(package|package-lock|tsconfig[\w.-]*|design-formats|icon-map)\.json$/.test(f)) continue;
    out.skipped.push(`${relative(root, f).split(sep).join('/')} (only .css, .tokens, tokens.json and *.tokens.json are read)`);
  }
  return out;
}

/** What `map` and `refresh` say about a theme folder: the mode values in it, and what was not read. */
export function themeNotes(root) {
  const modes = readModes(root); const n = modes.skipped.length;
  const values = [...new Set(modes.filter((m) => m.attr !== 'root').map((m) => m.value))].sort();
  return [`mode values in it: ${values.join(', ')}. A value that is, or contains, a client id or name (registry clients) is that client's layer; the rest are core.`,
    ...(n ? [`NOT READ, ${n} that may hold tokens: ${modes.skipped.slice(0, 10).join('; ')}${n > 10 ? `; and ${n - 10} more` : ''}`] : [])];
}

// `alpha-dark` is alpha's mode too: matching the whole value only would show it to every other client
const names = (value, name) => new RegExp(`(^|[-_+ ])${name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[-_+ ])`).test(value.toLowerCase());

export function themePart(cfg             , clients                                  )       {
  const nodes          = []; const edges          = [];
  const tid = `theme:${cfg.id}`;
  const modes = readModes(cfg.root);
  nodes.push({ k: 'n', id: tid, type: 'theme', label: cfg.id, attrs: { library: cfg.library, root: packPath(cfg.root.split(sep).join('/')), ...(modes.skipped.length ? { skipped: modes.skipped } : {}) } });
  for (const b of modes) {
    const client = Object.entries(clients).find(([id, c]) => names(b.value, id) || names(b.value, c.name))?.[0] ?? null;
    const key = `${b.attr}=${b.value}${b.when ? ` ${b.when}` : ''}`;
    const mid = `mode:${cfg.id}/${key}`;
    const selector = b.attr === 'root' ? ':root' : b.hooks && (b.hooks.length > 1 || b.hooks[0][0] === 'class') ? b.selector : `data-${b.attr}="${b.value}"`;
    nodes.push({ k: 'n', id: mid, type: 'mode', label: b.when ? `${selector} inside ${b.when}` : selector, src: `${b.file}:${b.line}`, attrs: { attr: b.attr, value: b.value, tokens: b.tokens.length, ...(b.when ? { when: b.when } : {}), layer: client ? `client:${client}` : 'core', ...(client ? { client } : {}) } });
    edges.push({ k: 'e', id: `c:${tid}>${key}`, type: 'contains', from: tid, to: mid, src: `${b.file}:${b.line}` });
    if (client) edges.push({ k: 'e', id: `to:${mid}`, type: 'theme-of', from: mid, to: `client:${client}`, src: `${b.file}:${b.line}` });
    // every value, base (:root) and each mode, token by token
    for (const t of b.tokens) {
      const vid = `tokval:${cfg.id}/${key}/${t.name}`;
      nodes.push({ k: 'n', id: vid, type: 'token-value', label: t.name, src: `${b.file}:${t.line}`, attrs: { value: t.value } });
      edges.push({ k: 'e', id: `sv:${vid}`, type: 'sets', from: mid, to: vid, src: `${b.file}:${t.line}` });
    }
  }
  return { name: `theme-${cfg.id}`, nodes, edges };
}
