// Reads of the shared folder. Read-only: nothing here writes. The CLI and the MCP server both answer through these,
// so Claude Code and Cursor get the same text for the same question.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { loadWeb, openHome, pinOfProject, pinRegistry, refresh, registryOverlaps, sourceStamp, viewsStale, wikiInfo } from './home.mjs';
import { absentParts, libPart, movedLibraries, movedNote, stampMatches } from './freshness.mjs';
import { applyApprovals, approvalsNote, approvalsOf } from './approvals.mjs';
import { loadStore } from './graph.mjs';
import { isPin, libraryNames, resolvePin, versionsOf } from './pins.mjs';
import { breakingFor, laterVersions, libraryKeys } from './versions.mjs';
import { cmpKey, nameOf, verOf } from './semver.mjs';
import { makeStore,                        } from './web.mjs';
import { buildWiki, findEntry, ISOLATION_TEXT, summaryOf,                           } from './wiki.mjs';
import { num } from './wiki/util.mjs';
import { confirmedRecipes, orderParts } from './wiki/recipes.mjs';
import { recipeScopeOf } from './tagMap.mjs';

const byLabel = (a, b) => a.label.localeCompare(b.label, 'en');
const children = (s, id, type) => s.out(id, type).map(e => s.nodes.get(e.to));

function* themeValues(s, theme, client) {
  const modes = children(s, theme.id, 'contains').sort((a, b) => num(String(a.src), String(b.src)));
  for (const mode of modes) {
    const own = Boolean(client && A(mode).client === client && !A(mode).when);
    for (const value of children(s, mode.id, 'sets')) yield { mode, value, own };
  }
}

function componentFacts(s, node, key, visible) {
  const attrs = A(node);
  const description = attrs.summary;
  const markup = attrs.code?.html || attrs.code?.tsx;
  const slots = [...new Set([...(attrs.slots ?? []), ...(attrs.placement?.slots ?? []).map(slot => slot.name)])].filter(visible);
  const events = (attrs.events ?? []).filter(visible);
  const settings = children(s, node.id, 'has-setting').sort(byLabel);
  const fields = field => Object.fromEntries(settings.filter(p => A(p)[field] !== undefined).map(p => [p.label, A(p)[field]]));
  return {
    id: node.id.slice(4), canonicalId: attrs.canonicalId ?? `${key}.${node.type}.${node.label}`,
    lib: attrs.libName, tag: node.label, ver: attrs.version,
    ...(description && visible(description) ? { description } : {}),
    ...(markup && visible(markup) ? { markup, markupLanguage: attrs.code.html ? 'html' : 'tsx' } : {}),
    ...(slots.length ? { slots } : {}),
    ...(events.length ? { events } : {}),
    ...(attrs.elements?.length ? { elements: attrs.elements.filter(visible) } : {}),
    ...(attrs.folder && visible(attrs.folder) ? { folder: attrs.folder } : {}),
    props: Object.fromEntries(settings.map(p => [p.label, A(p)])),
    defaults: fields('default'), allowedValues: fields('options'),
    deprecated: Boolean(attrs.deprecated), tokens: [...new Set(attrs.tokens ?? [])].sort(),
    usageSummary: { instances: s.inn(node.id, 'instance-of').length, handBuilt: s.inn(node.id, 'hand-built-as').length },
  };
}

/** The case a deprecation note limits itself to: "Deprecated for batch submit: ..." gives "for batch submit". */
function deprecationCondition(note) {
  const m = /\bdeprecated(?:\s+\.?[\w-]*[\w])?\s+((?:only\s+)?(?:for|when|if|unless|inside|within)\s+.+?|only\s+(?:in|on|with|as)\s+.+?)(?=\s*(?:[:;—–]|\s-\s|\.(?:\s|$)|$))/i.exec(note ?? '');
  return m && !/^(?:only\s+)?for\s+(?:good|now|removal|all|every\w*|any\w*|new|future)\b/i.test(m[1]) ? m[1] : undefined;
}

