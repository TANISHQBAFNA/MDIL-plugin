// Internal links of each entry are the markdown links found in its text.
import { posix } from 'node:path';

export function collectLinks(entries) {
  // links of each entry = markdown links found in its text
  const byPath = new Map(entries.map((e) => [e.path, e.id]));
  for (const e of entries) {
    const ids = new Set        ();
    for (const mm of e.text.matchAll(/\]\(([^)#\s]+\.md)\)/g)) { const id = byPath.get(posix.normalize(posix.join(posix.dirname(e.path), mm[1]))); if (id && id !== e.id) ids.add(id); }
    e.links = [...ids].sort();
  }
  return entries;
}
