// View generator: builds every Markdown entry from the graph plus the registry layer map.
import { wikiContext } from './context.mjs';
import { renderCore } from './render-core.mjs';
import { renderUsage } from './render-usage.mjs';
import { renderLayers } from './render-layers.mjs';
import { collectLinks } from './links.mjs';

export { LAYER_RULE, VERSION_RULE, ISOLATION_TEXT } from './rules.mjs';

/** Build every entry. With scope (a project id), the store is already narrowed to what that project reads. */
export function buildWiki(s, info, scope) {
  const c = wikiContext(s, info, scope);
  renderCore(c);
  renderUsage(c);
  renderLayers(c);
  if (info.clientLabel) for (const e of c.entries.values()) { e.title = relabel(e.title, info.clientLabel); if (e.text) e.text = relabel(e.text, info.clientLabel); }
  return collectLinks(c.entries);
}

/** `clientLabel` in registry.json ("Bank", "Brand", "Tenant" ...) is what pages call a client. Ids, paths, flags and code blocks keep "client". */
export function relabel(text, label) {
  const word = (m, c, s) => { const w = c === 'C' ? label[0].toUpperCase() + label.slice(1) : label[0].toLowerCase() + label.slice(1); return `${w}${s}`; };
  return String(text ?? '').split(/(```[\s\S]*?```|`[^`\n]*`|\]\([^)]*\))/).map((part, i) => (i % 2 ? part : part.replace(/(?<![\w:./\-])([Cc])lient(s?)(?![\w/\-=]|:[\w-]|\.\w)/g, word))).join('');
}
