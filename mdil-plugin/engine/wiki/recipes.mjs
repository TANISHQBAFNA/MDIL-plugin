import { useGroups } from '../web.mjs';
import { settingsOf } from '../webQuery.mjs';
import { A, num } from './util.mjs';

const setText = (s, id) => settingsOf(s, id).map((x) => x.replace(' ← ', ' ← data: ')).join(', ');

function matchRuns(members, order) {
  const runs = [];
  for (let i = 0; i < members.length; i++) {
    if (members[i].label !== order[0]) continue;
    const run = [members[i]]; let k = 0;
    for (let j = i + 1; j < members.length; j++) {
      if (members[j].label === order[k]) { run.push(members[j]); continue; }
      if (k + 1 < order.length && members[j].label === order[k + 1]) { k++; run.push(members[j]); continue; }
      break;
    }
    if (k === order.length - 1) { runs.push(run); i += run.length - 1; }
  }
  return runs;
}
const insideOk = (want, got) => (want === 'a plain container' ? got.startsWith('a plain') : want === got);
export const orderParts = (order) => String(order).split('→').map((x) => x.trim().replace(/×n$/, ''));
/** Every place in the code where the parts sit together in this order. Approvals and recipe entries share it, so a recipe exists only where code shows it. */
export const runsOf = (groups, order, inside) => groups.filter((g) => insideOk(inside, g.inside)).flatMap((g) => matchRuns(g.members, order).map((run) => ({ g, run })));

export function confirmedRecipes(s) {
  const groups = useGroups(s);
  return s.ofType('proposal').filter((p) => A(p).status === 'confirmed').map((p) => {
    const order = orderParts(A(p).order);
    const inside = String(A(p).inside);
    const places = runsOf(groups, order, inside).map(({ g, run }) => ({ src: `${g.project}/${g.file}:${g.line}`, project: g.project, inside: g.inside, members: run.map((m) => ({ id: m.id, tag: m.label, how: String(A(m).how), src: m.src, settings: setText(s, m.id) })) }));
    return { id: p.id, lib: String(A(s.nodes.get(`project:${p.project}`) ?? {}).library ?? ''), name: String(A(p).name ?? p.label), ...(A(p).recipeId ? { recipeId: String(A(p).recipeId) } : {}), order, inside, parts: [...new Set(order)], places: places.sort((a, b) => num(a.src, b.src)), ...(A(p).decidedBy ? { decidedBy: String(A(p).decidedBy) } : {}) };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
