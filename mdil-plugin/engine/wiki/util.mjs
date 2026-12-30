import { cmpVer } from '../semver.mjs';

export const A = (x) => (x.attrs ?? {});
export const num = (a, b) => a.localeCompare(b, 'en', { numeric: true });
export const collapse = (xs) => xs.filter((x, i) => x !== xs[i - 1]);
export const slug = (s) => {
  const x = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (x.length <= 90) return x;
  let h = 0x811c9dc5; for (const c of x) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
  return `${x.slice(0, 80).replace(/-$/, '')}-${h.toString(16).padStart(8, '0')}`;
};
/** How many of these places are distinct code: a file that is byte-identical in two projects counts once. */
export function distinctPlaces(s, places) { // places: [{ project (id), src: 'file:line' }]
  const seen = new Map(); const keys = new Set();
  for (const p of places) {
    const at = p.src.lastIndexOf(':'); const file = p.src.slice(0, at);
    const hash = A(s.nodes.get(`file:${p.project}/${file}`) ?? {}).hash ?? `${p.project}/${file}`;
    const here = `${p.project}|${p.src}`; const nth = (seen.get(here) ?? 0) + 1; seen.set(here, nth); // two uses on one line stay two
    keys.add(`${hash}${p.src.slice(at)}#${nth}`);
  }
  return keys.size;
}
export const libTags = (s) => ['recipe', 'ingredient', 'base', 'item'].flatMap((k) => s.ofType(k)).filter((t) => !A(t).noTag).sort((a, b) => a.label.localeCompare(b.label) || cmpVer(String(A(a).version), String(A(b).version)) || a.id.localeCompare(b.id));
