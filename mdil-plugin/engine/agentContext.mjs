// Agent context pack: what an AI agent reads before designing a new screen with the library.
// Built only from the tag map (what exists) and the prototype map (how screens really use it), so every
// tag, setting and value in it exists in the library or is flagged. Deterministic, no timestamps.

const short = (s = '', n = 90) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
// one entry per part: "tag×2" when always there, "tag×1..n" when repeated, "tag?" when only in some cases (by data type, state, ...)
const madeOfText = (t        ) => {
  const parts = new Map                                                          ();
  for (const m of t.madeOf) {
    if (!m.tag) continue;
    const p = parts.get(m.tag) ?? { fixed: 0, many: false, maybe: false };
    if (m.when || m.count.startsWith('0')) p.maybe = true; else { p.fixed += Number.parseInt(m.count, 10) || 1; p.many ||= m.count.includes('n'); }
    parts.set(m.tag, p);
  }
  return [...parts].map(([tag, p]) => (p.fixed ? `${tag}×${p.many ? `${p.fixed}..n` : p.fixed}` : `${tag}?`)).join(' + ');
};
const count =     (xs     , key                  ) => { const m = new Map                (); for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])); };

export function buildAgentContext(lib         , map          , opts                                                                                                   = {})               {
  const hide = new Set(opts.hide ?? []);
  const uses = map.uses.filter((u) => !hide.has(u.screen));
  const byId = new Map(uses.map((u) => [u.id, u]));
  const ex = (u     ) => `${u.file}:${u.line}`;
  const nEx = opts.examplesPerTag ?? 2, nVal = opts.valuesPerSetting ?? 3, nSet = opts.settingsPerTag ?? 6;

  const usage = (t        )           => {
    const us = uses.filter((u) => u.tag === t.tag);
    const real = us.filter((u) => u.how !== 'hand-built');
    const names = count(real.flatMap((u) => u.settings.filter((s) => s.ok && s.name !== '...')), (s) => s.name).slice(0, nSet).map(([n]) => n);
    const settings = names.map((name) => {
      const ss = real.flatMap((u) => u.settings.filter((s) => s.ok && s.name === name));
      const p = t.props.find((x) => x.attr === name);
      return {
        name, values: count(ss.filter((s) => !s.bound), (s) => s.value).slice(0, nVal), fromData: ss.filter((s) => s.bound).length,
        ...(p?.kind === 'variant' && p.options.length ? { options: p.options } : {}),
      };
    });
    // examples: prefer real uses with the most literal settings, one per file first
    const ranked = [...real].sort((a, b) => b.settings.filter((s) => !s.bound).length - a.settings.filter((s) => !s.bound).length || a.id - b.id);
    const examples           = []; const files = new Set        ();
    for (const u of ranked) if (examples.length < nEx && !files.has(u.file)) { examples.push(ex(u)); files.add(u.file); }
    for (const u of ranked) if (examples.length < nEx && !examples.includes(ex(u))) examples.push(ex(u));
    return {
      tag: t.tag, kind: t.kind, summary: short(t.summary), ...(t.kind === 'recipe' ? { madeOf: madeOfText(t) } : {}),
      used: us.length, screens: [...new Set(us.map((u) => u.screen))].sort(), how: Object.fromEntries(count(us, (u) => u.how)), settings, examples,
    };
  };
  const usedTags = new Set(uses.map((u) => u.tag));
  const byUse = (a          , b          ) => b.used - a.used || a.tag.localeCompare(b.tag);
  const recipes = lib.tags.filter((t) => t.kind === 'recipe' && usedTags.has(t.tag)).map(usage).sort(byUse);
  const ingredients = lib.tags.filter((t) => t.kind !== 'recipe' && usedTags.has(t.tag)).map(usage).sort(byUse);

  // what components hold: parent tag [slot] -> child tags (real uses and by-hand ones alike)
  const kids = new Map               ();
  for (const u of uses) { const p = u.parent ? byId.get(u.parent) : undefined; if (!p) continue; const k = `${p.tag}${u.slot ? `[${u.slot}]` : ''}`; kids.set(k, [...(kids.get(k) ?? []), u]); }
  const patterns = [...kids].flatMap(([inside, us]) => count(us, (u) => u.tag).filter(([, n]) => n >= 2).slice(0, 4).map(([tag, n]) => ({ inside, holds: tag, places: n, example: ex(us.find((u) => u.tag === tag) ) })))
    .sort((a, b) => b.places - a.places || a.inside.localeCompare(b.inside) || a.holds.localeCompare(b.holds)).slice(0, 25);

  // sibling groups: components placed together in one container
  const sib = new Map               ();
  for (const u of uses) { const k = `${u.file}|${u.parent ?? u.region}|${u.slot ?? ''}|${u.container ?? ''}`; sib.set(k, [...(sib.get(k) ?? []), u]); }
  const covered = new Set(map.checks.coveredByRecipe.map((r) => r.uses.join()));
  const recipeSets = lib.tags.filter((t) => t.kind === 'recipe').map((t) => new Set(t.madeOf.map((m) => m.tag).filter(Boolean)));
  const sig = new Map                             ();
  for (const g of sib.values()) {
    const tags = [...new Set(g.map((u) => u.tag))].filter((t) => !t.startsWith('(no tag)'));
    // placed together = in one component slot or one plain container; sharing only a function is not a group
    if (tags.length < 2 || covered.has(g.map((u) => u.id).join()) || (!g[0].parent && !g[0].container)) continue;
    const parent = g[0].parent ? byId.get(g[0].parent) : undefined;
    if (parent && lib.tags.find((t) => t.tag === parent.tag)?.kind === 'recipe') continue; // inside a recipe already
    const k = tags.sort().join(' + ');
    sig.set(k, { groups: [...(sig.get(k)?.groups ?? []), g] });
  }
  const recurring = [...sig].map(([parts, v]) => ({ parts, v, places: v.groups.length, where: new Set(v.groups.map((g) => `${g[0].file}|${g[0].region}`)).size }))
    .filter((x) => x.places >= 2 && x.where >= 2).sort((a, b) => b.places - a.places || a.parts.localeCompare(b.parts));
  const groups = recurring.slice(0, 15).map((x) => ({ parts: x.parts, places: x.places, example: ex(x.v.groups[0][0]) }));
  const proposals             = recurring
    .filter((x) => !recipeSets.some((s) => x.parts.split(' + ').every((t) => s.has(t)))) // a recipe already has these parts
    .filter((x) => x.parts.split(' + ').some((t) => lib.tags.find((l) => l.tag === t)?.kind === 'ingredient'))
    .slice(0, 6).map((x) => {
      const orders = count(x.v.groups, (g) => g.map((u) => `${u.tag}${u.repeated ? '×n' : ''}`).filter((t, j, a) => t !== a[j - 1]).join(' → '));
      const insides = count(x.v.groups, (g) => { const p = g[0].parent ? byId.get(g[0].parent) : undefined; return p ? `${p.tag}${g[0].slot ? `[${g[0].slot}]` : ''}` : g[0].container ? 'a plain container' : 'the page'; });
      const stableId = x.parts.split(' + ').join('+');
      return { id: stableId, status: 'unconfirmed'         , parts: x.parts.split(' + '), order: orders[0][0], inside: insides[0][0], places: x.places, examples: x.v.groups.slice(0, 3).map((g) => ex(g[0])) };
    });

  const keep = (s        ) => !hide.has(s);
  const handBuilt = map.checks.handBuilt.map((h) => ({ ...h, count: uses.filter((u) => u.how === 'hand-built' && u.tag === h.tag).length, example: (uses.find((u) => u.how === 'hand-built' && u.tag === h.tag) && ex(uses.find((u) => u.how === 'hand-built' && u.tag === h.tag) )) ?? '' }))
    .filter((h) => h.count).map(({ tag, count: n, advice, example }) => ({ tag, count: n, advice, example }));
  const sameAsRecipe = map.checks.coveredByRecipe.filter((r) => r.uses.every((id) => byId.has(id)))
    .map((r) => ({ where: `${r.file}:${r.line}`, parts: count(r.uses.map((id) => byId.get(id) ), (u) => u.tag).map(([t, n]) => `${t}×${n}`).join(' + '), recipes: r.recipes }));
  return {
    schemaVersion: '1.0.0',
    source: { screens: map.screens.map((s) => s.screen).filter(keep), uses: uses.length, hidden: [...hide].sort() },
    rules: [
      'Use only tags, settings and values listed here or in the tag map. Never invent a component, setting or value.',
      'Use a recipe when one covers the need; fall back to ingredients only when no recipe does.',
      'When nothing fits, propose a new recipe built only from existing ingredients, and mark it unconfirmed until the owner approves it.',
      'Settings are written as tag attributes (kebab-case). "from data" means screens bind that setting to their own data.',
    ],
    recipes, ingredients,
    unused: {
      recipes: lib.tags.filter((t) => t.kind === 'recipe' && !usedTags.has(t.tag)).map((t) => ({ tag: t.tag, summary: short(t.summary, 70), madeOf: madeOfText(t) })),
      ingredients: lib.tags.filter((t) => t.kind !== 'recipe' && !usedTags.has(t.tag)).map((t) => ({ tag: t.tag, summary: short(t.summary, 70) })),
    },
    patterns, groups, handBuilt, sameAsRecipe, proposals,
    avoid: map.checks.settingsNotInLibrary.map(({ tag, setting, note, count: n }) => ({ tag, setting, note, count: n })),
  };
}

