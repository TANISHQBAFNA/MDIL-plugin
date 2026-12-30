// Usage-layer entries: recipes, screens, patterns, products, clients, projects, folders.
import { screenComponents, settingsOf } from '../webQuery.mjs';
import { nameOf } from '../semver.mjs';
import { isPin } from '../pins.mjs';
import { A } from './util.mjs';
import { LAYER_RULE, VERSION_RULE, ISOLATION_TEXT } from './rules.mjs';

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;


export function renderUsage(ctx) {
  const { s, info, scope, entries, E, add, tags, confirmed, vers, pairTo, sharedModule, screens, listedScreens, folders, projects, libs, modes, meta, scoped, scopedClient, clientIds, productIds, carriers, libTagMap, libKeyOf, cid, projLib, patterns, rid, dsDir, libDir, implDir, layerDir, productName, clientName, projCtx, projLabel, recipeLayer, layerName, pinText, source, stub, L, compLink, nodeLink, tagSet, projOfSrc, screenOfSrc, compPath, coreRef, themeOfMode, modeSrc, libOfProject, modesOf, modeValues, valueLine, patProjects } = ctx;
  // ---- confirmed recipe entries ----
  for (const c of confirmed) {
    const me = rid.get(c.id) ; const layer = recipeLayer(c);
    const codedPlaces = c.places.filter((p) => p.members.every((m) => m.how !== 'hand-built'));
    const handPlaces = c.places.filter((p) => p.members.some((m) => m.how === 'hand-built'));
    const lib = c.lib; const react = info.libraries[lib]?.adapter === 'react';
    const o = [`# ${c.name}`, '', source(layer, 'approvals.json', lib), '', `Confirmed MDIL recipe (${c.id}${c.decidedBy ? `, ${c.decidedBy}` : ''}). Not a library component: a combination of ${lib} components recorded in MDIL, in the ${layerName(layer)} layer.`, '',
      `- Parts, in order: ${c.order.map((t) => compLink(me, t, c.lib)).join(' → ')}`, `- Placed in: ${c.inside}`, ''];
    const ex = codedPlaces[0] ?? c.places[0];
    if (ex) {
      o.push('## Code (from the real components, with the settings of one coded use)', '', react ? '```tsx' : '```html');
      const host = c.inside.startsWith('a plain') ? null : /^([^[]+)(?:\[([^\]]+)\])?/.exec(c.inside) .slice(1);
      o.push(host ? `<${host[0]}>${host[1] ? (react ? ` {/* ${host[1]} */}` : ` <!-- ${host[1]} -->`) : ''}` : '<div>');
      for (const m of ex.members) {
        const attrs = settingsOf(s, m.id).filter((x) => !x.includes(' ← ')).map((x) => ` ${x.replace(/=(.*)$/, '="$1"')}`).join('');
        o.push(react ? `  <${m.tag}${attrs} />` : `  <${m.tag}${attrs}></${m.tag}>`);
      }
      o.push(host ? `</${host[0]}>` : '</div>', '```', '');
    }
    o.push(`## Where it appears (${c.places.length} places: ${codedPlaces.length} coded, ${handPlaces.length} with hand-built markup)`, '');
    for (const p of c.places) o.push(`- ${p.src} · ${projLabel(p.project)} · ${p.inside}`, ...p.members.map((m) => `  - ${m.tag} · ${m.src} · ${m.how === 'hand-built' ? `hand-built markup that matches ${m.tag}` : `coded (${m.how})`}${m.settings ? ` · ${m.settings}` : ''}`));
    o.push('', `## Core components used (${c.parts.length}, as the recipe lists them)`, '', `These are components of ${lib}; the recipe only combines them.`, '', ...c.parts.map((t) => `- ${coreRef(me, t, c.lib)}`));
    E.get(me) .text = o.join('\n') + '\n';
  }

  // ---- screen entries ----
  for (const sc of screens) {
    const me = `screen:${sc.project}/${sc.label}`; const pm = meta(String(sc.project));
    const v = screenComponents(s, sc.id);
    const folder = s.nodes.get(s.inn(sc.id, 'contains')[0]?.from ?? '');
    const all             = []; const walk = (it          ) => { all.push(it); it.children.forEach(walk); }; v.regions.forEach((r) => r.items.forEach(walk));
    const coded = all.filter((x) => x.how !== 'hand-built'); const hand = all.filter((x) => x.how === 'hand-built');
    const o = [`# ${sc.project}/${sc.label}`, '', source(`project:${sc.project}`, `${pm?.root ?? ''}/${sc.label}`, libOfProject(String(sc.project))), '',
      `Screen${A(sc).kind ? ` (${A(sc).kind})` : ''} in ${folder ? L(me, folder.id, `${folder.project}/${folder.label}`) : sc.project} · project ${L(me, `project:${sc.project}`, pm?.name ?? String(sc.project))}${v.imports.length ? ` · loads ${v.imports.map((m) => L(me, `screen:${sc.project}/${m}`, m)).join(', ')}` : ''}`, ''];
    const copyOf = s.out(sc.id, 'copy-of')[0]; if (copyOf) o.push(`Copy of ${L(me, `screen:${sc.project}/${s.nodes.get(copyOf.to) .label}`, s.nodes.get(copyOf.to) .label)}.`, '');
    o.push(`${coded.length} coded component uses; ${hand.length} are hand-built markup that matches a library component.`, '');
    const pl = libOfProject(String(sc.project)); const desc = (it          ) => `${compLink(me, it.tag, pl)}${it.slot ? ` [${it.slot}]` : ''} · ${it.src} · ${it.how === 'hand-built' ? `hand-built markup that matches ${it.tag}` : `coded (${it.how})`}${it.settings.length ? ` · ${it.settings.map((x) => x.replace(' ← ', ' ← data: ')).join(', ')}` : ''}`;
    const sig = (it          )         => `${it.tag}|${it.slot ?? ''}|${it.how}|${it.settings.join(',')}|${it.children.map(sig).join(';')}`;
    const line = (items            , d        )           => {
      const out           = [];
      for (let i = 0; i < items.length;) {
        let j = i + 1; while (j < items.length && sig(items[j]) === sig(items[i])) j++;
        const n = j - i; const srcs = items.slice(i, j).map((x) => x.src);
        out.push(`${'  '.repeat(d)}- ${desc(items[i]).replace(` · ${items[i].src} · `, ` · ${n > 1 && srcs[n - 1] !== items[i].src ? `${items[i].src} … ${srcs[n - 1]}` : items[i].src} · `)}${n > 1 ? ` · ×${n} identical` : ''}`, ...line(items[i].children, d + 1));
        i = j;
      }
      return out;
    };
    for (const r of v.regions) { o.push(`## ${r.region} (${r.src})`, ''); o.push(...line(r.items, 0)); o.push(''); }
    { const tagsUsed = [...new Set(all.map((x) => x.tag))].filter((x) => !x.startsWith('(no tag)')).sort((x, y) => x.localeCompare(y));
      if (tagsUsed.length) o.push(`## Core components used (${tagsUsed.length}, A–Z)`, '', `This screen is built from components of ${pl}; it places them and does not define them. Properties, tokens and rules are in each component's entry.`, '', ...tagsUsed.map((t) => `- ${coreRef(me, t, pl)}`), ''); }
    const files = new Set(s.out(sc.id, 'contains').map((e) => s.nodes.get(e.to) ).filter((n) => n.type === 'file').map((n) => n.label));
    const conf = confirmed.map((c) => ({ c, ps: c.places.filter((p) => p.project === sc.project && files.has(p.src.slice(String(sc.project).length + 1, p.src.lastIndexOf(':')))) })).filter((x) => x.ps.length);
    if (conf.length) o.push('## Confirmed recipes on this screen', '', ...conf.map((x) => `- ${L(me, rid.get(x.c.id), x.c.name)}: ${x.ps.map((p) => p.src).join(', ')}`), '');
    E.get(me) .text = o.join('\n');
  }

  // ---- pattern entries: one entry, every product and project it is seen in ----
  for (const p of patterns) {
    const me = p.id; const n = p.count; const listed = new Set(p.places.map((x) => x.src)).size;
    const pids = patProjects(p); const prods = [...new Set(pids.map((x) => meta(x)?.product).filter(Boolean)            )].sort();
    const tagsIn = [...new Set(p.title.replace(/ contains |, in /g, ' ').replace(/\[[^\]]*\]/g, ' ').split(/ → | \+ |; | /).map((x) => x.replace(/×\d+$/, '').trim()).filter((x) => tagSet.has(x)))];
    const o = [`# ${p.title}`, '', `Source: derived from code in ${pids.map((x) => `project ${meta(x)?.name ?? x}`).join(', ')} · ${p.libKey}`, '',
      `Recurring ${p.kind === 'nesting' ? 'nesting: a component with components inside it' : 'sequence: components placed one after another in one container'}, seen in ${n} places.`, '',
      `- Products: ${prods.map((x) => L(me, `product:${x}`, productName(x))).join(', ')}`,
      `- Projects: ${pids.map((x) => `${L(me, `project:${x}`, meta(x)?.name ?? x)}${meta(x)?.client ? ` (client ${L(me, `client:${meta(x) .client}`, clientName(meta(x) .client))})` : ''}`).join(', ')}`, '',
      `## Core components used (${tagsIn.length})`, '', `These are components of ${p.libKey}; the pattern only describes how they recur together.`, '', ...tagsIn.map((t) => `- ${coreRef(me, t, String(p.libKey))}`), '', `## Where it appears (${n}${listed > n ? `; ${listed} listed, identical files counted once` : ''})`, ''];
    for (const x of p.places) {
      const sc = screenOfSrc(x.src); const pid = projOfSrc(x.src);
      o.push(`- ${sc ? L(me, `screen:${pid}/${sc.label}`, x.src) : x.src} · ${meta(pid)?.name ?? pid} · product ${productName(meta(pid)?.product)}${meta(pid)?.client ? ` · client ${clientName(meta(pid) .client)}` : ''} · ${x.how}${p.alsoPlaces?.some((y) => y.src === x.src) ? ' · parts placed in order' : ''}`);
    }
    if (p.also) o[4] += ` Also read as a sequence in the same slot: "${p.also.replace(/, in .*$/, '')}".`;
    const seqName = (p.also ?? p.title).split(', in ')[0];
    const conf = confirmed.filter((c) => c.order.join(' → ') === seqName && c.lib === p.libKey);
    if (conf.length) o.push('', `Confirmed recipe: ${conf.map((c) => L(me, rid.get(c.id) , c.name)).join(', ')}`);
    E.get(me) .text = o.join('\n') + '\n';
  }

  // ---- product entries ----
  for (const id of productIds) {
    const me = `product:${id}`; const ps = projects.filter((p) => meta(p.id.slice(8))?.product === id);
    const clients = clientIds.filter((c) => (info.clients[c].products ?? []).includes(id) || ps.some((p) => meta(p.id.slice(8))?.client === c));
    const pats = patterns.filter((p) => patProjects(p).some((x) => meta(x)?.product === id));
    const rs = confirmed.filter((c) => recipeLayer(c) === `product:${id}`);
    const o = [`# ${info.products[id].name}`, '', source(`product:${id}`, 'registry.json', [...new Set(ps.map((p) => String(A(p).library)))].join(', ') || 'no library pinned yet'), '',
      `Product. ${plural(ps.length, 'project')} mapped; ${plural(clients.length, 'client')} recorded for it.`, '',
      '## Projects', '', ...(ps.length ? ps.map((p) => `- ${L(me, p.id, String(p.label))} · library ${A(p).library}${meta(p.id.slice(8))?.client ? ` · client ${L(me, `client:${meta(p.id.slice(8)) .client}`, clientName(meta(p.id.slice(8)) .client))}` : ' · no client'}`) : ['- none mapped yet']), '',
      '## Library pins', '', ...(Object.keys(info.products[id].pins ?? {}).length ? Object.entries(info.products[id].pins ).sort().map(([n, v]) => `- ${n} ${v} (product layer)`) : ['- none: its projects use their own pin, their client\'s pin or the core default']), '',
      '## Clients', '', ...(clients.length ? clients.map((c) => `- ${L(me, `client:${c}`, clientName(c))}`) : ['- none recorded']), '',
      `## Confirmed recipes in this product's layer (${rs.length})`, '', ...(rs.length ? rs.map((c) => `- ${L(me, rid.get(c.id) , c.name)}: ${c.order.join(' → ')}`) : ['- none recorded']), '',
      `## Patterns seen in its projects (${pats.length}, A–Z)`, '', ...pats.map((p) => `- ${L(me, p.id, p.title)}${patProjects(p).some((x) => meta(x)?.product !== id) ? ` · also in ${[...new Set(patProjects(p).map((x) => meta(x)?.product).filter((x) => x && x !== id)            )].map(productName).join(', ')}` : ''}`), ''];
    E.get(me) .text = o.join('\n');
  }

  // ---- client entries: only that client's own layer ----
  for (const id of clientIds) {
    const me = `client:${id}`; const c = info.clients[id];
    const own = modes.filter((m) => A(m).client === id);
    const ps = projects.filter((p) => meta(p.id.slice(8))?.client === id);
    const rs = confirmed.filter((x) => recipeLayer(x) === `client:${id}`);
    const tokNames = new Set(own.flatMap((m) => modeValues(m).map((v) => v.label)));
    const readers = tags.filter((t) => (A(t).tokens ?? []).some((x        ) => tokNames.has(x)));
    const o = [`# ${c.name}`, '', source(`client:${id}`, own.length ? [...new Set(own.map(modeSrc))].join(', ') : 'registry.json', [...new Set([...ps.map((p) => String(A(p).library)), ...own.map((m) => info.themes.find((t) => s.inn(m.id, 'contains').some((e) => e.from === `theme:${t.id}`))?.library ?? '')].filter(Boolean))].join(', ') || 'no library pinned yet'), '',
      `Client. This entry holds the client's own layer only: its theme and token changes, its own recipes, its changes to product patterns and its content rules. ${LAYER_RULE}`, '',
      `- Products: ${(c.products ?? []).length ? (c.products ?? []).map((x) => L(me, `product:${x}`, productName(x))).join(', ') : 'none recorded'}`,
      `- Projects: ${ps.length ? ps.map((p) => L(me, p.id, String(p.label))).join(', ') : 'none mapped yet'}`,
      `- Isolation: ${ISOLATION_TEXT[info.isolation]}`,
      `- Library pins: ${Object.keys(c.pins ?? {}).length ? Object.entries(c.pins ).sort().map(([n, v]) => `${n} ${v} (client layer)`).join(', ') : 'none recorded'}`, '',
      `## Theme and tokens (${own.length} mode block${own.length === 1 ? '' : 's'} in code)`, ''];
    if (own.length) for (const m of own) o.push(`- ${m.label} · ${m.src} · for ${themeOfMode(m)?.library ?? 'no library'}: ${modeValues(m).map(valueLine).join(', ')}`);
    else o.push('- none in the mapped code yet');
    o.push('');
    if (readers.length) o.push(`## Components that read these tokens (${readers.length}, A–Z)`, '', readers.map((t) => L(me, cid(t), `${A(t).libName}/${t.label}@${A(t).version}`)).join(', '), '');
    o.push(`## Own recipes (${rs.length})`, '', ...(rs.length ? rs.map((x) => `- ${L(me, rid.get(x.id) , x.name)}: ${x.order.join(' → ')}`) : ['- none recorded']), '',
      '## Changes to product patterns', '', '- none recorded', '', '## Content rules', '', '- none recorded', '');
    E.get(me) .text = o.join('\n');
  }

  // ---- project and folder entries ----
  for (const p of projects) {
    const me = p.id; const pid = p.id.slice(8); const pm = meta(pid); const fs = s.out(p.id, 'contains').map((e) => s.nodes.get(e.to) ).filter((n) => n.type === 'folder');
    const inst = s.ofType('instance').filter((i) => i.project === pid);
    const o = [`# ${p.label}`, '', source(`project:${pid}`, String(A(p).root), String(A(p).library)), '',
      `Project \`${pid}\` (one delivery) · ${A(p).files} files mapped · ${inst.filter((i) => A(i).how !== 'hand-built').length} coded component uses; ${inst.filter((i) => A(i).how === 'hand-built').length} are hand-built markup that matches a library component.`, '',
      `## Library version`, '', `${L(me, `library:${A(p).library}`, String(A(p).library))} · decided by the ${(() => { const x = info.pins?.[pid]; return x && isPin(x) ? `${x.layer} layer: ${x.why}` : 'project layer'; })()}`, '', VERSION_RULE, '',
      `## Layers it reads, most specific first`, '', `${LAYER_RULE}`, '',
      `1. Project: this folder's code (${A(p).root})`,
      `2. Client: ${pm?.client ? `${L(me, `client:${pm.client}`, clientName(pm.client))} (pinned)${info.clients[pm.client]?.pins?.[nameOf(String(A(p).library))] ? ` · pins ${nameOf(String(A(p).library))} ${info.clients[pm.client].pins [nameOf(String(A(p).library))]}` : ''}` : 'none (not delivered for one client)'}`,
      `3. Product: ${pm?.product ? `${L(me, `product:${pm.product}`, productName(pm.product))}${info.products[pm.product]?.pins?.[nameOf(String(A(p).library))] ? ` · pins ${nameOf(String(A(p).library))} ${info.products[pm.product].pins [nameOf(String(A(p).library))]}` : ''}` : 'none recorded'}`,
      `4. Core: ${L(me, `library:${A(p).library}`, String(A(p).library))} (this version)${E.has(`tokens:${A(p).library}`) ? ` and its ${L(me, `tokens:${A(p).library}`, 'tokens')}` : ''}`, '',
      ...(pm?.client ? [`Isolation: ${ISOLATION_TEXT[info.isolation]}`, ''] : []), '## Folders', ''];
    for (const f of fs) {
      const scs = listedScreens(f.id);
      o.push(`- ${L(me, f.id, f.label)}: ${scs.map((x) => L(me, `screen:${x.project}/${x.label}`, x.label)).join(', ')}`);
    }
    E.get(me) .text = o.join('\n') + '\n';
  }
  for (const f of folders) {
    const me = f.id; const scs = listedScreens(f.id);
    const o = [`# ${f.project}/${f.label}`, '', source(`project:${f.project}`, `${meta(String(f.project))?.root ?? ''}/${A(f).path}`, libOfProject(String(f.project))), '', `Folder \`${A(f).path}\` in ${L(me, `project:${f.project}`, meta(String(f.project))?.name)}`, '', '## Screens', '', ...scs.map((x) => `- ${L(me, `screen:${x.project}/${x.label}`, x.label)}${A(x).kind ? ` (${A(x).kind})` : ''}`)];
    E.get(me) .text = o.join('\n') + '\n';
  }

}
