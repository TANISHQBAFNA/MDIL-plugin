// Prototype mapper: reads working screen code and records, for every place a library component is used,
// which tag it is, how it got there (a tag, a render() call, a tag-building helper, or HTML built by hand from the
// component's classes), its settings and values, its order and nesting, and the behaviour wired around it.
// Library-agnostic: everything library-specific comes from the tag map (tagMap.ts) and the config.
// Deterministic: same files in, same JSON out (no timestamps, stable order).
import { readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { blankJsComments, extractBalanced, isRegexStart, skipQuoted, skipRegexLiteral } from './jsParser.mjs';

/** A screen-side function that builds a library tag: NAME('<id>', props, extra, inner). Positions are 0-based argument indexes. */

const JS = /\.(m?js|ts)$/;
const NOT_CALLS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'await', 'new', 'import', 'super']);
const BEHAVIOUR = /^(@|x-|on[a-z]|data-|aria-|hx-|v-|wire:)/;
const LAYOUT_ATTRS = new Set(['class', 'id', 'style', 'slot', 'hidden', 'role', 'tabindex', 'title', 'part']);
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'use', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'stop']);
const squash = (t        ) => { const s = t.replace(/\s+/g, ' ').trim(); return s.length > 60 ? `${s.slice(0, 57)}...` : s; };
const slug = (s        ) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Comma-separated segments at depth 0 between start and end (exclusive), skipping strings, regexes and brackets. */
export function splitTop(code        , start        , end        )                             {
  const out                             = []; let s = start; let i = start;
  while (i < end) {
    const ch = code[i];
    if (ch === '"' || ch === "'" || ch === '`') { i = skipQuoted(code, i); continue; }
    if (ch === '/' && isRegexStart(code, i)) { i = skipRegexLiteral(code, i); continue; }
    if (ch === '(' || ch === '[' || ch === '{') { i = extractBalanced(code, i, ch, ch === '(' ? ')' : ch === '[' ? ']' : '}').endIdx + 1; continue; }
    if (ch === ',') { out.push({ s, e: i }); s = i + 1; }
    i++;
  }
  if (code.slice(s, end).trim()) out.push({ s, e: end });
  return out;
}