export function contextMarkdown(c              )         {
  const L           = ['# Component context for designing a new screen', ''];
  L.push(`Built from ${c.source.uses} component uses on ${c.source.screens.length} screens: ${c.source.screens.join(', ')}.${c.source.hidden.length ? ` Hidden: ${c.source.hidden.join(', ')}.` : ''}`, '');
  L.push('## Rules', '', ...c.rules.map((r) => `- ${r}`), '');
  const block = (t          ) => {
    L.push(`### <${t.tag}> · used ${t.used}× on ${t.screens.join(', ')}${t.how['hand-built'] ? ` (${t.how['hand-built']} by hand)` : ''}`);
    if (t.summary) L.push(t.summary);
    if (t.madeOf) L.push(`Made of: ${t.madeOf}`);
    for (const s of t.settings) {
      const vals = s.values.map(([v, n]) => `${v === '' ? '""' : v} ${n}`).join(', ');
      L.push(`- ${s.name}: ${[vals, s.fromData ? `from data ${s.fromData}` : ''].filter(Boolean).join('; ')}${s.options ? ` (options: ${s.options.join('|')})` : ''}`);
    }
    if (t.examples.length) L.push(`- e.g. ${t.examples.join(', ')}`);
    L.push('');
  };
  L.push('## Recipes used on the screens', ''); c.recipes.forEach(block);
  L.push('## Ingredients used on the screens', ''); c.ingredients.forEach(block);
  L.push('## Available but not used yet', '', '**Recipes:**', ...c.unused.recipes.map((r) => `- <${r.tag}>: ${r.summary}${r.madeOf ? ` [${r.madeOf}]` : ''}`), '', '**Ingredients and parts:** ' + c.unused.ingredients.map((i) => `<${i.tag}>`).join(', '), '');
  L.push('## What goes inside what', '', ...c.patterns.map((p) => `- ${p.inside} holds ${p.holds} (${p.places}×, e.g. ${p.example})`), '');
  L.push('## Components placed together', '', ...c.groups.map((g) => `- ${g.parts} (${g.places} places, e.g. ${g.example})`), '');
  L.push('## Built by hand: use the tag instead', '', ...c.handBuilt.map((h) => `- ${h.tag} ×${h.count}: ${h.advice} (e.g. ${h.example})`), '');
  if (c.sameAsRecipe.length) L.push('## Places with exactly a recipe\'s parts, without the recipe', '', ...c.sameAsRecipe.map((r) => `- ${r.where}: ${r.parts} → ${r.recipes.map((x) => `<${x}>`).join(' / ')}`), '');
  L.push('## Proposed recipes (unconfirmed: built only from existing parts, not approved)', '', ...(c.proposals.length ? c.proposals.map((p) => `- ${p.id}: ${p.order}, inside ${p.inside} (${p.places} places, e.g. ${p.examples.join(', ')})`) : ['- none']), '');
  L.push('## Settings screens use that the library does not define (do not copy)', '', ...(c.avoid.length ? c.avoid.map((a) => `- ${a.tag} ${a.setting} ×${a.count}: ${a.note}`) : ['- none']), '');
  return L.join('\n');
}

