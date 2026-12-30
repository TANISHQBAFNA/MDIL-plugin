// What changed between versions of one library, as facts read from the library parts of the graph.
// A pair is two neighbouring versions of the same library name (by version order). Tags are matched by tag name;
// a removed tag and an added tag are one rename when their settings are identical. No advice, no ratings.

import { cmpKey, cmpVer, nameOf, verOf } from './semver.mjs';

const A = (x                                     ) => (x.attrs ?? {})                       ;

const show = (v         ) => (v === undefined || v === '' || v === null ? '(none)' : JSON.stringify(v));
export const libraryKeys = (s       ) => s.ofType('library').map((l) => l.label).sort(cmpKey);
export function snapshots(s       , key        )                       {
  const out = new Map                 ();
  for (const e of s.out(`library:${key}`, 'contains')) {
    const t = s.nodes.get(e.to) ; if (A(t).noTag) continue;
    const settings = new Map                 ();
    for (const h of s.out(t.id, 'has-setting')) { const p = s.nodes.get(h.to) ; const a = A(p); settings.set(p.label, { attr: p.label, kind: String(a.kind ?? ''), type: String(a.valueType ?? ''), def: show(a.default), options: ((a.options ?? [])            ).slice(), use: String(a.use ?? '') }); }
    const pl = A(t).placement                                              ;
    out.set(t.label, { id: t.id, label: t.label, ver: String(A(t).version ?? verOf(key)), fromLib: A(t).verFrom === 'library', settings, events: ((A(t).events ?? [])            ).slice().sort(), slots: [...new Set([...((A(t).slots ?? [])            ), ...(pl?.slots ?? []).map((x) => x.name)])].sort(), tokens: ((A(t).tokens ?? [])            ).slice().sort() });
  }
  return out;
}
const list = (xs          , n = 12) => (xs.length <= n ? xs.join(', ') : `${xs.slice(0, n).join(', ')}, … (${xs.length - n} more)`);
const setSig = (x         ) => `${x.kind}|${x.type}|${x.options.join(',')}|${x.def}`;
/** Facts about one component between two versions of it. */
export function diffTag(a         , b         )           {
  const f           = [];
  // a version only counts as a fact when the code declares it for the component; a library version used as a stand-in is not
  if (a.ver !== b.ver && !(a.fromLib && b.fromLib)) f.push(`component version ${a.ver} → ${b.ver}`);
  const A_ = [...a.settings.keys()].sort(), B_ = [...b.settings.keys()].sort();
  const gone = A_.filter((k) => !b.settings.has(k)), fresh = B_.filter((k) => !a.settings.has(k));
  const renamed = new Map                ();
  for (const g of gone) {
    const x = a.settings.get(g) ; const cand = fresh.filter((n) => !([...renamed.values()].includes(n)) && ((x.options.length && b.settings.get(n) .options.join() === x.options.join() && b.settings.get(n) .kind === x.kind) || (x.use && b.settings.get(n) .use === x.use)));
    if (cand.length === 1) renamed.set(g, cand[0]);
  }
  for (const g of gone) f.push(renamed.has(g) ? `setting ${g} renamed to ${renamed.get(g)}` : `setting ${g} removed`);
  for (const n of fresh) if (![...renamed.values()].includes(n)) { const x = b.settings.get(n) ; f.push(`setting ${n} added (${x.type || x.kind}${x.def !== '(none)' ? `, default ${x.def}` : ''}${x.options.length ? `, values ${x.options.join(' | ')}` : ''})`); }
  for (const k of A_.filter((x) => b.settings.has(x))) {
    const x = a.settings.get(k) , y = b.settings.get(k) ;
    if (x.def !== y.def) f.push(`setting ${k}: default ${x.def} → ${y.def}`);
    const add = y.options.filter((o) => !x.options.includes(o)), del = x.options.filter((o) => !y.options.includes(o));
    if (add.length) f.push(`setting ${k}: value${add.length > 1 ? 's' : ''} added ${add.join(', ')}`);
    if (del.length) f.push(`setting ${k}: value${del.length > 1 ? 's' : ''} removed ${del.join(', ')}`);
    if (x.type !== y.type && x.type && y.type) f.push(`setting ${k}: type ${x.type} → ${y.type}`);
  }
  for (const [what, p, q] of [['events', a.events, b.events], ['slots', a.slots, b.slots], ['tokens', a.tokens, b.tokens]]         ) {
    const add = q.filter((x) => !p.includes(x)), del = p.filter((x) => !q.includes(x));
    if (add.length) f.push(`${what} added: ${list(add)}`);
    if (del.length) f.push(`${what} removed: ${list(del)}`);
  }
  return f;
}
/** The "Breaking" bullets of a CHANGELOG.md, by version. */
export function breakingChanges(text) {
  const out = []; let version; let breaking = false; let item;
  for (const line of text.split(/\r?\n/)) {
    const v = /^##\s+\[?v?(\d+(?:\.\d+)+)/.exec(line);
    if (v) { version = v[1]; breaking = false; item = undefined; continue; }
    if (/^###\s/.test(line)) { breaking = /breaking/i.test(line); item = undefined; continue; }
    if (!version || !breaking) continue;
    const bullet = /^[-*]\s+(.*)/.exec(line);
    if (bullet) { item = { version, text: bullet[1].trim() }; out.push(item); }
    else if (item && /^\s+\S/.test(line)) item.text += ` ${line.trim()}`;
  }
  return out;
}

/** The same changelog interval for wiki pages and scoped exports. */
export function breakingFor(s, key, previous, visible = () => true) {
  return (s.nodes.get(`library:${key}`)?.attrs?.breaking ?? []).filter(({ version, text }) =>
    (previous ? cmpVer(version, verOf(previous)) > 0 : cmpVer(version, verOf(key)) === 0)
    && cmpVer(version, verOf(key)) <= 0 && visible(text));
}

export function libraryVersions(s       )                    {
  const byName = new Map                  ();
  for (const k of libraryKeys(s)) byName.set(nameOf(k), [...(byName.get(nameOf(k)) ?? []), k]);
  return [...byName].sort((x, y) => x[0].localeCompare(y[0])).map(([name, keys]) => {
    keys.sort(cmpKey); const snaps = new Map(keys.map((k) => [k, snapshots(s, k)]));
    const pairs              = [];
    for (let i = 1; i < keys.length; i++) {
      const A0 = snaps.get(keys[i - 1]) , B0 = snaps.get(keys[i]) ;
      const removed = [...A0.keys()].filter((k) => !B0.has(k)).sort(), added = [...B0.keys()].filter((k) => !A0.has(k)).sort();
      const renamed           = []; const usedAdd = new Set        ();
      const sig = (t         ) => [...t.settings.values()].sort((p, q) => p.attr.localeCompare(q.attr)).map((x) => `${x.attr}:${setSig(x)}`).join(';');
      for (const r of removed) {
        const x = A0.get(r) ; if (!x.settings.size) continue;
        const cand = added.filter((n) => !usedAdd.has(n) && sig(B0.get(n) ) === sig(x));
        const claims = removed.filter((o) => A0.get(o) .settings.size && sig(A0.get(o) ) === sig(x));
        if (cand.length === 1 && claims.length === 1) { usedAdd.add(cand[0]); renamed.push({ tag: cand[0], id: B0.get(cand[0]) .id, fromId: x.id, fromTag: r, facts: diffTag(x, B0.get(cand[0]) ) }); }
      }
      const renamedFrom = new Set(renamed.map((c) => c.fromTag ));
      const changed           = []; let unchanged = 0;
      for (const [label, b] of [...B0].sort((p, q) => p[0].localeCompare(q[0]))) {
        const a = A0.get(label); if (!a) continue;
        if (a.id === b.id) { unchanged++; continue; }
        const facts = diffTag(a, b); if (!facts.length) { unchanged++; continue; }
        changed.push({ tag: label, id: b.id, fromId: a.id, facts });
      }
      pairs.push({ from: keys[i - 1], to: keys[i],
        added: added.filter((n) => !usedAdd.has(n)).map((n) => ({ tag: n, id: B0.get(n) .id, facts: [] })),
        removed: removed.filter((n) => !renamedFrom.has(n)).map((n) => ({ tag: n, id: A0.get(n) .id, facts: [] })),
        renamed: renamed.sort((p, q) => p.tag.localeCompare(q.tag)), changed, unchanged });
    }
    return { name, keys, pairs };
  });
}
export const sameName = (a       , b       ) => a.label === b.label;
export { cmpVer };

/** What happens to one component in every later library version of its name, one step at a time (renames are followed). */
export function laterVersions(s       , name        , tag        , fromKey        )          {
  const v = libraryVersions(s).find((x) => x.name === name); if (!v) return [];
  const out          = []; let cur = tag;
  for (const p of v.pairs) {
    if (cmpKey(p.from, fromKey) < 0) continue;
    const ch = p.changed.find((c) => c.tag === cur); const rn = p.renamed.find((c) => c.fromTag === cur); const rm = p.removed.find((c) => c.tag === cur);
    if (ch) out.push({ from: p.from, to: p.to, how: 'changed', id: ch.id, tag: cur, facts: ch.facts });
    else if (rn) { out.push({ from: p.from, to: p.to, how: 'renamed', id: rn.id, tag: rn.tag, facts: rn.facts }); cur = rn.tag; }
    else if (rm) { out.push({ from: p.from, to: p.to, how: 'removed', facts: [] }); break; }
    else out.push({ from: p.from, to: p.to, how: 'same', tag: cur, facts: [] });
  }
  return out;
}
