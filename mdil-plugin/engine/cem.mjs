// Custom Elements Manifest reader (custom-elements.json: Lit, Stencil, Shoelace, FAST and other web components).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
/** The manifest file of a package: the one package.json names, else custom-elements.json at the root or in dist/. */
export function manifestOf(dir) {
  const pkg = existsSync(join(dir, 'package.json')) ? json(join(dir, 'package.json')) : null;
  return [pkg?.customElements, 'custom-elements.json', 'dist/custom-elements.json'].filter(Boolean).map((f) => join(dir, f)).find(existsSync) ?? null;
}

export function cemLibrary(cfg) {
  const tags = [];
  for (const mod of json(cfg.manifest).modules ?? []) {
    for (const d of mod.declarations ?? []) {
      if (!d.tagName) continue;
      const attrs = d.attributes ?? (d.members ?? []).filter((m) => m.attribute).map((m) => ({ ...m, name: m.attribute }));
      const props = attrs.map((a) => {
        const type = a.type?.text ?? 'string';
        const parts = type.split('|').map((x) => x.trim()).filter((x) => x && x !== 'undefined' && x !== 'null');
        const options = parts.length > 1 && parts.every((x) => /^(['"]).*\1$/.test(x)) ? parts.map((x) => x.slice(1, -1)) : [];
        const def = a.default === undefined ? undefined : String(a.default).replace(/^(['"])(.*)\1$/, '$2');
        return { name: a.name, attr: a.name, property: a.fieldName ?? a.name, kind: options.length ? 'variant' : type === 'boolean' ? 'boolean' : 'text', options, type, use: a.description ?? '', ...(def !== undefined ? { default: def } : {}) };
      });
      const events = (d.events ?? []).map((e) => e.name).filter(Boolean).sort();
      for (const e of events) props.push({ name: e, attr: e, property: e, kind: 'event', options: [], type: 'CustomEvent', use: '' });
      tags.push({
        tag: d.tagName, id: d.tagName, kind: 'ingredient', fn: d.name, name: d.name, rootClass: null, builtOn: null, madeOf: [],
        summary: d.summary ?? d.description ?? '', props, events,
        slots: (d.slots ?? []).map((s) => s.name || 'default').sort(), tokens: (d.cssProperties ?? []).map((p) => p.name).sort(),
        source: mod.path, code: { html: `<${d.tagName}></${d.tagName}>` },
      });
    }
  }
  return { lib: { tags: tags.sort((a, b) => a.tag.localeCompare(b.tag)), untagged: [] } };
}