const A = (x                                     ) => (x.attrs ?? {})                       ;

/** What a read is for: a project (its client, product and version pin come with it), a client, or both. */

export const hasScope = (x       ) => Boolean(x.project || x.client);
const scopeKey = x => JSON.stringify([x.project, x.client]);

/** The store narrowed to what a read is allowed to see: core, every product, the client's own layer and its projects (and projects of no client). Other clients are walled off. */
export function scopeStore(s       , info          , scope       )        {
  const me = scope.project ? info.projects.find((p) => p.id === scope.project) : undefined;
  if (scope.project && !me) throw new Error(`no project "${scope.project}" in the registry (projects: ${info.projects.map((p) => p.id).sort().join(', ') || 'none'})`);
  if (scope.client && !info.clients[scope.client]) throw new Error(`no client "${scope.client}" in the registry (clients: ${Object.keys(info.clients).sort().join(', ') || 'none'})`);
  if (me?.client && scope.client && me.client !== scope.client) throw new Error(`project ${me.id} belongs to client ${me.client}, not ${scope.client}`);
  const client = scope.client ?? me?.client ?? null;
  const otherBank = (c         ) => Boolean(c) && c !== client;
  // an allow-list: a part left over from a project that is no longer registered is walled too
  const visible = new Set(info.projects.filter((p) => info.isolation !== 'walled' || !otherBank(p.client)).map((p) => p.id));
  // Product recipes are shared. Only a registered client id or name marks a private scope.
  const privateScopes = new Set(Object.entries(info.clients).filter(([id]) => otherBank(id))
    .flatMap(([id, c]) => [id, c.name].filter(Boolean).map(x => x.toLowerCase())));
  const droppedTags = new Set();
  const dropped = new Set();
  for (const n of s.nodes.values()) {
    if (!n.id.startsWith('tag:')) continue;
    // Older graph parts and CSS libraries may only carry the scope in the tag.
    if (!privateScopes.has(A(n).recipeScope?.toLowerCase() ?? recipeScopeOf(n.label))) continue;
    droppedTags.add(n.label);
    dropped.add(n.id);
    for (const e of s.out(n.id, 'has-setting')) dropped.add(e.to);
  }
  for (const mode of s.ofType('mode')) {
    if (!otherBank(A(mode).client)) continue;
    dropped.add(mode.id);
    for (const e of s.out(mode.id, 'sets')) dropped.add(e.to);
  }
  for (const theme of s.ofType('theme')) {
    if (s.out(theme.id, 'contains').every(e => dropped.has(e.to))) dropped.add(theme.id);
  }
  const keep = (n       ) => {
    if (n.project && !visible.has(n.project)) return false;
    if (n.type === 'project' && !visible.has(n.id.slice(8))) return false;
    if (n.type === 'client' && n.id !== `client:${client}`) return false;
    if (dropped.has(n.id)) return false;
    if (n.type === 'instance' && droppedTags.has(n.label)) return false;
    if (n.type === 'proposal' && orderParts(A(n).order).some(tag => droppedTags.has(tag))) return false;
    if (n.type === 'proposal' && String(A(n).layer ?? '').startsWith('client:') && A(n).layer !== `client:${client}`) return false;
    return true;
  };
  // edges too: co-use runs between shared components, so dropping nodes alone leaves another client's counts behind
  return makeStore([...s.nodes.values()].filter(keep), s.edges.filter((e) => !e.project || visible.has(e.project)));
}
const scopeLabel = (info          , x       ) => [x.project ? `project ${info.projects.find((p) => p.id === x.project)?.name ?? x.project}` : '', x.client ? `client ${info.clients[x.client]?.name ?? x.client}` : ''].filter(Boolean).join(' and ');

