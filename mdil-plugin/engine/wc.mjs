// Web-component adapter: a TypeScript design system whose components are custom elements
// (`class X extends Base { static observedAttributes = [...] }` + `define('prefix-name', X)`).
// Produces the same Library shape as the other adapters (tags, props, madeOf, events, slots), so web, wiki and queries are shared.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { lineAt, newlineIndex } from './lines.mjs';

const walk = (d        )           => readdirSync(d).sort().flatMap((n) => { const p = join(d, n); return n.startsWith('.') || n === 'node_modules' || n === 'dist' ? [] : statSync(p).isDirectory() ? walk(p) : [p]; });
export const DEFINE = /\bdefine\(\s*['"]([a-z][\w]*-[\w-]*)['"]\s*,\s*(\w+)/g;

/** Is this folder a web-component library? (a define('x-y', Class) call in src) */
export function isWcLibrary(dir        )          {
  const src = join(dir, 'src'); if (!existsSync(src)) return false;
  return walk(src).filter((f) => !/(^|\/)_shared\/[\w-]*ds\//.test(f)).some((f) => { if (!/\.tsx?$/.test(f)) return false; const code = readFileSync(f, 'utf8'); return /\bobservedAttributes\b/.test(code) && new RegExp(DEFINE.source).test(code); });
}

export function wcLibrary(cfg                )                                    {
  const src = join(cfg.root, cfg.srcDir ?? 'src'); const files = walk(src).filter((f) => /\.tsx?$/.test(f));
  const tags                    = []; const known = new Set        ();
  const parsed = [];
  for (const f of files) {
    const code = readFileSync(f, 'utf8');
    for (const m of code.matchAll(DEFINE)) { known.add(m[1]); parsed.push({ f, code, tag: m[1], cls: m[2] }); }
  }
  for (const { f, code, tag, cls } of parsed.sort((a, b) => a.tag.localeCompare(b.tag))) {
    const rel = relative(cfg.root, f).split(sep).join('/');
    const nl = newlineIndex(code);
    const at = code.search(new RegExp(`class\\s+${cls}\\b`)); if (at < 0) continue;
    const before = code.slice(0, at); const docStart = before.lastIndexOf('/**'); const docEnd = before.lastIndexOf('*/');
    const doc = docStart >= 0 && docEnd > docStart && /^(export(\s+default)?)?$/.test(before.slice(docEnd + 2).trim()) ? before.slice(docStart + 3, docEnd).split('\n').map((l) => l.replace(/^\s*\*\s?/, '').trim()).filter(Boolean) : [];
    const example = doc.join('\n').match(/<[a-z][\w-]*[\s\S]*?(?:<\/[a-z][\w-]*>|\/>)/)?.[0] ?? '';
    const notes = doc.filter((l) => !l.startsWith('<') && !/^[\s"=\w|*-]+(?:="[^"]*")/.test(l) && !example.includes(l)).join(' ');
    const body = code.slice(at);
    const attrs = [...(/observedAttributes\s*=\s*\[([^\]]*)\]/.exec(body)?.[1] ?? '').matchAll(/['"]([\w-]+)['"]/g)].map((x) => x[1]);
    const props = attrs.map((a) => {
      const optM = new RegExp(`\\b${a}="([^"]*\\|[^"]*)"`).exec(doc.join(' ')); const options = optM ? optM[1].split('|').map((x) => x.trim()) : [];
      const valued = new RegExp(`attr\\(\\s*['"]${a}['"]`).test(body) || new RegExp(`getAttribute\\(\\s*['"]${a}['"]`).test(body);
      const flag = !options.length && !valued && new RegExp(`(?:flag|hasAttribute)\\(\\s*['"]${a}['"]`).test(body);
      const def = new RegExp(`attr\\(\\s*['"]${a}['"]\\s*,\\s*['"]([^'"]*)['"]`).exec(body)?.[1];
      const kind = options.length ? 'variant' : flag ? 'boolean' : 'text';
      return { name: a, attr: a, property: a, kind, options, type: kind === 'boolean' ? 'boolean' : options.length ? options.map((o) => `'${o}'`).join(' | ') : 'string', use: '', ...(def !== undefined ? { default: def } : kind === 'boolean' ? { default: false } : {}) };
    });
    const firesEvents = doc.map((l) => /^@fires\s+([\w:-]+)/.exec(l)?.[1]).filter(Boolean);
    const events = [...new Set([...[...body.matchAll(/new\s+(?:Custom)?Event\(\s*['"]([\w:-]+)['"]/g)].map((x) => x[1]), ...firesEvents])].sort();
    for (const e of events) props.push({ name: e, attr: e, property: e, kind: 'event', options: [], type: 'CustomEvent', use: '' });
    const slotNames = [...new Set([...body.matchAll(/<slot(?:\s+name="([\w-]+)")?/g)].map((x) => x[1] ?? 'default'))].sort();
    const inner = [...body.matchAll(/<([a-z][\w]*-[\w-]*)\b/g)].map((x) => x[1]).filter((x) => x !== tag && known.has(x));
    const madeOf = [...new Set(inner)].sort().map((x) => ({ id: x, tag: x, kind: 'ingredient', count: String(inner.filter((y) => y === x).length) }));
    const css = /import\s+\w+\s+from\s+['"]\.\/([\w.-]+\.css)\?inline['"]/.exec(code)?.[1]; const cssText = css && existsSync(join(f, '..', css)) ? readFileSync(join(f, '..', css), 'utf8') : '';
    const tokens = [...new Set([...cssText.matchAll(/var\(\s*(--[\w-]+)/g)].map((x) => x[1]))].sort();
    const dir = basename(join(f, '..'));
    tags.push({
      tag, id: tag, kind: madeOf.length ? 'recipe' : 'ingredient', fn: cls, name: cls, summary: notes, rootClass: null, props, madeOf, builtOn: null,
      events, ...(dir !== 'components' ? { family: rel.replace(/\/[^/]+$/, '') } : {}), source: `${rel}:${lineAt(nl, at)}`,
      code: { html: example || `<${tag}></${tag}>` }, slots: slotNames, tokens,
    });
  }
  return { lib: { tags, untagged: [] }, files };
}
