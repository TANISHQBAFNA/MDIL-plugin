// The five questions the MDIL web answers. Plain facts and plain counts; no ratings, picks or scores.

const A = (x                                     ) => (x.attrs ?? {})                           ;

/** Settings of one instance, as "attr=value" (written in the code) or "attr ← data expression". */
export function settingsOf(s       , inst        )           {
  return s.out(inst, 'configured-with').sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true })).map((c) => {
    const flag = A(c).ok === false ? ' (not in the list of values the library allows)' : '';
    if (A(c).mode === 'from-data') return `${s.nodes.get(c.to) .label} ← ${A(c).expr}${flag}`;
    const v = s.nodes.get(c.to) ; return `${s.nodes.get(s.out(v.id, 'value-of')[0].to) .label}=${v.label}${flag}`;
  });
}
export function locate(s       , inst        ) {
  const region = s.nodes.get(s.inn(inst, 'uses')[0].from) ;
  const screen = s.nodes.get(s.inn(region.id, 'contains')[0].from) ;
  const folder = s.nodes.get(s.inn(screen.id, 'contains')[0].from) ;
  return { region, screen, folder, project: s.nodes.get(s.inn(folder.id, 'contains')[0].from)  };
}
const bySrc = (a                              , b                              ) => `${a.src}`.localeCompare(`${b.src}`, 'en', { numeric: true }) || a.id.localeCompare(b.id, 'en', { numeric: true });

/** 1. Where is component X (a component node id) used: every project, folder, screen and region, with its settings. */
export function whereUsed(s       , id        )          {
  return [...s.inn(id, 'instance-of'), ...s.inn(id, 'hand-built-as')].map((e) => s.nodes.get(e.from) ).sort((a, b) => `${a.project}`.localeCompare(`${b.project}`) || bySrc(a, b)).map((inst) => {
    const { region, screen, folder, project } = locate(s, inst.id);
    // screens that show this one: build copies of it, and screens importing it when it is a shared module
    const alsoOn = [...s.inn(screen.id, 'copy-of'), ...s.inn(screen.id, 'imports')].map((x) => s.nodes.get(x.from) .label).sort();
    return { project: project.label, folder: folder.label, screen: screen.label, region: region.label, src: inst.src , how: String(A(inst).how), settings: settingsOf(s, inst.id), alsoOn };
  });
}

/** 2. Which components does screen Y use, region by region, and how do they nest. */
export function screenComponents(s       , screenId        )                                                                                                                        {
  const screen = s.nodes.get(screenId) ?? [...s.nodes.values()].find((x) => x.type === 'screen' && x.label === screenId);
  if (!screen) throw new Error(`no screen ${screenId}`);
  const item = (inst        )           => {
    const n = s.nodes.get(inst) ;
    return { tag: n.label, how: String(A(n).how), src: n.src , ...(A(n).slot ? { slot: String(A(n).slot) } : {}), settings: settingsOf(s, inst), children: s.inn(inst, 'nested-in').map((e) => e.from).sort((a, b) => bySrc(s.nodes.get(a) , s.nodes.get(b) )).map(item) };
  };
  const regions = s.out(screen.id, 'contains').map((e) => s.nodes.get(e.to) ).filter((r) => r.type === 'region').sort(bySrc).map((r) => {
    const insts = s.out(r.id, 'uses').map((e) => e.to);
    const inRegion = new Set(insts);
    const tops = insts.filter((i) => { const p = s.out(i, 'nested-in')[0]?.to; return !p || !inRegion.has(p); }).sort((a, b) => bySrc(s.nodes.get(a) , s.nodes.get(b) ));
    return { region: r.label, src: r.src , items: tops.map(item) };
  });
  const copySource = s.out(screen.id, 'copy-of')[0];
  if (copySource) return { ...screenComponents(s, copySource.to), screen, copies: [] };
  return { screen, regions, imports: s.out(screen.id, 'imports').map((e) => s.nodes.get(e.to) .label).sort(), copies: s.inn(screen.id, 'copy-of').map((e) => s.nodes.get(e.from) .label).sort() };
}

/** 3. Which components appear together (same region), summed over projects; optionally around one tag. */
export function together(s       , tag         ) {
  const sum = new Map                                                                                                            ();
  for (const e of s.edges.filter((x) => x.type === 'co-used-with')) {
    const a = s.nodes.get(e.from) .label, b = s.nodes.get(e.to) .label;
    if (tag && a !== tag && b !== tag) continue;
    const k = `${a}|${b}`; const v = sum.get(k) ?? { a, b, regions: 0, screens: 0, projects: new Set        (), example: `${e.project}/${e.src}` };
    v.regions += Number(A(e).regions); v.screens += Number(A(e).screens); v.projects.add(String(e.project)); sum.set(k, v);
  }
  return [...sum.values()].map((v) => ({ ...v, projects: [...v.projects].sort() })).sort((x, y) => y.regions - x.regions || x.a.localeCompare(y.a) || x.b.localeCompare(y.b));
}

/** 4. Recipes and ingredients never used as a component (and those only ever copied by hand). */
export function unused(s       ) {
  const tags = ['recipe', 'ingredient', 'base', 'item'].flatMap((t) => s.ofType(t)).filter((t) => !A(t).noTag).sort((a, b) => a.label.localeCompare(b.label));
  const real = (t       ) => s.inn(t.id, 'instance-of').length; const hand = (t       ) => s.inn(t.id, 'hand-built-as').length;
  const pick = (f                       ) => Object.fromEntries(['recipe', 'ingredient', 'base', 'item'].map((k) => [k, tags.filter((t) => t.type === k && f(t)).map((t) => t.label)]));
  return { never: pick((t) => !real(t) && !hand(t)), handBuiltOnly: pick((t) => !real(t) && hand(t) > 0) };
}

/** 5. What is built by hand that should be a tag (and groups that have exactly a recipe's parts). */
export function handBuilt(s       ) {
  const out = new Map                                                                                   ();
  for (const e of s.edges.filter((x) => x.type === 'hand-built-as')) {
    const tag = s.nodes.get(e.to) .label; const { screen, project } = locate(s, e.from);
    const v = out.get(tag) ?? { tag, places: 0, screens: new Set        (), examples: [] };
    v.places++; v.screens.add(`${project.label}: ${screen.label}`); if (v.examples.length < 2) v.examples.push(`${e.project}/${e.src}`); out.set(tag, v);
  }
  const recipes = s.edges.filter((x) => x.type === 'could-be-recipe').sort(bySrc).reduce((m, e) => {
    const k = `${e.project}/${e.src}`; m.set(k, [...(m.get(k) ?? []), s.nodes.get(e.to) .label]); return m;
  }, new Map                  ());
  return {
    tags: [...out.values()].map((v) => ({ ...v, screens: [...v.screens].sort(), shouldBe: v.tag.startsWith('(no tag) ') ? 'no tag exists: place the child tags side by side' : `<${v.tag}>` })).sort((a, b) => b.places - a.places || a.tag.localeCompare(b.tag)),
    recipeShaped: [...recipes].map(([at, rs]) => ({ at, recipes: rs.sort() })),
  };
}

export function counts(s       ) {
  const c = (xs                    ) => Object.fromEntries([...xs.reduce((m, x) => m.set(x.type, (m.get(x.type) ?? 0) + 1), new Map                ())].sort());
  return { nodes: c([...s.nodes.values()]), edges: c(s.edges) };
}