function objectEntries(code        , open        )          {
  const close = extractBalanced(code, open, '{', '}').endIdx;
  return splitTop(code, open + 1, close).flatMap(({ s, e }) => {
    const seg = code.slice(s, e);
    const kv = /^\s*(?:(['"])([^'"]+)\1|([\w$]+))\s*:/.exec(seg);
    if (kv) return [{ key: kv[2] ?? kv[3], s: s + kv[0].length, e, text: code.slice(s + kv[0].length, e).trim() }];
    const sh = /^\s*([\w$]+)\s*$/.exec(seg);
    if (sh) return [{ key: sh[1], s, e, text: sh[1] }];
    const sp = /^\s*\.\.\.([\s\S]+)$/.exec(seg);
    if (sp) return [{ key: '...', s, e, text: sp[1].trim() }];
    return [];
  });
}

function literalOf(text        )                {
  const q = /^(['"])([\s\S]*)\1$/.exec(text);
  if (q && !q[2].includes(q[1])) return q[2];
  const t = /^`([^`]*)`$/.exec(text);
  if (t && !t[1].includes('${')) return t[1];
  if (/^(true|false|-?\d+(\.\d+)?)$/.test(text)) return text;
  return null;
}

export function mapPrototype(input            )           {
  const lib = input.library;
  const byTag = new Map(lib.tags.map((t) => [t.tag, t]));
  const byFn = new Map(lib.tags.map((t) => [t.fn, t]));
  const roots = new Map                (); // root class -> tag (or "(no tag) id")
  for (const t of lib.tags) if (t.rootClass) roots.set(t.rootClass, t.tag);
  for (const [id, cls] of Object.entries(lib.untaggedRoots ?? {})) if (cls && !roots.has(cls)) roots.set(cls, `(no tag) ${id}`);
  const kindOf = (tag        ) => byTag.get(tag)?.kind ?? 'untagged';
  const helpers = input.helpers ?? [];
  const screenPrefixes = Object.entries(input.screens).sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
  const screenOf = (f        ) => screenPrefixes.find(([, p]) => f === p || f.startsWith(`${p}/`))?.[0] ?? `shared: ${posix.dirname(f)}`;

  const uses        = [];
  const handParts = new Map                                                                  ();
  const importsOf = new Map                  ();
  const files = [...input.files].sort();

  for (const file of files) {
    const src = readFileSync(posix.join(input.root, file), 'utf8');
    const isJs = JS.test(file);
    const code = isJs ? blankJsComments(src) : src;
    const nl           = []; for (let i = 0; i < code.length; i++) if (code[i] === '\n') nl.push(i);
    const lineOf = (pos        ) => { let lo = 0, hi = nl.length; while (lo < hi) { const m = (lo + hi) >> 1; if (nl[m] < pos) lo = m + 1; else hi = m; } return lo + 1; };
    if (isJs) importsOf.set(file, [...code.matchAll(/(?:from|import)\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map((m) => posix.normalize(posix.join(posix.dirname(file), m[1]))).filter((f) => input.files.includes(f)).sort());
    const cands         = [];

    // 1. render() calls on a library function
    if (isJs) for (const m of code.matchAll(/\b([A-Za-z_$][\w$]*)\.render\s*\(/g)) {
      const t = byFn.get(m[1]); if (!t) continue;
      const open = m.index  + m[0].length - 1; const close = extractBalanced(code, open, '(', ')').endIdx;
      const arg = splitTop(code, open + 1, close)[0];
      const first = arg ? code.slice(arg.s, arg.e).trim() : '';
      const entries = first.startsWith('{') ? objectEntries(code, code.indexOf('{', arg .s)) : [];
      const rawSettings = first.startsWith('{') ? entries.map((e) => ({ key: e.key, text: e.text, literal: literalOf(e.text) })) : first ? [{ key: '...', text: first, literal: null }] : [];
      // behaviour patched onto the returned HTML: .replace('<button ', '<button data-act="x" ')
      const behaviour           = []; let k = close + 1;
      for (let r = /^\s*\.(?:replace|replaceAll)\s*\(/.exec(code.slice(k, k + 40)); r; r = /^\s*\.(?:replace|replaceAll)\s*\(/.exec(code.slice(k, k + 40))) {
        const o = k + r[0].length - 1; const c = extractBalanced(code, o, '(', ')').endIdx; const parts = splitTop(code, o + 1, c);
        const before = parts[0] ? code.slice(parts[0].s, parts[0].e) : ''; const after = parts[1] ? code.slice(parts[1].s, parts[1].e) : '';
        for (const a of after.matchAll(/([\w:@.-]+)="([^"]*)"/g)) if (!before.includes(a[0]) && BEHAVIOUR.test(a[1])) behaviour.push(`${a[1]}="${a[2].includes('${') ? '…' : a[2]}"`);
        k = c + 1;
      }
      cands.push({ start: m.index , end: k, tag: t.tag, how: 'render', line: lineOf(m.index ), rawSettings, behaviour, entries });
    }
    // 2. tag-building helpers: NAME('<id>', props, extra, inner)
    if (isJs) for (const h of helpers) for (const m of code.matchAll(new RegExp(`(?<![\\w$.])${h.name}\\(\\s*(['"])([a-z0-9-]+)\\1`, 'g'))) {
      const tag = `${h.tagPrefix}${m[2]}`; if (!byTag.has(tag)) continue;
      const open = m.index  + h.name.length; const close = extractBalanced(code, open, '(', ')').endIdx;
      const args = splitTop(code, open + 1, close); const argText = (i         ) => (i == null || !args[i] ? '' : code.slice(args[i].s, args[i].e).trim());
      const entriesAt = (i         ) => (i != null && argText(i).startsWith('{') ? objectEntries(code, code.indexOf('{', args[i].s)) : []);
      const entries = entriesAt(h.propsArg);
      const behaviour = entriesAt(h.extraArg).map((e) => `${e.key}${literalOf(e.text) === 'true' ? '' : `="${literalOf(e.text) ?? '…'}"`}`);
      const content = h.contentArg != null && args[h.contentArg] ? [args[h.contentArg].s, args[h.contentArg].e]                     : undefined;
      cands.push({ start: m.index , end: close + 1, tag, how: 'helper', line: lineOf(m.index ), rawSettings: entries.map((e) => ({ key: e.key, text: e.text, literal: literalOf(e.text) })), behaviour, entries, contentSpan: content });
    }
    // 3. markup: library tags, and plain elements carrying a component's root class (built by hand)
    const stack                                                                                   = [];
    const htmlRegion = new Map              ();
    const els                                                                              = []; const elOpen                    = [];
    let lastComment = '';
    for (const m of code.matchAll(/<!--([\s\S]*?)-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s*\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}|\s+[^\s<>=$]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+))?)*)\s*(\/?)>/g)) {
      if (m[1] != null) { if (!isJs) lastComment = squash(m[1]).slice(0, 50); continue; }
      if (m[2]) { // close tag: pop to the matching open
        const name = m[2].toLowerCase(); const at = stack.map((s) => s.name).lastIndexOf(name);
        if (at < 0) continue;
        for (const s of stack.splice(at)) if (s.c) s.c.end = Math.max(s.c.end, m.index  + m[0].length);
        for (const e of elOpen.splice(at)) e.end = m.index  + m[0].length;
        continue;
      }
      const name = m[3].toLowerCase(); const attrs = m[4] ?? ''; const start = m.index ; const openEnd = start + m[0].length;
      const attrList = [...attrs.matchAll(/([^\s<>=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>]+)))?/g)].map((a) => ({ name: a[1], value: a[2] ?? a[3] ?? a[4] ?? null }));
      const label = (() => { const id = attrList.find((a) => a.name === 'id')?.value; const al = attrList.find((a) => a.name === 'aria-label')?.value; return id && !id.includes('${') ? `#${id}` : al && !al.includes('${') ? `"${al}"` : undefined; })();
      let c                  ;
      if (!input.classOnly && byTag.has(name)) {
        const t = byTag.get(name) ; const rawSettings                      = []; const behaviour           = [];
        for (const a of attrList) {
          const bare = a.name.replace(/^(:|x-bind:)/, ''); const bound = bare !== a.name || (a.value ?? '').includes('${');
          if (t.props.some((p) => p.attr === bare)) rawSettings.push({ key: bare, text: a.value ?? 'true', literal: bound ? null : (a.value ?? 'true') });
          else if (BEHAVIOUR.test(a.name)) behaviour.push(a.value == null ? a.name : `${a.name}="${a.value.includes('${') ? '…' : squash(a.value)}"`);
          else if (!LAYOUT_ATTRS.has(bare) && !bare.startsWith('aria-')) rawSettings.push({ key: bare, text: a.value ?? 'true', literal: bound ? null : (a.value ?? 'true') });
        }
        c = { start, end: openEnd, tag: name, how: 'tag', line: lineOf(start), rawSettings, behaviour };
      } else {
        const cls = attrList.find((a) => a.name === 'class')?.value;
        const before = code.slice(Math.max(0, start - 24), start);
        if (cls && !/(replace|replaceAll|querySelector|querySelectorAll|closest|matches|startsWith|includes)\(\s*['"`]$/.test(before)) {
          const tokens = cls.split(/\s+/).filter(Boolean);
          const root = tokens.find((x) => roots.has(x));
          if (root) {
            const tag = roots.get(root) ; const t = byTag.get(tag);
            const rawSettings                      = [];
            for (const mod of tokens.filter((x) => x.startsWith(`${root}--`)).map((x) => x.slice(root.length + 2))) {
              const hits = (t?.props ?? []).filter((p) => p.kind === 'variant' && p.options.some((o) => slug(o) === mod));
              if (hits.length === 1) rawSettings.push({ key: hits[0].attr, text: mod, literal: hits[0].options.find((o) => slug(o) === mod)  });
            }
            const behaviour = attrList.filter((a) => BEHAVIOUR.test(a.name)).map((a) => (a.value == null ? a.name : `${a.name}="${a.value.includes('${') ? '…' : squash(a.value)}"`));
            c = { start, end: openEnd, tag, how: input.classOnly ? 'class' : 'hand-built', line: lineOf(start), rawSettings, behaviour, classes: tokens };
            if (input.classOnly) {
              // modifiers in a bound class (Alpine :class) depend on data; class names built from variables are not seen
              const bound = attrList.filter((a) => a.name === ':class' || a.name === 'x-bind:class').map((a) => a.value ?? '').join(' ');
              const mods = (r) => [...new Set([...bound.matchAll(new RegExp(`(?<![\\w-])${r}--([\\w-]+)`, 'g'))].map((x) => x[1]))];
              const boundOf = (r) => mods(r).map((x) => ({ key: 'modifier', text: x, literal: null }));
              c.rawSettings.push(...boundOf(root));
              // one element can be several components (class="card account-card"): each is counted, the first is the parent of what is inside
              for (const extra of tokens.filter((x) => x !== root && roots.has(x))) {
                const own = tokens.filter((x) => x.startsWith(`${extra}--`)).map((x) => ({ key: 'modifier', text: x.slice(extra.length + 2), literal: x.slice(extra.length + 2) }));
                cands.push({ start, end: openEnd, tag: roots.get(extra), how: 'class', line: c.line, rawSettings: [...own, ...boundOf(extra)], behaviour, twin: c });
              }
            }
          } else {
            for (const x of tokens) {
              const r = [...roots.keys()].filter((k) => x.startsWith(`${k}__`)).sort((a, b) => b.length - a.length)[0];
              if (!r) continue;
              const key = roots.get(r) ; const hp = handParts.get(key) ?? { classes: new Set        (), count: 0, example: `${file}:${lineOf(start)}` };
              hp.classes.add(x); hp.count++; handParts.set(key, hp);
            }
          }
        }
      }
      if (c) { const up = [...stack].reverse().find((x) => x.name !== 'template'); if (up && !up.c) c.inTag = { name: up.name, cls: up.cls ?? null, line: lineOf(up.start) }; if (c.how === 'tag') c.htmlSlot = attrList.find((a) => a.name === 'slot')?.value ?? null; cands.push(c); if (!isJs) { const up = [...stack].reverse().find((x) => x.name !== 'template'); const box = up && up.cls ? `${up.name}.${up.cls}` : undefined; htmlRegion.set(c, [...stack].reverse().find((s) => s.label)?.label ?? label ?? box ?? '(page)'); } }
      if (!m[5] && !VOID.has(name)) {
        stack.push({ name, c, start, label, cls: attrList.find((a) => a.name === 'class')?.value?.split(/\s+/).find((x) => x && !x.includes('$')) ?? null });
        const cls0 = attrList.find((a) => a.name === 'class')?.value?.split(/\s+/).find((x) => x && !x.includes('$'));
        const e = { start, end: openEnd, desc: `${name}${cls0 ? `.${cls0}` : ''}`, line: lineOf(start), cand: Boolean(c) }; els.push(e); elOpen.push(e);
      }
    }

    // classes set from script: el.className = 'root root--modifier'
    if (isJs) for (const m of code.matchAll(/\.className\s*=\s*(['"`])([^'"`$]*)\1/g)) {
      const tokens = m[2].split(/\s+/).filter(Boolean); const root = tokens.find((x) => roots.has(x)); if (!root) continue;
      const tag = roots.get(root) ; const t = byTag.get(tag); const rawSettings                      = [];
      for (const mod of tokens.filter((x) => x.startsWith(`${root}--`)).map((x) => x.slice(root.length + 2))) {
        const hits = (t?.props ?? []).filter((q) => q.kind === 'variant' && q.options.some((o) => slug(o) === mod));
        if (hits.length === 1) rawSettings.push({ key: hits[0].attr, text: mod, literal: hits[0].options.find((o) => slug(o) === mod)  });
      }
      cands.push({ start: m.index , end: m.index  + m[0].length, tag, how: 'hand-built', line: lineOf(m.index ), rawSettings, behaviour: [], classes: tokens });
    }
    // nesting: innermost candidate whose span contains this one
    cands.sort((a, b) => a.start - b.start || b.end - a.end);
    const open         = [];
    for (const c of cands) {
      if (c.twin) { c.parent = c.twin.parent; c.inTag = c.twin.inTag; continue; }
      while (open.length && open[open.length - 1].end <= c.start) open.pop();
      c.parent = open[open.length - 1];
      open.push(c);
    }
    // regions: top-level declarations (JS) or the nearest labelled ancestor / comment (HTML)
    const decls = isJs ? [...code.matchAll(/^[ \t]{0,2}(?:export\s+)?(?:async\s+)?(?:function\s*\*?\s*([\w$]+)|(?:const|let|var)\s+([\w$]+)\s*=)/gm)].map((m) => ({ pos: m.index , name: m[1] ?? m[2] })) : [];
    const loops = isJs ? [...code.matchAll(/\.(?:map|flatMap|forEach)\s*\(|\bArray\.from\s*\(|\bfor\s*\(/g)].map((m) => { const o = m.index  + m[0].length - 1; return [o, extractBalanced(code, o, '(', ')').endIdx]         ; }) : [];
    const forBodies = isJs ? [...code.matchAll(/\bfor\s*\([^)]*\)\s*\{/g)].map((m) => { const o = m.index  + m[0].length - 1; return [o, extractBalanced(code, o, '{', '}').endIdx]         ; }) : [];
    const calls = isJs ? [...code.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g)].filter((m) => !NOT_CALLS.has(m[1]) && !helpers.some((h) => h.name === m[1])).map((m) => { const o = m.index  + m[0].length - 1; return { name: m[1], o, c: extractBalanced(code, o, '(', ')').endIdx }; }) : [];
    for (const c of cands) {
      c.region = isJs ? ([...decls].reverse().find((d) => d.pos <= c.start)?.name ?? '(top level)') : htmlRegion.get(c.twin ?? c) ;
      const floor = c.parent?.start ?? -1;
      c.repeated = [...loops, ...forBodies].some(([o, e]) => o > floor && o < c.start && c.start < e);
      const p = c.parent;
      // the plain element (div, table row, ...) directly around it, inside its parent component: the layout glue
      c.box = els.filter((e) => !e.cand && e.start > floor && e.start < c.start && c.start < e.end).sort((a, b) => b.start - a.start)[0];
      c.slot = !p ? null : p.entries?.find((e) => c.start >= e.s && c.start < e.e)?.key ?? (p.contentSpan && c.start >= p.contentSpan[0] && c.start < p.contentSpan[1] ? 'content' : null);
      if (c.how === 'render') { // a helper this render() is passed to directly, e.g. act(button.render(...), 'cancel')
        const w = calls.filter((k) => k.o > floor && k.o < c.start && c.start < k.c).sort((a, b) => b.o - a.o)[0];
        if (w) {
          const args = splitTop(code, w.o + 1, w.c);
          if (args.some((a) => a.s + code.slice(a.s, a.e).search(/\S/) === c.start)) {
            const lits = args.map((a) => literalOf(code.slice(a.s, a.e).trim())).filter((x)              => x != null);
            c.behaviour.push(`${w.name}(…${lits.map((l) => `, '${l}'`).join('')})`);
          }
        }
      }
    }
    const siblingKey = (c      ) => `${c.parent ? `p${cands.indexOf(c.parent)}:${c.slot ?? ''}` : `r:${c.region}`}@${c.box?.start ?? ''}`;
    const seen = new Map                ();
    for (const c of cands) { const k = siblingKey(c); c.order = (seen.get(k) ?? 0) + 1; seen.set(k, c.order); }

    const base = uses.length;
    for (const c of cands) {
      const t = byTag.get(c.tag);
      const settings            = []; const slots           = [];
      for (const r of c.rawSettings) {
        if (r.key === '...') { settings.push({ name: '...', value: squash(r.text), bound: true, ok: true, note: 'spread' }); continue; }
        const p = t?.props.find((x) => x.name === r.key || x.property === r.key || x.attr === r.key);
        if (!p) {
          const hasChild = cands.some((k) => k.parent === c && k.slot === r.key) || /<[a-z]/i.test(r.text) || /\.render\(/.test(r.text);
          if (hasChild) slots.push(r.key);
          else settings.push({ name: r.key, value: squash(r.literal ?? r.text), bound: r.literal == null, ok: false, note: `not a setting of ${c.tag}` });
          continue;
        }
        const v = r.literal; let ok = true; let note                    ;
        if (v != null && p.kind === 'variant' && p.options.length && !p.options.includes(v)) { ok = false; note = `"${v}" is not one of ${p.options.join('|')}`; }
        if (v != null && p.kind === 'boolean' && !/^(true|false)$/.test(v)) { ok = false; note = `"${v}" is not true|false`; }
        settings.push({ name: p.attr, value: v ?? squash(r.text), bound: v == null, ok, ...(note ? { note } : {}) });
      }
      if (c.contentSpan && !slots.includes('content')) slots.push('content');
      uses.push({
        id: base + cands.indexOf(c) + 1, screen: screenOf(file), file, line: c.line, region: c.region ,
        tag: c.tag, kind: kindOf(c.tag), how: c.how, parent: c.parent ? base + cands.indexOf(c.parent) + 1 : null, slot: c.slot ?? null,
        container: c.box ? `${c.box.desc} @${c.box.line}` : null,
        order: c.order , repeated: c.repeated , settings, slots, behaviour: [...new Set(c.behaviour)],
        ...(c.htmlSlot ? { htmlSlot: c.htmlSlot } : {}), ...(c.inTag ? { inTag: c.inTag } : {}),
      });
    }
  }

  const screenNames = [...new Set(files.map(screenOf))].sort();
  const screens = screenNames.map((screen) => {
    const fs = files.filter((f) => screenOf(f) === screen);
    return { screen, files: fs, sharedModules: [...new Set(fs.flatMap((f) => importsOf.get(f) ?? []).filter((f) => screenOf(f) !== screen))].sort() };
  });
  const handBuiltParts = [...handParts].map(([tag, v]) => ({ tag, classes: [...v.classes].sort(), count: v.count, example: v.example })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  return summarise(lib, uses, screens, handBuiltParts);
}

/** Counts and checks over a list of uses (ids must be 1..n in order). Also used to rebuild a map from a stored web. */
export function summarise(lib         , uses       , screenList                                                                , handBuiltParts                                       = [])           {
  // ---- checks: report, never repair ----
  const ex = (u     ) => `${u.file}:${u.line}`;
  const notIn = new Map                                                                                        ();
  for (const u of uses) for (const s of u.settings.filter((x) => !x.ok)) {
    const k = `${u.tag} ${s.name} ${s.note}`; const v = notIn.get(k) ?? { tag: u.tag, setting: s.name, note: s.note , count: 0, example: ex(u) }; v.count++; notIn.set(k, v);
  }
  const hand = new Map               ();
  for (const u of uses.filter((x) => x.how === 'hand-built')) hand.set(u.tag, [...(hand.get(u.tag) ?? []), u]);
  const handBuilt = [...hand].map(([tag, us]) => ({
    tag, count: us.length, screens: [...new Set(us.map((u) => u.screen))].sort(), example: ex(us[0]),
    advice: tag.startsWith('(no tag) ') ? 'built by hand; the library has no tag for it: place the child tags side by side' : `built by hand, could be <${tag}>`,
  })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));

  // a group of sibling uses that contains everything a recipe is made of (fixed parts only), without the recipe
  const groups = new Map               ();
  for (const u of uses) { const k = `${u.parent ? `p${u.parent}:${u.slot ?? ''}` : `${u.file}#${u.region}`}@${u.container ?? ''}`; groups.set(k, [...(groups.get(k) ?? []), u]); }
  const coveredByRecipe                = [];
  for (const r of lib.tags.filter((t) => t.kind === 'recipe')) {
    const need = new Map                ();
    for (const m of r.madeOf) { if (m.when || !m.tag || m.count.startsWith('0')) continue; need.set(m.tag, (need.get(m.tag) ?? 0) + (Number.parseInt(m.count, 10) || 1)); }
    const allowed = new Set(r.madeOf.map((m) => m.tag).filter(Boolean));
    if ([...need.values()].reduce((a, b) => a + b, 0) < 2) continue; // two or more fixed parts, of one tag or several
    for (const [, g] of groups) {
      // exact: every sibling is a part of the recipe, and every fixed part is there (a partial overlap is not reported)
      if (g.some((u) => !allowed.has(u.tag))) continue;
      const have = new Map               (); for (const u of g) have.set(u.tag, [...(have.get(u.tag) ?? []), u]);
      if (g[0].parent && uses[g[0].parent - 1].tag === r.tag) continue;
      if (![...need].every(([tag, n]) => (have.get(tag)?.length ?? 0) >= n)) continue;
      const picked = [...g].sort((a, b) => a.id - b.id);
      const same = coveredByRecipe.find((x) => x.uses.join() === picked.map((u) => u.id).join());
      if (same) { same.recipes.push(r.tag); continue; }
      coveredByRecipe.push({ recipes: [r.tag], file: picked[0].file, line: picked[0].line, region: picked[0].region, parent: picked[0].parent, uses: picked.map((u) => u.id), matched: [...have].map(([t, us]) => `${t}×${us.length}`) });
    }
  }
  coveredByRecipe.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  for (const r of coveredByRecipe) r.recipes.sort();

  const used = new Set(uses.map((u) => u.tag));
  const screens = screenList.map((sc) => {
    const us = uses.filter((u) => u.screen === sc.screen);
    const how                         = {}; for (const u of us) how[u.how] = (how[u.how] ?? 0) + 1;
    return { ...sc, uses: us.length, distinctTags: new Set(us.map((u) => u.tag)).size, how };
  });
  const files = screenList.flatMap((sc) => sc.files);
  const screenNames = screenList.map((sc) => sc.screen);
  const countHow = (h     ) => uses.filter((u) => u.how === h).length;
  return {
    schemaVersion: '1.0.0',
    counts: {
      files: files.length, screens: screenNames.filter((s) => !s.startsWith('shared: ')).length, uses: uses.length,
      tagUses: countHow('tag'), renderUses: countHow('render'), helperUses: countHow('helper'), handBuiltUses: countHow('hand-built'),
      distinctTags: used.size, settings: uses.reduce((n, u) => n + u.settings.length, 0),
      settingsNotInLibrary: [...notIn.values()].reduce((n, v) => n + v.count, 0), coveredByRecipe: coveredByRecipe.length,
    },
    screens, uses,
    checks: {
      settingsNotInLibrary: [...notIn.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag) || a.setting.localeCompare(b.setting)),
      handBuilt,
      handBuiltParts,
      coveredByRecipe,
      unusedRecipes: lib.tags.filter((t) => t.kind === 'recipe' && !used.has(t.tag)).map((t) => t.tag),
      unusedIngredients: lib.tags.filter((t) => t.kind === 'ingredient' && !used.has(t.tag)).map((t) => t.tag),
    },
  };
}
