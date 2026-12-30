// The one hand-written overlay: confirmed recipes in system/approvals.json, laid over proposal nodes.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadStore } from './graph.mjs';
import { useGroups } from './web.mjs';
import { orderParts, runsOf } from './wiki/recipes.mjs';

const approvalsFile = (h) => join(h.dir, 'system', 'approvals.json');
export const approvalsOf = (h) => (existsSync(approvalsFile(h)) ? JSON.parse(readFileSync(approvalsFile(h), 'utf8')) : {});
const normOrder = (x) => String(x ?? '').split('→').map((t) => t.trim().replace(/×n$/, '')).join('→');

function approvalTarget(s, groups, id, v) {
  if (s.nodes.has(id) || !v.matches) return s.nodes.get(id);
  const scope = /^proposal:([^/]+)\//.exec(id)?.[1];
  const inScope = (p) => !scope || p.project === scope || (s.nodes.get(`project:${p.project}`))?.attrs?.product === scope;
  const same = (p) => normOrder(p.attrs?.order) === normOrder(v.matches.order) && (v.matches.inside == null || String(p.attrs?.inside) === String(v.matches.inside));
  const hits = [...s.nodes.values()].filter((p) => p.type === 'proposal' && inScope(p) && same(p)).sort((a, b) => a.id.localeCompare(b.id));
  if (hits.length) return hits[0];
  if (!scope) return undefined;
  // no proposal (seen once, or not among the commonest): the recipe still needs a place in the code
  const inside = v.matches.inside ?? 'a plain container';
  const at = runsOf(groups(), orderParts(v.matches.order), inside).map(({ g }) => g.project).filter((project) => inScope({ project })).sort()[0];
  if (!at) return undefined;
  const n = { k: 'n', id, type: 'proposal', label: v.name ?? id, project: at, attrs: { order: v.matches.order, inside } };
  s.add(n);
  return n;
}

/**
 * s.unapplied lists the approvals (other than rejections) that match nothing in the mapped code, so `status` and `refresh` can say so.
 * A scoped read passes `reading` with a store already narrowed to it: the match then comes from code that reader sees, and another client's recipes stay out.
 */
export function applyApprovals(s, ap, reading) {
  let g; const groups = () => (g ??= useGroups(s));
  s.unapplied = [];
  for (const [id, v] of Object.entries(ap.proposals ?? {})) {
    if (reading?.visibleLayer && !reading.visibleLayer(v.layer)) continue;
    if (reading && String(v.layer ?? '').startsWith('client:') && v.layer !== `client:${reading.client}`) continue;
    if (reading && String(v.layer ?? '').startsWith('project:') && !s.nodes.has(v.layer)) continue;
    const n = approvalTarget(s, groups, id, v);
    if (n) n.attrs = { ...(n.attrs ?? {}), status: v.status, ...(v.name ? { name: v.name } : {}), ...(v.recipeId ? { recipeId: v.recipeId } : {}), ...(v.decidedBy ? { decidedBy: v.decidedBy } : {}), ...(v.layer ? { layer: v.layer } : {}) };
    else if (v.status !== 'rejected') s.unapplied.push(v.name ? `${id} (${v.name})` : id);
  }
  return s;
}

export const loadWeb = (h) => applyApprovals(loadStore(h.graph), approvalsOf(h));

/** One line for `status` and `refresh` about approvals that made no entry; '' when all did. */
export function approvalsNote(h) {
  if (!existsSync(approvalsFile(h)) || !existsSync(join(h.graph, 'parts'))) return '';
  try {
    const lost = loadWeb(h).unapplied;
    return lost.length ? `Approvals with no recipe (nothing in the mapped code matches): ${lost.join(', ')}. Check the id and "matches" in system/approvals.json.` : '';
  } catch (e) { return `system/approvals.json could not be read: ${e.message}`; }
}
