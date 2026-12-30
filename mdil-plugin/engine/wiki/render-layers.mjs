// Layer overviews, layer order, and the top map.
import { A, num } from './util.mjs';
import { LAYER_RULE, VERSION_RULE, ISOLATION_TEXT } from './rules.mjs';

const KINDS = ['recipe', 'ingredient', 'base', 'item'];
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;


export function renderLayers(c) {
  const { s, info, scope, entries, E, add, tags, confirmed, vers, pairTo, sharedModule, screens, listedScreens, folders, projects, libs, modes, meta, scoped, scopedClient, clientIds, productIds, carriers, libTagMap, libKeyOf, cid, projLib, patterns, rid, dsDir, libDir, implDir, layerDir, productName, clientName, projCtx, projLabel, recipeLayer, layerName, pinText, source, stub, L, compLink, nodeLink, tagSet, projOfSrc, screenOfSrc, compPath, coreRef, themeOfMode, modeSrc, libOfProject, modesOf, modeValues, valueLine, patProjects } = c;
  // ---- the five layers of knowledge ----
  const inst = s.ofType('instance'); const codedN = inst.filter((i) => A(i).how !== 'hand-built').length; const handN = inst.length - codedN;
  const layerText                           = {
    components: [`${tags.length} components in ${plural(libs.length, 'library')}. ${confirmed.length} confirmed MDIL recipes.`, '',
      ...libs.flatMap((l) => [`## ${L('layer:components', l.id, l.label)}`, '', ...KINDS.flatMap((k) => { const ts = tags.filter((t) => t.type === k && (carriers.get(t.id) ?? []).includes(l.label)); return ts.length ? [`- ${k}s: ${ts.map((t) => L('layer:components', cid(t), t.label)).join(', ')}`] : []; }), '']),
      '## Confirmed MDIL recipes', '', ...confirmed.map((c) => `- ${L('layer:components', rid.get(c.id) , c.name)}: ${c.order.join(' → ')}, in ${c.inside} (${layerName(recipeLayer(c))} layer)`)],
    usage: [`${plural(projects.length, 'project')}, ${plural(folders.length, 'folder')}, ${plural(screens.length, 'screen')}, ${plural(s.ofType('region').length, 'region')}, ${plural(inst.length, 'use')}.`, ''],
    patterns: [`${patterns.length} recurring combinations (2 or more places): ${patterns.filter((p) => p.kind === 'nesting').length} nesting, ${patterns.filter((p) => p.kind === 'sequence').length} sequences. ${patterns.filter((p) => new Set(patProjects(p).map((x) => meta(x)?.product)).size > 1).length} are seen in more than one product.`, '', ...patterns.map((p) => `- ${L('layer:patterns', p.id, p.title)} (${p.count} places; ${[...new Set(patProjects(p).map((x) => productName(meta(x)?.product)))].sort().join(', ')})`)],
    rules: [],
    gaps: [],
  };
  for (const p of projects) { layerText.usage.push(`## ${L('layer:usage', p.id)} · ${`(${projCtx(p.id.slice(8))})`}`); for (const f of s.out(p.id, 'contains').map((e) => s.nodes.get(e.to) ).filter((n) => n.type === 'folder')) { const scs = listedScreens(f.id); layerText.usage.push(`- ${L('layer:usage', f.id, `${f.project}/${f.label}`)}: ${scs.map((x) => L('layer:usage', `screen:${x.project}/${x.label}`, x.label)).join(', ')}`); } layerText.usage.push(''); }
  const sets = s.ofType('setting').filter((x) => A(x).inLibrary !== false);
  layerText.rules.push(`Components: ${tags.length}. Settings: ${sets.length}, of which ${sets.filter((x) => A(x).options?.length).length} have a fixed list of values. Made-of rules: ${s.edges.filter((e) => e.type === 'made-of' && s.nodes.get(e.from)?.type !== 'proposal').length}.`, '', '## Values each library allows, per component', '');
  for (const t of tags) {
    const fixed = s.out(t.id, 'has-setting').map((e) => s.nodes.get(e.to) ).filter((p) => A(p).options?.length);
    if (fixed.length) layerText.rules.push(`- ${L('layer:rules', cid(t), `${A(t).libName}/${t.label}@${A(t).version}`)}: ${fixed.map((p) => `${p.label} = ${(A(p).options            ).join(' | ')}`).join('; ')}`);
  }
  layerText.rules.push('', '## Child rules (ITEMS, SLOTS, NESTED, content areas)', '');
  for (const t of tags) {
    const r = A(t).placement                        ; if (!r) continue;
    const pfx = (t.label.includes('-') && !/^recipes?-/i.test(t.label)) ? t.label.split('-')[0] : 'core';
    const bits = [r.items ? `items: ${r.items.child}${r.items.panel ? ` (inside ${pfx}-dropdown-container)` : ''}` : '', r.slots.length ? `slots: ${r.slots.map((x) => x.name + (x.tag ? `=${x.tag}` : '')).join(', ')}` : '', r.nested.length ? `inner: ${r.nested.join(', ')}` : '', r.referenceContent || r.html.some((h) => /content/.test(h.name)) ? 'content area: any content' : ''].filter(Boolean);
    if (bits.length) layerText.rules.push(`- ${L('layer:rules', cid(t), `${A(t).libName}/${t.label}@${A(t).version}`)}: ${bits.join('; ')}`);
  }
  const byTag = new Map                  ();
  for (const e of s.edges.filter((x) => x.type === 'hand-built-as')) { const n = s.nodes.get(e.to) ; const t = nodeLink('layer:gaps', n).replace(/^\[([^\]]*)\]/, `[${A(n).libName}/$1@${A(n).version}]`); byTag.set(t, [...(byTag.get(t) ?? []), `${e.project}/${e.src}`]); }
  layerText.gaps.push(`${handN} uses are hand-built markup that matches a library component (of ${inst.length} uses).`, '', '## Hand-built markup, by the component it matches (A–Z)', '');
  for (const [t, ps] of [...byTag].sort((a, b) => a[0].localeCompare(b[0]))) { const u = [...new Set(ps)].sort(num); layerText.gaps.push(`- ${t}: ${ps.length} (${u.slice(0, 3).join(', ')}${u.length > 3 ? ', …' : ''})`); }
  const crGroups = new Map                     (); for (const e of s.edges.filter((x) => x.type === 'could-be-recipe')) { const k = `${e.project}/${e.src}`; crGroups.set(k, (crGroups.get(k) ?? new Set()).add(nodeLink('layer:gaps', s.nodes.get(e.to) ))); }
  layerText.gaps.push('', `## Groups of parts that are exactly the parts of a library recipe (${crGroups.size})`, '', ...[...crGroups].sort((a, b) => num(a[0], b[0])).map(([k, v]) => `- ${k}: ${[...v].sort().join(', ')}`));
  const props = s.ofType('proposal').sort((a, b) => num(a.id, b.id));
  layerText.gaps.push('', `## Recurring combinations of existing parts with no library recipe (${props.length})`, '', ...props.map((p) => { const places = A(p).places ?? confirmed.find((c) => c.id === p.id)?.places.length ?? 0; return `- ${A(p).status === 'confirmed' && rid.has(p.id) ? L('layer:gaps', rid.get(p.id) , String(A(p).name)) : `${p.project}/${p.label}`}: ${A(p).order}, in ${A(p).inside} (${places} places) · ${A(p).status}`; }));
  for (const l of Object.keys(layerText)) E.get(`layer:${l}`) .text = [`# ${l[0].toUpperCase()}${l.slice(1)} layer`, '', 'Source: derived from every mapped library and project', '', ...layerText[l]].join('\n') + '\n';

  // ---- layer order ----
  E.get('layer:order') .text = ['# Layer order', '', 'Source: registry.json · the layer each library, product, client and project belongs to', '',
    'Knowledge sits in four layers, from base to most specific:', '',
    '1. Core: a component library at one version (its components, properties, recipes, tokens). Several versions of one library sit side by side; each component has one entry per version.',
    '2. Product: what is shared across one product (its projects, confirmed recipes and patterns).',
    '3. Client: one client\'s layer (its theme and tokens, its own recipes, its changes to product patterns, its content rules).',
    '4. Project: one delivery. It uses one version of a library and at most one client.', '',
    `**${LAYER_RULE}**`, '', `**${VERSION_RULE}**`, '',
    'Every entry starts with a Source line naming its layer, path and version.', '',
    `Client isolation (registry setting \`isolation\`, now \`${info.isolation}\`): ${ISOLATION_TEXT[info.isolation]}`, '',
    '## Layers in this knowledge base', '',
    `- Core: ${libs.map((l) => L('layer:order', l.id, l.label)).join(', ') || 'none'}`,
    `- Products: ${productIds.map((x) => L('layer:order', `product:${x}`, productName(x))).join(', ') || 'none'}`,
    `- Clients: ${clientIds.map((x) => L('layer:order', `client:${x}`, clientName(x))).join(', ') || 'none'}`,
    `- Projects: ${projects.map((p) => `${L('layer:order', p.id, String(p.label))} (uses ${A(p).library}${meta(p.id.slice(8))?.client ? `, client ${clientName(meta(p.id.slice(8)) .client)}` : ''})`).join(', ') || 'none'}`, ''].join('\n');

  // ---- top map ----
  const m = ['# MDIL: MDIL', '', `Shared component knowledge base: component libraries, the products and clients that use them, and each delivery project. Built only from code${confirmed.length ? ' (plus approvals.json for confirmed recipes)' : ''}. Every entry starts with its source layer, path and version, and links to related entries.`, '',
    ...(scoped ? [`Read for project **${scoped.name}**: core ${libOfProject(scoped.id)}, product ${productName(scoped.product)}${scoped.client ? `, client ${clientName(scoped.client)}` : ''} and the project itself. Isolation: ${info.isolation}.`, ''] : scope?.client ? [`Read for client **${clientName(scope.client)}**: core, every product, its own client layer. Isolation: ${info.isolation}.`, ''] : []),
    `## ${L('map', 'layer:order', 'Layer order')}`, '', 'Core → product → client → project. ' + LAYER_RULE, `Client isolation: ${info.isolation}.`, '',
    '## Libraries (core, every mapped version)', '', ...(libs.length ? libs.map((l) => `- ${L('map', l.id, l.label)}: ${plural((libTagMap.get(l.label) ?? new Map()).size, 'component')}${E.has(`tokens:${l.label}`) ? ` · ${L('map', `tokens:${l.label}`, 'tokens')}` : ''}`) : ['- none mapped yet']), '',
    '## Products', '', ...(productIds.length ? productIds.map((x) => `- ${L('map', `product:${x}`, productName(x))}: ${projects.filter((p) => meta(p.id.slice(8))?.product === x).map((p) => L('map', p.id, String(p.label))).join(', ') || 'no projects yet'}`) : ['- none recorded']), '',
    '## Clients', '', ...(clientIds.length ? clientIds.map((x) => `- ${L('map', `client:${x}`, clientName(x))}: ${plural(modes.filter((md) => A(md).client === x).length, 'token mode')} · ${plural(projects.filter((p) => meta(p.id.slice(8))?.client === x).length, 'project')}`) : ['- none recorded']), '',
    '## Projects', '', ...(projects.length ? projects.map((p) => `- ${L('map', p.id, String(p.label))}: ${projCtx(p.id.slice(8))} · ${A(p).library}${(meta(p.id.slice(8))?.loads ?? []).filter((x) => !String(A(p).library).endsWith(`@${x.version}`)).map((x) => ` · WARNING: code loads ${x.version} from ${x.from}/`).join('')}`) : ['- none mapped yet']), '',
    '## Confirmed recipes', '', ...(confirmed.length ? confirmed.map((c) => `- ${L('map', rid.get(c.id), c.name)}: ${c.order.join(' → ')} (${layerName(recipeLayer(c))})`) : ['- none recorded']), '',
    '## Five layers of knowledge', '',
    `- ${L('map', 'layer:components')}: every library's components and confirmed recipes`,
    `- ${L('map', 'layer:usage')}: projects, folders, screens, each use with its settings`,
    `- ${L('map', 'layer:patterns')}: ${patterns.length} recurring combinations, each listing every product and project it is seen in`,
    `- ${L('map', 'layer:rules')}: components, settings and values each library allows; child rules`,
    `- ${L('map', 'layer:gaps')}: hand-built markup that matches a component; combinations with no recipe`, ''];
  E.get('map') .text = m.join('\n');

}
