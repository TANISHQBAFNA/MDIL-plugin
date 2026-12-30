// Tag-library map: a join of the library's own machine-readable sources, no guessing.
//   specs   = generated tag specs (tag, props with type/default/options, events, nested child tags)
//   catalog = design-system catalog (tier, folder, declared `uses`, tokens per component)
//   render  = each component's render() source, read only for made-of order, count and conditions
import { readSpecs } from './specs.mjs';
import { existsSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { parseJsFile } from './jsParser.mjs';
import { parseTokenLibrary } from './tokens.mjs';

const optText = (o         ) => (typeof o === 'string' ? o : ((o                    )?.use ?? ''));
const RECIPE_SCHEMA = /^recipes?-([a-z0-9]+)-([a-z0-9-]+)-(\d+)$/i;
export const recipeScopeOf = tag => RECIPE_SCHEMA.exec(tag)?.[1].toLowerCase();

export function buildTagMap(input             ) {
  const specs         = readSpecs(input.specsFile);
  const catalog                = JSON.parse(readFileSync(input.catalogFile, 'utf8')).components;
  const tokens = parseTokenLibrary(input.dsRoot, input.tokenFiles);
  const prefix = tokens.prefix ?? '';
  const recipePrefix = `${prefix}-recipe-`;
  const isRecipeTag = (tag) => tag.startsWith(recipePrefix) || RECIPE_SCHEMA.test(tag);
  const idOf = (tag        ) => {
    if (tag.startsWith(recipePrefix)) return tag.slice(recipePrefix.length);
    if (RECIPE_SCHEMA.test(tag)) return tag.replace(/^recipes?-/i, '');
    return prefix && tag.startsWith(`${prefix}-`) ? tag.slice(prefix.length + 1) : tag;
  };

  const cat = new Map(catalog.map((c) => [c.id, c]));
  const tagById = new Map(specs.map((s) => [idOf(s.tag), s.tag]));
  const kindOf = (id        , tag = '')       => {
    const tier = (cat.get(id) ?? cat.get(tag))?.tier;
    if (tier === 'recipe' || (tag && isRecipeTag(tag))) return 'recipe';
    return tier === 'ingredient' ? 'ingredient' : tier === 'base' ? 'base' : 'part';
  };
  // DS components that exist but have no tag (placed as their children side by side), and render helpers like icon()
  const untagged = catalog.filter((c) => !tagById.has(c.id)).map((c) => c.id).sort();
  const resolve = (id        )                 =>
    tagById.has(id) ? kindOf(id, tagById.get(id)) : cat.has(id) ? 'untagged' : existsSync(join(input.dsRoot, 'base', `${id}.js`)) ? 'helper' : 'unresolved';

  const tags             = specs.map((s) => {
    const id = idOf(s.tag);
    const c = cat.get(id) ?? cat.get(s.tag);
    const jsFile = c?.files?.js ? posix.join(c.path, c.files.js) : null;
    let madeOf           = [];
    if (jsFile && existsSync(join(input.dsRoot, jsFile))) {
      madeOf = parseJsFile(readFileSync(join(input.dsRoot, jsFile), 'utf8'), jsFile, prefix, `${prefix}-${id}`).madeOf
        .filter((m) => m.targetId !== id)
        .map((m, i) => ({
          id: m.targetId, tag: tagById.get(m.targetId) ?? null, kind: resolve(m.targetId), order: i + 1, count: m.count,
          inside: m.nestingPath, ...(m.condition ? { when: m.condition } : {}), ...(m.presets ? { settings: m.presets } : {}),
        }));
    }
    const via = [...new Set(s.props.map((p) => p.via).filter((v)              => Boolean(v)))];
    const recipeScope = recipeScopeOf(s.tag);
    return {
      tag: s.tag, id, kind: kindOf(id, s.tag), ...(recipeScope ? { recipeScope } : {}), name: s.name, family: s.family, summary: s.summary, fn: s.fn, iface: s.iface,
      canonicalId: s.canonicalId ?? s.alias, deprecated: s.deprecated,
      builtOn: via[0] ?? null, ...(c?.version ? { version: String(c.version) } : {}), dsPath: c?.path ?? null, rootClass: c?.root?.class ?? null,
      props: s.props.map((p) => ({ name: p.name, attr: p.attr, property: p.alias, kind: p.kind, type: p.type, default: p.default, options: Object.keys(p.options ?? {}), ...(p.via ? { via: p.via } : {}), ...(p.use ? { use: p.use } : {}), ...(Object.values(p.options ?? {}).some(optText) ? { optionUse: Object.fromEntries(Object.entries(p.options ?? {}).filter(([, o]) => optText(o)).map(([k, o]) => [k, optText(o)])) } : {}) })),
      events: s.events, childTags: (s.tags ?? s.nested ?? []).map((t) => tagById.get(t) ?? t), itemTag: input.itemChild?.[id] ? (tagById.get(input.itemChild[id]) ?? null) : null,
      tokens: (c?.tokens ?? []).slice().sort(), madeOf,
      ...(c?.rules && (c.rules.do?.length || c.rules.dont?.length) ? { rules: c.rules } : {}),
    };
  });

  // ---- checks: report, never repair ----
  const unresolved = tags.flatMap((t) => t.madeOf.filter((m) => m.kind === 'unresolved').map((m) => ({ from: t.tag, id: m.id })));
  const sourceDisagreements = tags.filter((t) => t.kind === 'recipe' || t.madeOf.length).map((t) => {
    const render = new Set(t.madeOf.filter((m) => m.kind !== 'helper').map((m) => m.id));
    const nested = new Set(specs.find((s) => s.tag === t.tag) .nested);
    const uses = new Set((cat.get(t.id)?.uses ?? []).filter((u) => resolve(u) !== 'helper'));
    const only = (a             , ...others               ) => [...a].filter((x) => others.every((o) => !o.has(x))).sort();
    return { tag: t.tag, onlyInRender: only(render, nested, uses), onlyInSpecsNested: only(nested, render), onlyInCatalogUses: only(uses, render) };
  }).filter((d) => d.onlyInRender.length || d.onlyInSpecsNested.length || d.onlyInCatalogUses.length);
  const usedByRecipe = new Set(tags.filter((t) => t.kind === 'recipe').flatMap((t) => t.madeOf.map((m) => m.id)));
  const recipeInRecipe = tags.filter((t) => t.kind === 'recipe').flatMap((t) => [...new Set(t.madeOf.filter((m) => m.kind === 'recipe').map((m) => m.id))].map((id) => `${t.tag} > ${tagById.get(id)}`));
  // a token the catalog lists but the token files lack is fine when the component's own CSS declares it (a local hook)
  const cssOf = (t          ) => { const c = t.dsPath && cat.get(t.id); const f = c ? join(input.dsRoot, c.path, `${t.id}.css`) : ''; return f && existsSync(f) ? readFileSync(f, 'utf8') : ''; };
  const unknownTokens = tags.flatMap((t) => { const css = cssOf(t); return t.tokens.filter((k) => !tokens.tokens[k] && !css.includes(`${k}:`)).map((k) => ({ tag: t.tag, token: k })); });
  const localTokens = tags.reduce((n, t) => { const css = cssOf(t); return n + t.tokens.filter((k) => !tokens.tokens[k] && css.includes(`${k}:`)).length; }, 0);
  const dupe = (xs          ) => xs.filter((x, i) => xs.indexOf(x) !== i);

  const count = (k      ) => tags.filter((t) => t.kind === k).length;
  return {
    schemaVersion: '2.0.0',
    counts: {
      tags: tags.length, base: count('base'), parts: count('part'), ingredients: count('ingredient'), recipes: count('recipe'),
      untaggedComponents: untagged.length, props: tags.reduce((n, t) => n + t.props.length, 0),
      tagsWithEvents: tags.filter((t) => t.events.length).length, recipesBuiltOnOneIngredient: tags.filter((t) => t.builtOn).length,
      tokens: tokens.totalCount, tokensSemantic: tokens.semanticCount, tokensCore: tokens.coreCount,
    },
    tokens: { files: tokens.files, prefix: tokens.prefix, modeAxes: tokens.modeAxes, names: Object.keys(tokens.tokens) },
    untagged,
    untaggedRoots: Object.fromEntries(untagged.map((id) => [id, cat.get(id)?.root?.class ?? null])),
    tags,
    checks: {
      unresolved,
      duplicateTags: dupe(tags.map((t) => t.tag)),
      duplicateAttrs: tags.flatMap((t) => dupe(t.props.map((p) => p.attr)).map((a) => `${t.tag}[${a}]`)),
      unknownTokens,
      localHookTokens: localTokens,
      recipeInRecipe,
      ingredientsNoRecipeUses: tags.filter((t) => t.kind === 'ingredient' && !usedByRecipe.has(t.id)).map((t) => t.tag),
      sourceDisagreements,
    },
  };
}