export class Reader {
  h      ;         scoped = new Map                 ();         full               = null;
  constructor(home         ) { this.h = openHome(home); }
          listed()           { const f = join(this.h.dir, 'system', 'entries.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : []; }
          web() { return (this.full ??= loadWeb(this.h)); }
          entries(sc       )                                                  {
    if (!hasScope(sc)) return { list: this.listed(), text: (e) => readFileSync(join(this.h.dir, e.path), 'utf8') };
    const k = scopeKey(sc);
    if (!this.scoped.has(k)) {
      const info = wikiInfo(this.h); const client = sc.client ?? info.projects.find((p) => p.id === sc.project)?.client ?? null;
      // from the graph without approvals: laid on first, each would already be tied to one project, perhaps another client's
      this.scoped.set(k, buildWiki(applyApprovals(scopeStore(loadStore(this.h.graph), info, sc), approvalsOf(this.h), { client }), info, sc));
    }
    const es = this.scoped.get(k) ; return { list: es, text: (e) => (e         ).text.endsWith('\n') ? (e         ).text : `${(e         ).text}\n` };
  }
          async check() {
    const sig = sourceStamp(this.h);
    if (this.noteCache?.sig === sig) return this.noteCache.r;
    if (stampMatches(this.h) && !viewsStale(this.h)) {
      const r = { stale: [], rebuilt: [], checkMs: 0 };
      this.noteCache = { sig, r };
      return r;
    }
    const r = await refresh(this.h, { rebuild: false });
    this.noteCache = { sig, r };
    return r;
  }
          async note(sc        = {})                  {
    if (!existsSync(this.h.regFile)) return `\n---\nNo MDIL knowledge base at ${this.h.dir} yet. Map a folder first (/mdil-map <folder>).\n`;
    const r = await this.check();
    if (!r.stale.length) return '';
    // a client's read does not name another client's projects, even to say they are stale
    const client = sc.client ?? this.h.reg.projects.find((p) => p.id === sc.project)?.client ?? null;
    const hidden = new Set(hasScope(sc) && this.h.reg.isolation === 'walled' ? this.h.reg.projects.filter((p) => p.client && p.client !== client).map((p) => `project-${p.id}`) : []);
    if (hasScope(sc) && r.stale.some(part => part.startsWith('theme-'))) {
      const s = scopeStore(this.web(), wikiInfo(this.h), sc);
      for (const t of this.h.reg.themes) if (!s.nodes.has(`theme:${t.id}`)) hidden.add(`theme-${t.id}`);
    }
    const shown = r.stale.filter((x) => !hidden.has(x));
    return shown.length ? `\n---\nOut of date: ${shown.join(', ')} changed since the last map. Run /mdil-refresh for current answers.\n` : `\n---\nOut of date: parts outside what this read covers changed since the last map. Run /mdil-refresh.\n`;
  }
  async map(sc        = {}) { const { list, text } = this.entries(sc); const m = list.find((e) => e.id === 'map'); return (m ? text(m) : 'The knowledge base is empty.\n') + (await this.note(sc)); }

  /** Which version a component name means in this scope: the pin of the project, else the client, else the product, else the core default. */
          resolveComponent(list          , name        , sc       )                                                               {
    const m = /^(?:([^/\s]+)\/)?([^@/\s]+)(?:@(\S+))?$/.exec(name.trim().toLowerCase()); if (!m) return null;
    const [, lib, tag, ver] = m;
    const cands = list.filter((e) => e.kind === 'component' && (e         ).tag?.toLowerCase() === tag && (!lib || (e         ).lib?.toLowerCase() === lib));
    if (!cands.length) return null;
    const names = [...new Set(cands.map((e) => (e         ).lib ))].sort();
    if (names.length > 1) return { message: `"${name}" is a component in more than one library: ${names.join(', ')}. Write it as <library>/${tag}.\n` };
    const libName = names[0]; const id = (e        ) => `${e.id.slice(10)} (library versions ${((e         ).keys ?? []).map(verOf).join(', ')})`;
    const reg = pinRegistry(this.h.reg);
    const pin = resolvePin(reg, libName, { project: sc.project, client: sc.client });
    const asked = hasScope(sc) ? scopeLabel(wikiInfo(this.h), sc) : '';
    if (ver) {
      const hit = cands.filter((e) => (e         ).ver === ver || ((e         ).keys ?? []).some((k) => verOf(k) === ver));
      if (!hit.length) return { message: `${libName}/${tag} has no version ${ver} in the mapped data. Its versions (oldest first): ${cands.map(id).join('; ')}.\n` };
      return { entry: hit[0], header: `Version asked for by name: ${(hit[0]         ).lib}/${tag}@${(hit[0]         ).ver}${hasScope(sc) && isPin(pin) ? ` (the ${asked} layer pins ${pin.key}; the name overrides it for this read)` : ''}` };
    }
    if (hasScope(sc) && isPin(pin)) {
      const hit = cands.find((e) => ((e         ).keys ?? []).includes(pin.key));
      if (hit) return { entry: hit, header: `Read as: ${asked} · ${pin.key} · decided by the ${pin.layer} layer (${pin.why})` };
      return { message: `Read as: ${asked} · ${pin.key} · decided by the ${pin.layer} layer (${pin.why})\n${libName}/${tag} is not in ${pin.key}. It is in: ${cands.map(id).join('; ')}. To read one of those, write it with its version, for example ${(cands[0]         ).lib}/${tag}@${(cands[0]         ).ver}.\n` };
    }
    if (cands.length === 1) return { entry: cands[0], header: hasScope(sc) && !isPin(pin) ? `Read as: ${asked} · no pin decides the version (${pin.why}); the only mapped ${tag} is shown` : undefined };
    return { message: `${libName}/${tag} exists in ${cands.length} versions: ${cands.map(id).join('; ')}.\n${isPin(pin) ? '' : `${pin.why}.\n`}Name the one you mean (${(cands[0]         ).lib}/${tag}@${(cands[0]         ).ver}), or read it as a client or project: client=<client> or project=<id>, so that the pin decides.\n` };
  }
  /** Facts about the other versions of a component, kept apart from the answer: what it was before, what later versions do to it. */
          others(e       )         {
    const s = this.web(); const node = s.nodes.get(`tag:${e.id.slice(10)}`); if (!node) return '';
    const key = (e.keys ?? [])[0]; const lines           = [];
    const all = this.listed().filter((x) => x.kind === 'component' && (x         ).tag === e.tag && (x         ).lib === e.lib && x.id !== e.id);
    const later = laterVersions(s, e.lib , e.tag , key);
    if ((e.keys ?? []).length > 1) lines.push(`- ${e.lib}/${e.tag}@${e.ver} is also carried, unchanged, by ${(e.keys ?? []).slice(1).join(', ')}`);
    for (const x of all) lines.push(`- ${x.id.slice(10)} · library ${((x         ).keys ?? []).join(', ')} · ${x.path}`);
    for (const l of later) {
      if (l.how === 'removed') lines.push(`- ${l.from} → ${l.to}: removed (${e.tag} is not in ${l.to})`);
      else if (l.how === 'same') lines.push(`- ${l.from} → ${l.to}: no difference in the mapped settings, values, defaults, events, slots or tokens (behaviour is not compared; see versions:${e.lib} for the changelog)`);
      else lines.push(`- ${l.from} → ${l.to}: ${l.how === 'renamed' ? `renamed to ${l.tag}` : 'changed'}`, ...l.facts.map((f) => `  - ${f}`));
    }
    return lines.length ? `\n---\nOther versions of ${e.lib}/${e.tag}, and what the later versions do to it. Facts only; not part of the answer above.\n${lines.join('\n')}\n` : '';
  }
  async exportFacts(sc = {}) {
    // Export raw facts only within a wall, even when the registry shares patterns.
    const info = { ...wikiInfo(this.h), isolation: 'walled' };
    const project = info.projects.find(p => p.id === sc.project);
    const client = sc.client ?? project?.client ?? null;
    const scope = { project: sc.project ?? null, client, isolation: info.isolation };
    const s = scopeStore(loadStore(this.h.graph), info, sc);
    const reg = pinRegistry(this.h.reg);
    const associated = client ? info.projects.filter(p => p.client === client).map(p => nameOf(p.library)) : [];
    const names = project ? [nameOf(project.library)] : [...new Set(associated.length ? associated : libraryNames(reg))];
    if (names.length !== 1) throw new Error('Export needs one mapped library. Specify --project to select it.');
    const [name] = names;
    const pin = resolvePin(reg, name, sc);
    if (!isPin(pin) || !pin.mapped) throw new Error(`No mapped version selected: ${pin.why}`);
    const { key, layer: decidingLayer, why } = pin;
    if (!s.nodes.has(`library:${key}`)) throw new Error(`Missing graph for ${key}. Run mdil refresh.`);
    const warnings = why.match(/WARNING: its code loads .+$/) ?? [];
    const library = { key, name, version: verOf(key), decidingLayer, why, warnings: [...warnings] };
    // Shared examples and release notes may mention a private client even on a core component.
    const foreign = Object.entries(info.clients).filter(([id]) => id !== client)
      .flatMap(([id, c]) => [id, c.name]).filter(Boolean).map(x => x.toLowerCase());
    const visible = text => typeof text === 'string' && !foreign.some(id => text.toLowerCase().includes(id));
    const previous = libraryKeys(s).filter(k => nameOf(k) === name && cmpKey(k, key) < 0).at(-1);
    const breakingChanges = breakingFor(s, key, previous, visible);
    if (breakingChanges.length) library.breakingChanges = breakingChanges;
    // Another client's classes stay out, as its components do. A shared class whose note names another client
    // stays deprecated; only the note is withheld. The placeholder is not empty because readers test it for truth.
    const own = cls => visible(cls) && (!recipeScopeOf(cls) || recipeScopeOf(cls) === client?.toLowerCase());
    const attrs = s.nodes.get(`library:${key}`).attrs ?? {};
    const deprecated = Object.entries(attrs.deprecatedClasses ?? {}).filter(([cls]) => own(cls));
    if (deprecated.length) library.deprecatedClasses = Object.fromEntries(deprecated.map(([cls, note]) => [cls, visible(note) ? note : 'Deprecated']));
    const conditions = deprecated.map(([cls, note]) => [cls, deprecationCondition(note)]).filter(([, when]) => when)
      .map(([cls, when]) => [cls, visible(when) ? when : 'condition withheld']);
    if (conditions.length) library.deprecationConditions = Object.fromEntries(conditions);
    if (attrs.classes) library.classes = attrs.classes.filter(own);
    const components = children(s, `library:${key}`, 'contains').filter(n => !A(n).noTag)
      .sort(byLabel).map(n => componentFacts(s, n, key, visible));
    const values = new Map();
    const modesByToken = new Map();
    const overrides = new Map();
    const visibleParts = new Set(['layers', 'views', libPart(key)]);
    for (const p of s.ofType('project')) if (A(p).library === key) visibleParts.add(`project-${p.id.slice(8)}`);
    for (const t of info.themes) {
      const theme = s.nodes.get(`theme:${t.id}`);
      if (!theme || t.library !== key || A(theme).library !== key) continue;
      visibleParts.add(`theme-${t.id}`);
      for (const { mode, value, own } of themeValues(s, theme, client)) {
        const row = { value: A(value).value, mode: mode.label, source: value.src };
        const meta = A(mode);
        if (!modesByToken.has(value.label)) modesByToken.set(value.label, new Map());
        // Later registered themes replace the same selector, not different modes.
        modesByToken.get(value.label).set(mode.label, {
          ...row, client: meta.client ?? null, ...(meta.when ? { when: meta.when } : {}),
        });
        if (!own && (A(mode).attr !== 'root' || A(mode).when)) continue;
        (own ? overrides : values).set(value.label, row);
      }
    }
    const tokens = Object.fromEntries([...new Map([...values, ...overrides])].sort(([a], [b]) => a.localeCompare(b, 'en')));
    const tokenModes = Object.fromEntries([...modesByToken].filter(([name, rows]) => rows.size > 1 || !Object.hasOwn(tokens, name))
      .sort(([a], [b]) => a.localeCompare(b, 'en')).map(([name, rows]) => [name, [...rows.values()]]));
    const products = new Set(project ? [project.product] : client ? info.clients[client].products : Object.keys(info.products));
    const visibleLayer = layer => {
      if (!layer || layer === 'core') return true;
      if (layer.startsWith('client:')) return Boolean(client) && layer === `client:${client}`;
      if (layer.startsWith('project:')) return Boolean(project) && layer === `project:${project.id}`;
      if (layer.startsWith('product:')) return products.has(layer.slice(8));
      return true;
    };
    // Filter before matching: an out-of-scope approval can otherwise overwrite a visible one.
    applyApprovals(s, approvalsOf(this.h), { client, visibleLayer });
    const recipes = confirmedRecipes(s).filter(r => r.lib === key && visibleLayer(A(s.nodes.get(r.id)).layer)).map(r => ({
      ...r, places: r.places.filter(p => visibleParts.has(`project-${p.project}`)),
    }));
    const file = join(this.h.dir, 'system', 'intent.json');
    const intent = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
    const guidelines = (Array.isArray(intent) ? intent : intent.guidelines ?? []).filter(g =>
      g.status === 'confirmed' && (!g.client || g.client === client) && (!g.project || g.project === scope.project)
      && (!g.library || g.library === key) && (!g.product || products.has(g.product)) && visibleLayer(g.layer)
    ).sort((a, b) => String(a.id).localeCompare(String(b.id), 'en'));
    const stale = (await this.check()).stale.filter(part => visibleParts.has(part)).sort();
    return { schemaVersion: '1', scope, library, components, tokens, ...(Object.keys(tokenModes).length ? { tokenModes } : {}), recipes, guidelines, stale };
  }

  /** One CSS token: its value in every mode the reader sees. scopeStore does the walling; the pin rule picks the library version. */
  async token(name        , sc        = {}) {
    if (!existsSync(this.h.regFile)) return this.note(sc);
    const info = wikiInfo(this.h); const scoped = hasScope(sc);
    const s = scoped ? scopeStore(this.web(), info, sc) : this.web();
    const client = sc.client ?? info.projects.find((p) => p.id === sc.project)?.client;
    const found = new Map                  (); // library key -> lines
    const own = new Map(); // library key -> the reader's client values
    for (const t of s.ofType('theme')) {
      const rows = [];
      for (const { mode, value, own: override } of themeValues(s, t, client)) {
        if (value.label !== name) continue;
        rows.push(`- ${mode.label} · \`${A(value).value}\` · ${value.src}`);
        const key = String(A(t).library);
        if (override) own.set(key, [...(own.get(key) ?? []), `\`${A(value).value}\` (${value.src})`]);
      }
      if (rows.length) found.set(String(A(t).library), [...(found.get(String(A(t).library)) ?? []), `Files under ${A(t).root}`, ...rows]);
    }
    if (!found.size) return `No token "${name}" in ${scoped ? `what ${scopeLabel(info, sc)} reads` : 'the mapped themes'}.\n${await this.note(sc)}`;
    const keys = [...found.keys()].sort(cmpKey);
    const out = [`# ${name}`, '', ...(scoped ? [`Read as: ${scopeLabel(info, sc)}`, ''] : [])];
    for (const lib of new Set(keys.map(nameOf))) {
      const have = keys.filter((k) => nameOf(k) === lib);
      const pin = scoped ? resolvePin(pinRegistry(this.h.reg), lib, sc) : null;
      if (pin && isPin(pin)) out.push(`## ${pin.key} · decided by the ${pin.layer} layer (${pin.why})`, ...(own.has(pin.key) ? [`**Use for client ${info.clients[client]?.name ?? client}: ${[...new Set(own.get(pin.key))].join(' or ')}.** The client layer overrides core: the :root and other-theme values below are not this client's.`, ''] : []), ...(found.get(pin.key) ?? [`No theme mapped for ${pin.key} sets it here. It is set for: ${have.join(', ')}.`]), '');
      else { if (pin) out.push(`${pin.why}.`, ''); for (const k of have) out.push(`## ${k}`, ...found.get(k), ''); }
    }
    return `${out.join('\n')}${await this.note(sc)}`;
  }
  /** A component entry is answered in its short form unless the full one is asked for ({ summary: false }). Other entries are always whole. */
  async entry(name        , sc        = {}, opt                        = {}) {
    if (name.trim().startsWith('--')) return this.token(name.trim(), sc); // CSS names are case-sensitive, so not through findEntry
    const { list, text } = this.entries(sc); let { hit, others } = findEntry(list, name);
    let header = '';
    if (!hit) {
      const r = this.resolveComponent(list, name, sc);
      if (r?.message) return r.message + await this.note(sc);
      if (r?.entry) { hit = r.entry; header = r.header ? `${r.header}\n\n` : ''; }
    } else if (hasScope(sc)) header = `Read as: ${scopeLabel(wikiInfo(this.h), sc)}\n\n`;
    if (hit) {
      // a component asked for by its full id, in a scope whose pin is another version: say so, do not swap it
      if (hit.kind === 'component' && hasScope(sc) && !header.startsWith('Read as:') && !header.startsWith('Version asked')) {
        const e = hit         ; const pin = resolvePin(pinRegistry(this.h.reg), e.lib , { project: sc.project, client: sc.client });
        header = isPin(pin) ? `Read as: ${scopeLabel(wikiInfo(this.h), sc)} · ${pin.key} · decided by the ${pin.layer} layer (${pin.why})${(e.keys ?? []).includes(pin.key) ? '' : `\nThis entry is ${e.lib}/${e.tag}@${e.ver}, which is not in ${pin.key}; it was asked for by its full id.`}\n\n` : '';
      }
      const isSummary = hit.kind === 'component' && opt.summary !== false;
      const body = isSummary ? summaryOf(text(hit)) : text(hit);
      const otherNote = hit.kind !== 'component' ? '' : isSummary && hasScope(sc)
        ? (() => {
            const alt = this.listed().filter((x) => x.kind === 'component' && x.tag === hit.tag && x.lib === hit.lib && x.id !== hit.id);
            return alt.length ? `\n---\nOther mapped version(s): ${alt.map((x) => x.id.slice(10)).join(', ')} (pass summary=false for differences).\n` : '';
          })()
        : this.others(hit);
      return `${header}${body}${otherNote}${await this.note(sc)}`;
    }
    const walled = hasScope(sc) && this.listed().some((e) => findEntry([e], name).hit);
    if (walled) return `"${name}" is outside what ${scopeLabel(wikiInfo(this.h), sc)} reads. Isolation is ${ISOLATION_TEXT[this.h.reg.isolation]}\n`;
    return others.length ? `No entry named "${name}". Entries whose id or title contain those words (A–Z):\n${others.slice(0, 40).map((e) => `- ${e.id} · ${e.title} · ${e.path}`).join('\n')}${others.length > 40 ? `\n- … ${others.length - 40} more` : ''}\n` : `No entry named "${name}", and none contains those words. Try find <words>.\n`;
  }
  async links(name        , sc        = {}) {
    const { list } = this.entries(sc); let { hit } = findEntry(list, name);
    if (!hit) { const r = this.resolveComponent(list, name, sc); if (r?.message) return r.message; hit = r?.entry; }
    if (!hit) return `No entry named "${name}".\n`;
    const t = (id        ) => list.find((e) => e.id === id) ;
    const back = list.filter((e) => e.links.includes(hit .id)).map((e) => e.id).sort();
    return [`# Links of ${hit.title} (${hit.id})`, '', `Links to (${hit.links.length}):`, ...hit.links.map((id) => `- ${id} · ${t(id).title} · ${t(id).path}`), '', `Linked from (${back.length}):`, ...back.map((id) => `- ${id} · ${t(id).title} · ${t(id).path}`), ''].join('\n');
  }
  async find(query        , sc        = {}) {
    const { list } = this.entries(sc); const { hit, others } = findEntry(list, query);
    const all = hit ? [hit] : others;
    return `${all.length} entr${all.length === 1 ? 'y' : 'ies'} for "${query}" (A–Z):\n${all.slice(0, 60).map((e) => `- ${e.id} · ${e.kind} · ${e.title} · ${e.path}`).join('\n')}${all.length > 60 ? `\n- … ${all.length - 60} more` : ''}\n${await this.note(sc)}`;
  }
  async status(cli        ) {
    const r = this.h.reg; const has = existsSync(this.h.regFile);
    const fresh = has ? await this.check() : null;
    const reg = pinRegistry(r);
    const pinsText = (pins                         ) => Object.entries(pins ?? {}).sort().map(([n, v]) => `${n} ${v}`).join(', ') || 'none';
    const versions = libraryNames(reg).map((n) => `${n}: ${versionsOf(reg, n).join(', ')} (core default: ${r.defaults[n] ?? (versionsOf(reg, n).length === 1 ? `${versionsOf(reg, n)[0]}, the only version` : 'not set')})`);
    const oldTop = join(homedir(), 'MDIL');
    const old = [oldTop, join(oldTop, 'knowledge')].filter((d) => existsSync(join(d, 'registry.json')) && resolve(d) !== resolve(this.h.dir));
    const layout = old.map((d) => `Older knowledge base found at ${d}. It is not used and nothing was moved. The default shared folder is now ${join(homedir(), 'MDIL-knowledge')}.`);
    return [`MDIL home: ${this.h.dir}${has ? '' : ' (not created yet)'}`, ...layout, `CLI: node "${cli}"`, `Isolation: ${r.isolation}`,
      `Libraries and versions: ${versions.join('; ') || 'none'}`,
      `Themes: ${r.themes.map((t) => `${t.id} (for ${t.library})`).join(', ') || 'none'}`,
      `Products: ${Object.entries(r.products).sort().map(([k, v]) => `${k} (${v.name}; pins: ${pinsText(v.pins)})`).join(', ') || 'none'}`,
      `${r.clientLabel ?? 'Client'}s: ${Object.entries(r.clients).sort().map(([k, v]) => `${k} (${v.name}; pins: ${pinsText(v.pins)})`).join(', ') || 'none'}`,
      `Projects: ${[...r.projects].sort((a, b) => a.id.localeCompare(b.id)).map((p) => { const x = pinOfProject(r, p); return `${p.id} (product ${p.product}, client ${p.client ?? 'none'}, ${isPin(x) ? `${x.key} by the ${x.layer} layer` : p.library + ', no version decided'})`; }).join(', ') || 'none'}`,
      ...registryOverlaps(r).map((x) => `Layer overlap: ${x}. Counts would double. Run: mdil unmap project <id>, then map the library and each product folder separately.`),
      `Entries: ${this.listed().length}`,
      ...[approvalsNote(this.h)].filter(Boolean),
      ...(absentParts(r).length ? [`Not on this machine (kept as last built): ${absentParts(r).join(', ')}.`] : []),
      ...movedLibraries(r).map(movedNote),
      fresh ? (fresh.stale.length ? `Out of date: ${fresh.stale.join(', ')}. Run /mdil-refresh.` : `Up to date (checked in ${fresh.checkMs} ms).`) : 'Nothing mapped yet.', ''].join('\n');
  }
}
