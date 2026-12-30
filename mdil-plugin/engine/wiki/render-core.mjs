// Core-layer entries: libraries, versions, tokens, components.
import { adapterOf } from '../adapters.mjs';
import { whereUsed } from '../webQuery.mjs';
import { cmpKey, cmpVer, nameOf, verOf } from '../semver.mjs';
import { isPin } from '../pins.mjs';
import { breakingFor } from '../versions.mjs';
import { A, distinctPlaces } from './util.mjs';
import { VERSION_RULE } from './rules.mjs';

const KINDS = ['recipe', 'ingredient', 'base', 'item'];
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const sameUse = (a, b) => a.replace(/^(\S+?):\d+/, '$1') === b.replace(/^(\S+?):\d+/, '$1');
const srcSpan = (srcs) => { const f = srcs[0].replace(/:\d+$/, ''); const ls = srcs.map((x) => x.split(':').pop()); return ls.length > 1 && srcs.every((x) => x.startsWith(`${f}:`)) ? `${f}:${ls[0]}, ${ls.slice(1).join(', ')}` : srcs.join(', '); };


export function renderCore(c) {
  const { s, info, scope, entries, E, add, tags, confirmed, vers, pairTo, sharedModule, screens, listedScreens, folders, projects, libs, modes, meta, scoped, scopedClient, clientIds, productIds, carriers, libTagMap, libKeyOf, cid, projLib, patterns, rid, dsDir, libDir, implDir, layerDir, productName, clientName, projCtx, projLabel, recipeLayer, layerName, pinText, source, stub, L, compLink, nodeLink, tagSet, projOfSrc, screenOfSrc, compPath, coreRef, themeOfMode, modeSrc, libOfProject, modesOf, modeValues, valueLine, patProjects } = c;
  // ---- library entries (one per version) and the versions entry (one per library name) ----
  const pinnedBy = (me        , key        ) => {
    const name = nameOf(key); const ver = verOf(key); const out           = [];
    for (const id of Object.keys(info.clients).sort()) if (info.clients[id].pins?.[name] === ver && (!scope || id === scopedClient)) out.push(`client pin: ${L(me, `client:${id}`, clientName(id))}`);
    for (const id of productIds) if (info.products[id].pins?.[name] === ver) out.push(`product pin: ${L(me, `product:${id}`, productName(id))}`);
    if (info.defaults?.[name] === ver) out.push('core default');
    return out;
  };
  for (const l of libs) {
    const me = l.id; const a = A(l); const ts = tags.filter((t) => (carriers.get(t.id) ?? []).includes(l.label));
    const users = projects.filter((p) => A(p).library === l.label);
    const keys = libs.map((x) => x.label).filter((k) => nameOf(k) === nameOf(l.label)); const earlier = keys[keys.indexOf(l.label) - 1];
    const o = [`# ${l.label}`, '', source(`core:${l.label}`, String(a.root ?? ''), l.label), '',
      `Component library (${adapterOf(a.adapter).label}), version ${a.version}. ${plural(ts.length, 'component')}: ${KINDS.map((k) => `${ts.filter((t) => t.type === k).length} ${k}s`).join(', ')}.`, ''];
    o.push(`Versions: ${earlier ? `the version before this one is ${L(me, `library:${earlier}`, earlier)}; ` : 'this is the first mapped version; '}every version and what changed between them is in ${L(me, `versions:${nameOf(l.label)}`, `${nameOf(l.label)} versions`)}.`, '');
    if (E.has(`tokens:${l.label}`)) o.push(`Tokens and theme modes: ${L(me, `tokens:${l.label}`, `${l.label} tokens`)}`, '');
    o.push('## Layers that pin this version', '', ...(pinnedBy(me, l.label).length ? pinnedBy(me, l.label).map((x) => `- ${x}`) : ['- none (no client, product or core default names this version)']), '');
    o.push('## Projects that use this version', '', ...(users.length ? users.map((p) => `- ${L(me, p.id, String(p.label))} · ${`(${projCtx(p.id.slice(8))})`} · decided by the ${(() => { const x = info.pins?.[p.id.slice(8)]; return x && isPin(x) ? x.layer : 'project'; })()} layer`) : ['- none mapped yet']), '');
    for (const k of KINDS) { const kt = ts.filter((t) => t.type === k); if (kt.length) o.push(`## ${k[0].toUpperCase()}${k.slice(1)}s (${kt.length}, A–Z)`, '', ...kt.map((t) => `- ${nodeLink(me, t)}: ${String(A(t).summary ?? '').split(/(?<=\.)\s/)[0]}`), ''); }
    E.get(me) .text = o.join('\n');
  }
  for (const v of vers) {
    const me = `versions:${v.name}`;
    const o = [`# ${v.name} versions`, '', `Source: derived from the mapped ${v.name} versions (${v.keys.map((k) => verOf(k)).join(', ')}) · component facts below are differences in their code; behaviour is not compared`, '',
      `${plural(v.keys.length, 'version')} of ${v.name} are mapped side by side, oldest first. Every component has one entry per version, written \`${v.name}/<component>@<version>\`; a component keeps the version its own code declares, else the library's version.`, '',
      '## Versions', '', ...v.keys.map((k) => `- ${L(me, `library:${k}`, k)}: ${plural((libTagMap.get(k) ?? new Map()).size, 'component')}`), '',
      '## Which layer pins which version', ''];
    const name = v.name; const pins           = [];
    if (info.defaults?.[name]) pins.push(`- Core default: ${name} ${info.defaults[name]}`); else if (v.keys.length === 1) pins.push(`- Core default: ${v.keys[0]} (the only mapped version)`); else pins.push('- Core default: not set');
    for (const id of productIds) if (info.products[id].pins?.[name]) pins.push(`- Product ${L(me, `product:${id}`, productName(id))}: ${name} ${info.products[id].pins [name]}`);
    for (const id of Object.keys(info.clients).sort()) if (info.clients[id].pins?.[name] && (!scope || id === scopedClient)) pins.push(`- Client ${L(me, `client:${id}`, clientName(id))}: ${name} ${info.clients[id].pins [name]}`);
    for (const p of projects) if (nameOf(String(A(p).library)) === name && (!scope || s.nodes.has(p.id))) pins.push(`- Project ${L(me, p.id, String(p.label))}: ${A(p).library} · ${pinText(p.id.slice(8)).replace(/^[^·]*· /, '')}`);
    o.push(...pins, '', VERSION_RULE, '');
    for (const pr of v.pairs) {
      o.push(`## ${verOf(pr.from)} → ${verOf(pr.to)}`, '', `${L(me, `library:${pr.from}`, pr.from)} to ${L(me, `library:${pr.to}`, pr.to)}: ${pr.added.length} added, ${pr.removed.length} removed, ${pr.renamed.length} renamed, ${pr.changed.length} changed, ${pr.unchanged} the same.`, '', 'These counts compare component settings, values, defaults, events, slots and tokens only. "The same" does not mean an upgrade is safe: behaviour is not compared.', '');
      // under walled isolation, a client's read leaves out lines that name another client
      const others = scope ? Object.entries(info.clients).filter(([id]) => id !== scopedClient).flatMap(([id, c]) => [id, c.name]).map((x) => x.toLowerCase()) : [];
      const breaking = breakingFor(s, pr.to, pr.from, text => !others.some(o => text.toLowerCase().includes(o)));
      o.push(...(breaking.length ? [`### Breaking changes in the library's CHANGELOG.md (${breaking.length})`, '', ...breaking.map((x) => `- ${x.version}: ${x.text}`), ''] : [`No breaking changes between these versions are listed in a CHANGELOG.md.`, '']));
      const ln = (c) => { const n = s.nodes.get(c.id); return n ? nodeLink(me, n) : c.tag; };
      if (pr.added.length) o.push(`Added (${pr.added.length}): ${pr.added.map((c) => ln(c)).join(', ')}`, '');
      if (pr.removed.length) o.push(`Removed (${pr.removed.length}): ${pr.removed.map((c) => ln(c)).join(', ')}`, '');
      for (const c of pr.renamed) o.push(`- Renamed: ${c.fromTag} → ${ln(c)}${c.facts.length ? ` · ${c.facts.join('; ')}` : ' · settings, values and defaults are identical'}`);
      if (pr.renamed.length) o.push('');
      for (const c of pr.changed) o.push(`- ${ln(c)}: ${c.facts.join('; ')}`);
      if (pr.changed.length) o.push('');
    }
    E.get(me) .text = o.join('\n') + '\n';
  }
  // ---- token entries (core modes) and the token names each client changes ----
  for (const l of libs) {
    const me = `tokens:${l.label}`; if (!E.has(me)) continue;
    const core = modesOf(l.label).filter((m) => A(m).layer === 'core'); const client = modesOf(l.label).filter((m) => A(m).layer !== 'core');
    const files = [...new Set(modesOf(l.label).map((m) => modeSrc(m).replace(/:\d+$/, '')))].sort();
    const o = [`# ${l.label} tokens`, '', source(`core:${l.label}`, files.join(', '), l.label), '',
      'For one token, `entry` with its name (`--…`) returns only that token.', '',
      `Custom properties read by the ${l.label} components. Base values sit in \`:root\`; each \`[data-…]\` block is a mode that changes some of them. ${plural(core.length, 'mode block')} belong to core${client.length ? `; ${client.length} belong to a client and are listed in its client entry only` : ''}.${core.some((m) => A(m).when) ? ' A heading with `inside @…` applies only under that condition; the value outside it is unchanged.' : ''}`, ''];
    for (const m of core) {
      const vals = modeValues(m);
      o.push(`## ${m.label} · ${m.src} · ${plural(Number(A(m).tokens), 'token')}`, '');
      o.push(vals.map(valueLine).join(', '), '');
    }
    // a token missing above may sit in one of these (names are left out of a client's read: a selector can name another client)
    const skipped = info.themes.filter((t) => t.library === l.label).flatMap((t) => (A(s.nodes.get(`theme:${t.id}`) ?? {}).skipped ?? []));
    if (skipped.length) o.push(`## Not read (${skipped.length})`, '', scope ? 'Some selectors or files in the token folder could not be read, so this page may not hold every value.' : skipped.map((x) => `- \`${x}\``).join('\n'), '');
    if (client.length && !scope) o.push('## Client modes (in their client entries)', '', ...client.map((m) => `- ${m.label} · ${m.src} → ${L(me, `client:${A(m).client}`, clientName(String(A(m).client)))}`), '');
    E.get(me) .text = o.join('\n');
  }

  // ---- component entries ----
  for (const t of tags) {
    const me = cid(t); const a = A(t); const key = libKeyOf(t); const myLibs = carriers.get(t.id) ?? [];
    const code = (a.code ?? {})                          ; const r = a.placement                        ;
    const places = whereUsed(s, t.id).map((p) => ({ ...p, project: projects.find((x) => x.label === p.project)?.id.slice(8) ?? p.project }));
    const coded = places.filter((p) => p.how !== 'hand-built'); const hand = places.filter((p) => p.how === 'hand-built');
    const o           = [`# ${E.get(me) .title}`, '', source(`core:${key}`, compPath(t), key), '', `${t.type} · ${a.name}${a.family ? ` · ${a.family}` : ''} · library ${L(me, `library:${key}`, key)} · version ${a.version}${a.verFrom === 'library' ? ' (the library\'s; the code declares none for this component)' : ' (declared for this component)'}`, '', String(a.summary ?? ''), ''];
    const tagPrefix = (t.label.includes('-') && !/^recipes?-/i.test(t.label)) ? t.label.split('-')[0] : (tags.find((x) => x.type === 'ingredient' && x.label.includes('-'))?.label.split('-')[0] ?? 'core');
    if (a.builtOn) o.push(`Built on ${compLink(me, a.builtOn.includes('-') ? a.builtOn : `${tagPrefix}-${a.builtOn}`, key)} (a preset of it).`, '');
    o.push(`Layers: ${L(me, 'layer:components')} · ${L(me, 'layer:usage')} · ${L(me, 'layer:rules')}`, '');
    // other versions of this component: the one before this one is linked here; every version is in the versions entry
    const sameTag = tags.filter((x) => x.label === t.label && x.id !== t.id);
    const before = sameTag.filter((x) => cmpVer(String(A(x).version), String(a.version)) < 0 || (cmpVer(String(A(x).version), String(a.version)) === 0 && x.id < t.id)).pop();
    o.push('## Versions', '', `Library version that carries it: ${L(me, `library:${key}`, key)}.`, before ? `Earlier version: ${L(me, cid(before), `${A(before).libName}/${t.label}@${A(before).version}`)}.` : 'No earlier version is mapped.', `All versions of ${A(t).libName} and the changes between them: ${L(me, `versions:${A(t).libName}`, `${A(t).libName} versions`)}.`, '');
    {
      const pr = pairTo.get(key);
      const ch = pr ? [...pr.changed, ...pr.renamed, ...pr.added].find((c) => c.id === t.id) : undefined;
      const kind = !pr ? 'first' : pr.changed.some((c) => c.id === t.id) ? 'changed' : pr.renamed.some((c) => c.id === t.id) ? 'renamed' : pr.added.some((c) => c.id === t.id) ? 'added' : 'same';
      o.push('## Changes between versions', '');
      if (kind === 'first') o.push(`First mapped version of ${A(t).libName}: there is no earlier version to compare with.`);
      else {
        const prev = pr .from;
        if (kind === 'added') o.push(`From ${prev} to ${key}: added. ${t.label} is not in ${prev}.`);
        else if (kind === 'renamed') { const rc = pr .renamed.find((c) => c.id === t.id) ; const fromN = s.nodes.get(rc.fromId ); o.push(`From ${prev} to ${key}: renamed from ${fromN ? nodeLink(me, fromN) : rc.fromTag}.`, ...(rc.facts.length ? rc.facts.map((f) => `- ${f}`) : ['- settings, values and defaults are identical to the old name'])); }
        else if (kind === 'changed') o.push(`From ${prev} to ${key}:`, ...ch .facts.map((f) => `- ${f}`));
        else o.push(`From ${prev} to ${key}: no difference in the mapped settings, values, defaults, events, slots or tokens. Behaviour is not compared.`);
      }
      o.push('');
    }
    const sets = s.out(t.id, 'has-setting');
    if (sets.length) {
      o.push('## Properties', '', '| property | type | default | allowed values | what it changes |', '|---|---|---|---|---|');
      for (const e of sets) {
        const p = s.nodes.get(e.to) ; const pa = A(p);
        const vals = ((pa.options ?? [])            ).map((v) => (pa.optionUse?.[v] ? `${v}: ${pa.optionUse[v]}` : v)).join('; ');
        o.push(`| ${p.label}${pa.required ? ' (required)' : ''} | ${String(pa.valueType ?? pa.kind).replace(/\|/g, '\\|')} | ${pa.default !== undefined && pa.default !== '' ? `\`${JSON.stringify(pa.default)}\`` : ''} | ${(vals || (pa.kind === 'boolean' ? 'true; false' : '')).replace(/\|/g, '/')} | ${String(pa.use ?? '').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '/')} |`);
      }
      o.push('');
    }
    if (a.events?.length) o.push(`## Events`, '', ...a.events.map((x        ) => `- ${x}`), '');
    const madeOf = s.out(t.id, 'made-of').sort((x, y) => A(x).order - A(y).order).map((e) => `${nodeLink(me, s.nodes.get(e.to) )}×${A(e).count}${A(e).when ? ` (when ${A(e).when})` : ''}`);
    const partOf = [...new Map(s.inn(t.id, 'made-of').map((e) => s.nodes.get(e.from) ).filter((x) => x.type !== 'proposal' && (carriers.get(x.id) ?? []).includes(key)).map((x) => [x.id, x]         )).values()].sort((x, y) => x.label.localeCompare(y.label));
    const slotLines           = [];
    if (r) {
      if (r.items) slotLines.push(`- Item tags it reads: ${r.items.child === '*' ? 'every child tag' : compLink(me, r.items.child, key)}${r.items.panel ? `, placed inside a ${tagPrefix}-dropdown-container child` : ''} (ITEMS in items.js)`);
      for (const sl of r.slots) slotLines.push(`- Slot \`${sl.name}\`${sl.tag ? `: filled by ${compLink(me, sl.tag, key)}` : ': any content'} (SLOTS in items.js)`);
      if (r.nested.length) slotLines.push(`- Inner components it draws, configurable by a child tag of the same name: ${r.nested.map((n) => compLink(me, n, key)).join(', ')} (NESTED)`);
      const html = r.html.filter((h) => !r.slots.some((sl) => sl.name === h.name));
      if (html.length) slotLines.push(`- HTML properties: ${html.map((h) => `\`${h.name}\``).join(', ')}`);
      if (r.inner) slotLines.push(`- Text written inside the tag becomes \`${r.inner}\``);
    } else if (a.slots?.length) slotLines.push(...(a.slots            ).map((x) => `- Slot \`${x}\`: any content`));
    if (madeOf.length || partOf.length || slotLines.length) {
      o.push('## Structure: made of, slots, part of', '');
      if (madeOf.length) o.push(`- Made of: ${[...new Set(madeOf)].join(' + ')}`);
      o.push(...slotLines);
      if (partOf.length) o.push(`- Part of: ${partOf.map((x) => nodeLink(me, x)).join(', ')}`);
      o.push('');
    }
    if (a.tokens?.length) {
      o.push(`## Tokens (${a.tokens.length})`, '', a.tokens.map((x        ) => `\`${x}\``).join(', '), '');
      const changed = clientIds.map((c) => ({ c, ms: modes.filter((m) => A(m).client === c && myLibs.includes(themeOfMode(m)?.library ?? '') && modeValues(m).some((v) => a.tokens.includes(v.label))) })).filter((x) => x.ms.length);
      if (changed.length) o.push('Clients whose layer changes some of these tokens: ' + changed.map((x) => `${L(me, `client:${x.c}`, clientName(x.c))} (${x.ms.map((m) => m.label).join(', ')})`).join(', '), '');
    }
    if (a.rules && (a.rules.do?.length || a.rules.dont?.length)) {
      o.push('## Usage notes in the design-system catalog', '');
      for (const x of a.rules.do ?? []) o.push(`- Do: ${x}`);
      for (const x of a.rules.dont ?? []) o.push(`- Don't: ${x}`);
      o.push('');
    }
    const langs = Object.keys(code).filter((k) => code[k]).sort();
    if (langs.length) { o.push(`## Code (${key})`, ''); for (const k of langs) o.push('```' + k, code[k], '```'); o.push(''); }
    const projIds = [...new Set(places.map((p) => p.project))].sort();
    o.push(`## Where it is used`, '', `${coded.length} coded uses${distinctPlaces(s, coded) < coded.length ? ` (${distinctPlaces(s, coded)} distinct: identical files in more than one project count once)` : ''} on ${plural(new Set(coded.map((p) => `${p.project}/${p.screen}`)).size, 'screen')}, in ${plural(new Set(coded.map((p) => p.project)).size, 'project')}; ${hand.length} ${hand.length === 1 ? 'place is' : 'places are'} hand-built markup that matches ${t.label}. Grouped by the library version each project is pinned to.`, '');
    const byLib = new Map                  (); for (const pid of projIds) byLib.set(projLib(pid), [...(byLib.get(projLib(pid)) ?? []), pid]);
    for (const [lk, pids] of [...byLib].sort((x, y) => cmpKey(x[0], y[0]))) {
      o.push(`### On ${L(me, `library:${lk}`, lk)}`, '');
      for (const pid of pids) {
        const x = info.pins?.[pid];
        o.push(`#### ${L(me, `project:${pid}`, meta(pid)?.name ?? pid)} · ${`(${projCtx(pid)})`}${x && isPin(x) ? ` · version decided by the ${x.layer} layer` : ''}`, '');
        let cur = ''; const rows                                                              = [];
        for (const p of places.filter((x) => x.project === pid)) {
          const head = `${p.project} › ${p.folder} › ${p.screen}`;
          const text = `${p.src} · ${p.region} · ${p.how === 'hand-built' ? `hand-built markup that matches ${t.label}` : `coded (${p.how})`}${p.settings.length ? ` · ${p.settings.map((x) => x.replace(' ← ', ' ← data: ')).join(', ')}` : ''}${p.alsoOn.length ? ` · also shown on ${p.alsoOn.join(', ')}` : ''}`;
          const last = rows[rows.length - 1];
          if (last && last.head === head && sameUse(last.text, text)) { last.n++; last.srcs.push(p.src); } else rows.push({ head, text, n: 1, srcs: [p.src] });
        }
        for (const rw of rows) {
          if (rw.head !== cur) { cur = rw.head; const [proj, folder, screen] = rw.head.split(' › '); o.push(`- ${L(me, `screen:${proj}/${screen}`, `${proj}/${screen}`)} (${L(me, `folder:${proj}/${folder}`, folder)})`); }
          o.push(`  - ${rw.n > 1 ? rw.text.replace(rw.srcs[0], srcSpan(rw.srcs)) : rw.text}${rw.n > 1 ? ` · ×${rw.n}` : ''}`);
        }
        o.push('');
      }
    }
    if (!places.length) o.push('- not used in the mapped projects', '');
    const pats = patterns.filter((p) => myLibs.includes(String(p.libKey)) && p.title.split(/ contains |, in |; | \+ | → |\[[^\]]*\] /).map((x) => x.replace(/ ×\d+$/, '').trim()).includes(t.label));
    if (pats.length) o.push(`## Patterns it appears in (${pats.length})`, '', ...pats.map((p) => `- ${L(me, p.id, p.title)} (${new Set(p.places.map((x) => x.src)).size} places)`), '');
    const conf = confirmed.filter((c) => c.parts.includes(t.label) && myLibs.includes(c.lib));
    if (conf.length) o.push('## Confirmed recipes it is part of', '', ...conf.map((c) => `- ${L(me, rid.get(c.id) , c.name)} (${layerName(recipeLayer(c))} layer)`), '');
    const with_ = new Map                ();
    for (const e of s.edges.filter((x) => x.type === 'co-used-with')) {
      const x = s.nodes.get(e.from) , y = s.nodes.get(e.to) ;
      if (x.id === t.id) with_.set(y.label, (with_.get(y.label) ?? 0) + Number(A(e).regions));
      else if (y.id === t.id) with_.set(x.label, (with_.get(x.label) ?? 0) + Number(A(e).regions));
    }
    if (with_.size) o.push(`## Used in the same region as (${with_.size}, A–Z; count = regions)`, '', [...with_].sort((x, y) => x[0].localeCompare(y[0])).map(([k, n]) => `${compLink(me, k, key)} (${n})`).join(', '), '');
    E.get(me) .text = o.join('\n');
  }

}
