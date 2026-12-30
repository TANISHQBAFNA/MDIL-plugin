// Layer 4, rules: which core tag may sit inside which core parent. Every rule is read from code, never written by hand:
//   items.js ITEMS  (child-tag rules: a list host reads its item tags), SLOTS (named slots, some filled by one tag),
//   nested.ts NESTED (a child tag of an inner component's name configures it), specs.json (HTML properties, inner text property),
//   REFERENCE.md examples (child tags shown inside a tag; "inner HTML here becomes the content property"),
//   and nesting that real coded uses show (the project parts of the web).
// A parent whose code lets any content in (generic containers, text inside a tag) is open: any child is allowed, and it is listed as such.
import { readSpecs } from './specs.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const kebab = (s        ) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const esc = (s        ) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const OPEN_COMMENT = /<!--\s*inner HTML here becomes the (\S+) property\s*-->/;

/** Read the component library child rules. `itemsFile` is src/elements/items.js; nested.ts sits beside it; specs and REFERENCE are optional extras. */
export async function readPlacement(itemsFile        , specsFile         , referenceFile         , prefixIn         )                     {
  const mod = await import(pathToFileURL(itemsFile).href); const ITEMS = mod.ITEMS ?? {}; const SLOTS = mod.SLOTS ?? {}  // older core-ds versions have no SLOTS table;
  const nestedFile = join(dirname(itemsFile), 'nested.ts');
  let NESTED                           = {};
  try { NESTED = (await import(pathToFileURL(nestedFile).href)).NESTED; } catch { /* no NESTED table: no rules from it */ }
  const specs                                                                                           = specsFile ? readSpecs(specsFile) : [];
  const tags = specs.map((s) => s.tag);
  const inferPrefix = () => {
    const first = tags.find((t) => !/^recipes?-/i.test(t) && t.includes('-'));
    return first ? first.split('-')[0] : 'core';
  };
  const prefix = prefixIn || inferPrefix();
  const isRecipeTag = (t        ) => t.startsWith(`${prefix}-recipe-`) || /^recipes?-/i.test(t);
  const idOf = (tag        ) => tag.replace(new RegExp(`^(?:${esc(prefix)}-(?:recipe-)?|recipes?-)`, 'i'), '');
  const tagOf = (id        ) => { const hit = tags.filter((t) => idOf(t) === id); return hit.length === 1 ? hit[0] : hit.find((t) => !isRecipeTag(t)) ?? `${prefix}-${id}`; };
  const ref                         = {};
  const headingTagRe = new RegExp(`^### .*\`<((?:${esc(prefix)}|recipes?)-[a-zA-Z0-9-]+)>\``, 'i');
  const childTagRe = new RegExp(`<((?:${esc(prefix)}|recipes?)-[a-zA-Z0-9-]+)`, 'gi');
  if (referenceFile) {
    let cur                = null; let lang                = null; const buf           = [];
    for (const l of readFileSync(referenceFile, 'utf8').split('\n')) {
      const h = headingTagRe.exec(l); if (h) { cur = h[1]; continue; }
      const f = /^```(\w*)/.exec(l);
      if (f && lang == null) { lang = f[1]; buf.length = 0; continue; }
      if (f && lang != null) { if (cur && lang === 'html' && ref[cur] == null) ref[cur] = buf.join('\n'); lang = null; continue; }
      if (lang != null) buf.push(l);
    }
  }
  const out            = { tags: {}, sources: [itemsFile, nestedFile, specsFile, referenceFile].filter((x)              => Boolean(x)) };
  for (const s of specs) {
    const id = idOf(s.tag);
    const slots             = [];
    for (const [k, v] of Object.entries(SLOTS[id] ?? {})) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      const prop = s.props.find((p) => p.name === k);
      slots.push({ name: prop?.attr ?? kebab(k), tag: (v                    ).tag ? tagOf((v                   ).tag) : null, open: true });
    }
    if (typeof SLOTS[id]?.rest === 'string') slots.push({ name: kebab(SLOTS[id].rest          ), tag: null, open: true });
    const html = s.props.filter((p) => /\bHTML\b|\bmarkup\b/i.test(p.use ?? '')).map((p) => ({ name: p.attr, property: p.name, desc: (p.use ?? '').split(/(?<=\.)\s/)[0] }));
    const r = ref[s.tag] ?? '';
    const kids = [...new Set([...r.matchAll(childTagRe)].map((m) => m[1]).filter((k) => k !== s.tag))];
    out.tags[s.tag] = {
      items: ITEMS[id] ? { child: ITEMS[id].child === '*' ? '*' : tagOf(ITEMS[id].child), panel: Boolean(ITEMS[id].panel) } : null,
      slots,
      nested: (NESTED[id] ?? []).map(tagOf),
      html,
      inner: s.inner ?? null,
      referenceChildren: kids,
      referenceContent: OPEN_COMMENT.test(r),
    };
  }
  return out;
}

// ---------- deciding one placement ----------

const A = (x                                     ) => (x.attrs ?? {})                       ;

/** Rules of one parent tag as stored on its library node. */
export const rulesOf = (s       , parent        )                  => (A(s.nodes.get(parent) ?? s.ofType('recipe').concat(s.ofType('ingredient'), s.ofType('base'), s.ofType('item')).find((n) => n.label === parent) ?? {}).placement                        ) ?? null;

/** Is `child` allowed directly inside `parent` (in `slot`, if the code shows one)? */
export function placementVerdict(s       , parent        , child        , slot               , seen                          )          {
  const r = rulesOf(s, parent);
  if (!r) return { ok: true, open: true, why: `${parent} has no child rules`, allowed: [] };
  const prefix = /^recipes?-/i.test(parent) ? (s.ofType('ingredient')[0]?.label.split('-')[0] ?? 'core') : (parent.split('-')[0] || 'core');
  const allowed = new Map                (); // child -> where the rule comes from
  const add = (t        , from        ) => { if (!allowed.has(t)) allowed.set(t, from); };
  if (r.items) { if (r.items.child === '*') return { ok: true, open: true, why: `${parent} reads every child tag (ITEMS child '*')`, allowed: [] }; add(r.items.child, 'ITEMS'); if (r.items.panel) add(`${prefix}-dropdown-container`, 'ITEMS panel'); }
  for (const sl of r.slots) if (sl.tag) add(sl.tag, `SLOTS ${sl.name}`);
  for (const n of r.nested) add(n, 'NESTED');
  for (const c of r.referenceChildren) add(c, 'REFERENCE example');
  for (const c of seen.get(parent) ?? []) add(c, 'coded use');
  const list = [...allowed.keys()].sort();
  // open: the code lets any content in
  const openSlot = r.slots.some((sl) => !sl.tag && (!slot || sl.name === slot));
  const openHtml = r.html.some((h) => !r.slots.some((sl) => sl.tag && sl.name === h.name) && !/tags|avatars|items/.test(h.name));
  const open = r.referenceContent || openSlot || openHtml;
  if (slot && r.slots.some((sl) => sl.tag && sl.name === slot)) {
    const want = r.slots.find((sl) => sl.tag && sl.name === slot) .tag ;
    return { ok: child === want, open: false, why: `${parent}[${slot}] is filled by ${want} (SLOTS)`, allowed: [want] };
  }
  if (allowed.has(child)) return { ok: true, open, why: `${child} is listed for ${parent} (${allowed.get(child)})`, allowed: list };
  if (open) return { ok: true, open: true, why: `${parent} takes any content (a content/HTML area)`, allowed: list };
  if (!list.length) return { ok: true, open: true, why: `${parent} has no child rules, so it is not constrained`, allowed: list };
  return { ok: false, open: false, why: `${parent} takes only ${list.map((t) => `${t} (${allowed.get(t)})`).join(', ')}`, allowed: list };
}

/** Nesting shown by real coded uses: parent tag -> child tags, both coded (never hand-built). */
export function codedNesting(s       )                           {
  const m = new Map                     ();
  for (const e of s.edges.filter((x) => x.type === 'nested-in')) {
    const c = s.nodes.get(e.from) , p = s.nodes.get(e.to) ;
    if (A(c).how === 'hand-built' || A(p).how === 'hand-built') continue;
    if (p.label.startsWith('(no tag) ')) continue;
    (m.get(p.label) ?? m.set(p.label, new Set()).get(p.label) ).add(c.label);
  }
  return m;
}

