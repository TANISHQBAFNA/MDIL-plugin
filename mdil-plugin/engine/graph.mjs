// Content-addressed graph store: one JSONL part per library, theme, or project.
import { writeAtomic } from './lock.mjs';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const line = (x) => JSON.stringify(x);

export function writePart(storeDir, part) {
  mkdirSync(join(storeDir, 'parts'), { recursive: true });
  const dedupe = (xs) => [...new Map(xs.map((x) => [x.id, x])).values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const file = join(storeDir, 'parts', `${part.name}.jsonl`);
  writeAtomic(file, [...dedupe(part.nodes), ...dedupe(part.edges)].map(line).join('\n') + '\n');
  return file;
}

export function loadStore(storeDir) {
  const nodes = new Map(); const edgeMap = new Map();
  const dir = join(storeDir, 'parts');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.jsonl')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) {
    for (const l of readFileSync(join(dir, f), 'utf8').split('\n')) {
      if (!l) continue; const x = JSON.parse(l);
      if (x.k === 'n') { if (!nodes.has(x.id)) nodes.set(x.id, x); } else if (!edgeMap.has(x.id)) edgeMap.set(x.id, x);
    }
  }
  return makeStore([...nodes.values()], [...edgeMap.values()]);
}

export function makeStore(nodeList, edgeList) {
  const nodes = new Map(nodeList.map((x) => [x.id, x]));
  const edges = edgeList.filter((e) => nodes.has(e.from) && nodes.has(e.to));
  const outIdx = new Map(); const inIdx = new Map();
  for (const x of edges) { outIdx.set(x.from, [...(outIdx.get(x.from) ?? []), x]); inIdx.set(x.to, [...(inIdx.get(x.to) ?? []), x]); }
  const byType = new Map(); for (const x of nodes.values()) byType.set(x.type, [...(byType.get(x.type) ?? []), x]);
  return {
    nodes, edges,
    out: (id, type) => (outIdx.get(id) ?? []).filter((x) => !type || x.type === type),
    inn: (id, type) => (inIdx.get(id) ?? []).filter((x) => !type || x.type === type),
    ofType: (type) => byType.get(type) ?? [],
    add: (n) => { nodes.set(n.id, n); byType.set(n.type, [...(byType.get(n.type) ?? []), n]); },
  };
}