/** Would an agent holding only this pack have the tags a screen needs? Checks names against the pack, never against the screen's own code. */
export function hiddenScreenCheck(lib         , map          , screen        ) {
  const ctx = buildAgentContext(lib, map, { hide: [screen] });
  const md = contextMarkdown(ctx);
  const own = map.uses.filter((u) => u.screen === screen && !u.tag.startsWith('(no tag)'));
  const needed = [...new Set(own.map((u) => u.tag))].sort();
  const withExamples = new Set([...ctx.recipes, ...ctx.ingredients].map((t) => t.tag));
  const listed = new Set([...withExamples, ...ctx.unused.recipes.map((r) => r.tag), ...ctx.unused.ingredients.map((r) => r.tag)]);
  const kindOfSetting = (tag        , name        ) => lib.tags.find((t) => t.tag === tag)?.props.find((p) => p.attr === name)?.kind;
  // design choices only (variant and on/off settings); labels and other text are content, not something to look up
  const pairs = [...new Set(own.flatMap((u) => u.settings.filter((s) => s.ok && !s.bound && ['variant', 'boolean'].includes(kindOfSetting(u.tag, s.name) ?? '')).map((s) => `${u.tag} ${s.name}=${s.value}`)))];
  const seen = new Set([...ctx.recipes, ...ctx.ingredients].flatMap((t) => t.settings.flatMap((s) => [...s.values.map(([v]) => `${t.tag} ${s.name}=${v}`), ...(s.options ?? []).map((o) => `${t.tag} ${s.name}=${o}`)])));
  const libTags = new Set(lib.tags.map((t) => t.tag));
  const packTags = [...new Set([...md.matchAll(/<([a-z][a-z0-9]*-[a-z0-9-]+)>/g)].map((m) => m[1]))];
  return {
    screen, needed: needed.length,
    inPack: needed.filter((t) => listed.has(t)).length, withRealExamples: needed.filter((t) => withExamples.has(t)).length,
    missingExamples: needed.filter((t) => !withExamples.has(t)),
    recipesNeeded: needed.filter((t) => lib.tags.find((l) => l.tag === t)?.kind === 'recipe'),
    recipesWithExamples: needed.filter((t) => lib.tags.find((l) => l.tag === t)?.kind === 'recipe' && withExamples.has(t)),
    literalSettings: pairs.length, literalSettingsShownInPack: pairs.filter((p) => seen.has(p)).length,
    packNamesNotInLibrary: packTags.filter((t) => !libTags.has(t)),
    packChars: md.length,
  };
}
