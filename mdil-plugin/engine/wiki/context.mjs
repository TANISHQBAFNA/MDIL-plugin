// Shared lookup context for the wiki view generator. Ids and paths are reserved here so later renderers can link.
import { posix } from 'node:path';
import { libraryVersions } from '../versions.mjs';
import { cmpKey, nameOf, verOf } from '../semver.mjs';
import { isPin } from '../pins.mjs';
import { A, libTags, num, slug } from './util.mjs';
import { confirmedRecipes } from './recipes.mjs';
import { patternEntries } from './patterns.mjs';

const rel = (fromPath, toPath) => posix.relative(posix.dirname(fromPath), toPath) || posix.basename(toPath);
const link = (fromPath, to, label = to.title) => `[${label.replace(/\|/g, '/').replace(/([[\]])/g, '\\$1')}](${rel(fromPath, to.path)})`;

export function wikiContext(s, info, scope) {
  const entries          = [];
  const E = new Map               ();
  const add = (e       ) => { entries.push(e); E.set(e.id, e); };
  const tags = libTags(s);
  const confirmed = confirmedRecipes(s);
  const vers = libraryVersions(s);
  const pairTo = new Map                   (vers.flatMap((v) => v.pairs.map((x) => [x.to, x]         )));
  const sharedModule = (sc) => {
    if (A(sc).kind !== 'module') return false;
    const fo = (info.projects.find((p) => p.id === sc.project)?.folders ?? []).find((f) => f.screens === 'subdirs' && (sc.label === f.path || String(sc.label).startsWith(`${f.path}/`)));
    return Boolean(fo && (fo.shared ?? []).some((sh) => sc.label === `${fo.path}/${sh}` || String(sc.label).startsWith(`${fo.path}/${sh}/`)));
  };
  const screens = s.ofType('screen').filter((sc) => !sharedModule(sc)).sort((a, b) => `${a.project}/${a.label}`.localeCompare(`${b.project}/${b.label}`, 'en', { numeric: true }));
  const listedScreens = (folderId) => s.out(folderId, 'contains').map((e) => s.nodes.get(e.to)).filter((n) => n.type === 'screen' && !sharedModule(n)).sort((a, b) => num(a.label, b.label));
  const folders = s.ofType('folder').sort((a, b) => a.id.localeCompare(b.id));
  const projects = s.ofType('project').sort((a, b) => a.id.localeCompare(b.id));
  const libs = s.ofType('library').sort((a, b) => cmpKey(a.label, b.label));
  const modes = s.ofType('mode').sort((a, b) => num(String(a.src), String(b.src)));
  const meta = (pid        ) => info.projects.find((p) => p.id === pid);
  const scoped = scope?.project ? meta(scope.project) : undefined;
  const scopedClient = scope ? scope.client ?? scoped?.client ?? undefined : undefined;
  const clientIds = Object.keys(info.clients).sort().filter((c) => !scope || c === scopedClient);
  const productIds = Object.keys(info.products).sort();
  // which library versions carry each component node; the lowest one owns the entry and its path
  const carriers = new Map                  (); const libTagMap = new Map                            ();
  for (const l of libs) { const m = new Map               (); libTagMap.set(l.label, m); for (const e of s.out(l.id, 'contains')) { const n = s.nodes.get(e.to) ; if (!n.id.startsWith('tag:') || A(n).noTag) continue; m.set(n.label, n); carriers.set(n.id, [...(carriers.get(n.id) ?? []), l.label]); } }
  const libKeyOf = (t       ) => carriers.get(t.id)?.[0] ?? '';
  const cid = (t       ) => `component:${t.id.slice(4)}`;
  const projLib = (pid        ) => String(A(s.nodes.get(`project:${pid}`) ?? {}).library ?? '');
  const patterns = libs.flatMap((l) => patternEntries(s, (pid) => projLib(pid) === l.label).map((x) => ({ ...x, libKey: l.label, rest: x.id.slice(8), id: `pattern:${slug(l.label)}/${x.id.slice(8)}` })));
  // recipe ids: recipeId from approvals.json (or name); the library version is added only when two confirmed recipes would share one
  const rid = new Map                (); { const by = new Map                     (); for (const c of confirmed) by.set(slug(c.recipeId ?? c.name), [...(by.get(slug(c.recipeId ?? c.name)) ?? []), c]); for (const [k, cs] of by) for (const c of cs) rid.set(c.id, new Set(cs.map((x) => x.lib)).size > 1 ? `recipe:${k}@${verOf(c.lib)}` : `recipe:${k}`); }
  // two recipes under one recipeId would share an id and a file, and one would overwrite the other: number the later ones
  const used = new Set(); for (const [id, r] of rid) { let x = r; for (let n = 2; used.has(x); n++) x = `${r}-${n}`; used.add(x); rid.set(id, x); }
  // Layout: design-systems/<ds>/<version>/… holds the DS (components, tokens, patterns); design-systems/<ds>/recipes its core recipes.
  // implementations/<kind>-<id>/… holds one client or product; a project sits inside its product (product-<id>/projects/<project>/). Every folder has the same shape: index.md, then recipes/, screens/, folders/.
  const dsDir = (key        ) => `design-systems/${slug(nameOf(key))}`;
  const libDir = (key        ) => `${dsDir(key)}/v${verOf(key).replace(/[^\w.-]+/g, '_')}`;
  // a project lives inside its product's folder: implementations/product-<product>/projects/<project>/
  const implDir = (kind                                    , id        ) => (kind === 'project' ? `implementations/product-${meta(id)?.product || 'unassigned'}/projects/${id}` : `implementations/${kind}-${id}`);
  const layerDir = (layer        , lib        ) => { const [k, v] = layer.split(':'); return k === 'client' ? implDir('client', v) : k === 'product' || k === 'project' ? implDir(k, v) : `${dsDir(lib)}`; };
  const productName = (id                ) => (id ? info.products[id]?.name ?? id : '');
  const clientName = (id                ) => (id ? info.clients[id]?.name ?? id : '');
  const projCtx = (pid        ) => { const m = meta(pid); return m ? `product ${productName(m.product)}${m.client ? ` · client ${clientName(m.client)}` : ''}` : ''; };
  const projLabel = (pid        ) => `${meta(pid)?.name ?? pid} (${projCtx(pid)})`;
  const recipeLayer = (c           ) => { const p = s.nodes.get(c.id); const l = A(p ?? {}).layer                      ; return l ?? `product:${meta(String(p?.project))?.product ?? ''}`; };
  const layerName = (l        ) => { const [k, v] = l.split(':'); return k === 'client' ? `client ${clientName(v)}` : k === 'product' ? `product ${productName(v)}` : k === 'project' ? `project ${meta(v)?.name ?? v}` : k === 'core' ? 'core' : l; };
  const pinText = (pid        ) => { const x = info.pins?.[pid]; return x ? (isPin(x) ? `${x.key} · decided by the ${x.layer} layer (${x.why})` : x.why) : ''; };
  const source = (layer        , path        , version        ) => `Source: ${layerName(layer)} layer · ${path} · ${version}`;

  // reserve ids and paths first so links resolve
  const stub = (id        , kind               , title        , path        , layer        ) => add({ id, kind, title, path, layer, text: '', links: [] });
  stub('map', 'map', 'MDIL', 'overview/index.md', 'all');
  stub('layer:order', 'layer', 'Layer order', 'layers/order.md', 'all');
  for (const l of ['components', 'usage', 'patterns', 'rules', 'gaps']) stub(`layer:${l}`, 'layer', `${l[0].toUpperCase()}${l.slice(1)} layer`, `layers/${l}.md`, 'all');
  for (const l of libs) { stub(l.id, 'library', l.label, `${libDir(l.label)}/index.md`, `core:${l.label}`); if (modes.some((m) => s.inn(m.id, 'contains').some((e) => info.themes.find((t) => `theme:${t.id}` === e.from)?.library === l.label))) stub(`tokens:${l.label}`, 'tokens', `${l.label} tokens`, `${libDir(l.label)}/tokens.md`, `core:${l.label}`); }
  for (const n of [...new Set(libs.map((l) => nameOf(l.label)))].sort()) stub(`versions:${n}`, 'versions', `${n} versions`, `design-systems/${slug(n)}/versions.md`, `core:${n}`);
  for (const t of tags) { stub(cid(t), 'component', `${A(t).libName}/${t.label}@${A(t).version}`, `${libDir(libKeyOf(t))}/components/${slug(t.label)}.md`, `core:${libKeyOf(t)}`); Object.assign(E.get(cid(t)) , { lib: A(t).libName, tag: t.label, ver: String(A(t).version), keys: carriers.get(t.id) ?? [] }); }
  for (const c of confirmed) stub(rid.get(c.id) , 'recipe', c.name, `${layerDir(recipeLayer(c), c.lib)}/recipes/${rid.get(c.id) .slice(7).replace('@', '-')}.md`, recipeLayer(c));
  for (const id of productIds) stub(`product:${id}`, 'product', info.products[id].name, `${implDir('product', id)}/index.md`, `product:${id}`);
  for (const id of clientIds) stub(`client:${id}`, 'client', info.clients[id].name, `${implDir('client', id)}/index.md`, `client:${id}`);
  for (const p of projects) stub(p.id, 'project', String(p.label), `${implDir('project', p.id.slice(8))}/index.md`, p.id.replace('project:', 'project:'));
  for (const f of folders) stub(f.id, 'folder', `${f.project}/${f.label}`, `${implDir('project', f.project)}/folders/${slug(f.label)}.md`, `project:${f.project}`);
  for (const sc of screens) stub(`screen:${sc.project}/${sc.label}`, 'screen', `${sc.project}/${sc.label}`, `${implDir('project', sc.project)}/screens/${slug(sc.label)}.md`, `project:${sc.project}`);
  for (const p of patterns) stub(p.id, 'pattern', p.title, `${libDir(p.libKey)}/patterns/${p.rest}.md`, 'all');
  const L = (from        , id        , label         ) => (E.has(id) ? link(E.get(from)?.path ?? from, E.get(id) , label) : `\`${label ?? id}\``);
  /** a link to the component with this tag in one library version; a tag with no entry there stays plain text */
  const compLink = (from        , tag        , ctx        ) => { const n = libTagMap.get(ctx)?.get(tag); return n && E.has(cid(n)) ? L(from, cid(n), tag) : tag.startsWith('(no tag)') ? `${tag} (no tag in the library)` : tag; };
  const nodeLink = (from        , n       ) => (E.has(cid(n)) ? L(from, cid(n), n.label) : n.label.startsWith('(no tag)') ? `${n.label} (no tag in the library)` : n.label);
  const tagSet = new Set(tags.map((t) => t.label));
  const projOfSrc = (src        ) => src.split('/')[0];
  const screenOfSrc = (src        ) => { const proj = projOfSrc(src); const f = src.slice(proj.length + 1).replace(/:\d+$/, ''); return screens.find((y) => y.project === proj && (f === y.label || f.startsWith(`${y.label}/`))); };
  const compPath = (t       ) => { const l = info.libraries[libKeyOf(t)]; const a = A(t); return a.source ? `${l?.root ?? ''}/${a.source}` : t.src ? `${l?.dsRoot ?? l?.root ?? ''}/${t.src}` : l?.root ?? ''; };
  // a product-layer entry names the core component it uses with its layer, path and version, so it never stands in for it
  const coreRef = (from        , tag        , ctx        ) => { const n = libTagMap.get(ctx)?.get(tag); return n && E.has(cid(n)) ? `${L(from, cid(n), tag)} · core layer · ${compPath(n)} · ${ctx} · version ${A(n).version}` : compLink(from, tag, ctx); };
  const themeOfMode = (m       ) => info.themes.find((t) => s.inn(m.id, 'contains').some((e) => e.from === `theme:${t.id}`));
  const modeSrc = (m       ) => `${themeOfMode(m)?.root ?? ''}/${m.src}`;
  const libOfProject = (pid        ) => projLib(pid) || meta(pid)?.library || '';
  const modesOf = (lib) => modes.filter((m) => s.inn(m.id, 'contains').some((e) => info.themes.find((t) => `theme:${t.id}` === e.from)?.library === lib));
  const modeValues = (m) => s.out(m.id, 'sets').map((e) => s.nodes.get(e.to)).sort((x, y) => num(String(x.src), String(y.src)));
  const valueLine = (v) => `\`${v.label}: ${A(v).value}\``;
  const patProjects = (p) => [...new Set(p.places.map((x) => projOfSrc(x.src)))].sort();

  return { s, info, scope, entries, E, add, tags, confirmed, vers, pairTo, sharedModule, screens, listedScreens, folders, projects, libs, modes, meta, scoped, scopedClient, clientIds, productIds, carriers, libTagMap, libKeyOf, cid, projLib, patterns, rid, dsDir, libDir, implDir, layerDir, productName, clientName, projCtx, projLabel, recipeLayer, layerName, pinText, source, stub, L, compLink, nodeLink, tagSet, projOfSrc, screenOfSrc, compPath, coreRef, themeOfMode, modeSrc, libOfProject, modesOf, modeValues, valueLine, patProjects };
}
