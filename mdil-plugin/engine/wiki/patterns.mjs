import { useGroups } from '../web.mjs';
import { A, collapse, distinctPlaces, num, slug } from './util.mjs';

export function patternEntries(s, keep = () => true) {
  const out = [];
  const nest = new Map();
  for (const i of s.ofType('instance').filter((x) => keep(String(x.project)))) {
    const kids = s.inn(i.id, 'nested-in').map((e) => s.nodes.get(e.from));
    if (!kids.length || i.label.startsWith('(no tag)')) continue;
    const bySlot = new Map();
    for (const k of kids) { const sl = String(A(k).slot ?? ''); bySlot.set(sl, [...(bySlot.get(sl) ?? []), k.label]); }
    const parts = [...bySlot].sort((a, b) => a[0].localeCompare(b[0])).map(([sl, ks]) => `${sl ? `[${sl}] ` : ''}${collapse(ks).join(' + ')}`);
    const title = `${i.label} contains ${parts.join('; ')}`;
    const x = nest.get(title) ?? { id: `pattern:${slug(title)}`, title, kind: 'nesting', places: [] };
    x.places.push({ src: `${i.project}/${i.src}`, how: [i, ...kids].some((n) => A(n).how === 'hand-built') ? 'includes hand-built markup' : 'coded' });
    nest.set(title, x);
  }
  const seq = new Map();
  for (const g of useGroups(s).filter((x) => keep(x.project))) {
    const c = collapse(g.members.map((m) => m.label)); if (c.length < 2) continue;
    const title = `${c.join(' → ')}, in ${g.inside.replace(/ @\d+$/, '')}`;
    const x = seq.get(title) ?? { id: `pattern:${slug(title)}`, title, kind: 'sequence', places: [] };
    x.places.push({ src: `${g.project}/${g.file}:${g.line}`, how: g.members.some((n) => A(n).how === 'hand-built') ? 'includes hand-built markup' : 'coded' });
    seq.set(title, x);
  }
  // src is 'project/file:line'
  const placesOf = (x) => [...new Set(x.places.map((p) => p.src))];
  const countOf = (x) => distinctPlaces(s, placesOf(x).map((src) => ({ project: src.slice(0, src.indexOf('/')), src: src.slice(src.indexOf('/') + 1) })));
  for (const x of nest.values()) if (countOf(x) >= 2) { x.places = x.places.sort((a, b) => num(a.src, b.src)); out.push(x); }
  const slotOf = (host) => [...nest.values()].filter((n) => n.title.startsWith(`${host} contains `));
  for (const x of seq.values()) {
    if (countOf(x) < 2) continue;
    const inside = x.title.split(', in ').slice(1).join(', in ');
    const members = x.title.split(', in ')[0].split(' → ').map((m) => m.replace(/ ×\d+$/, '')).sort().join('+');
    const dup = slotOf(inside.split('[')[0]).find((n) => n.title.split(' contains ')[1].replace(/\[[^\]]*\] /g, '').split(' + ').map((m) => m.replace(/ ×\d+$/, '')).sort().join('+') === members && countOf(n) >= 2);
    if (dup && out.includes(dup)) { dup.also = x.title; dup.alsoPlaces = x.places; continue; }
    out.push({ ...x, places: x.places.sort((a, b) => num(a.src, b.src)) });
  }
  return out.map((x) => ({ ...x, count: countOf(x) })).sort((a, b) => a.title.localeCompare(b.title));
}
