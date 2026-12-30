// Which version of a library a read or a project uses. One rule, layer order: project, client, product, core default.
// Every answer says which layer decided it. Nothing here guesses: with no pin at any layer and several versions mapped, it says so.
import { cmpVer, keyOf, nameOf, verOf } from './semver.mjs';

export const libraryNames = (r             ) => [...new Set(Object.values(r.libraries).map((l) => l.name))].sort();
export const versionsOf = (r             , name        ) => Object.values(r.libraries).filter((l) => l.name === name).map((l) => l.version).sort(cmpVer);

/** The library version for `name` in this scope, and the layer that decided it. */
export function resolvePin(r             , name        , scope           = {})                   {
  const vers = versionsOf(r, name);
  const proj = scope.project ? r.projects.find((p) => p.id === scope.project) : undefined;
  // a pin says what should be used; the code may load something else, and every answer that names the version says so
  const mk = (v, layer, why) => {
    const other = (proj?.loads ?? []).filter((x) => x.name === name && x.version !== v);
    return { key: keyOf(name, v), layer, why: other.length ? `${why}; WARNING: its code loads ${other.map((x) => `${name} ${x.version} from ${x.from}/`).join(' and ')}, not ${v}` : why, mapped: vers.includes(v) };
  };
  if (proj && verOf(proj.library) && nameOf(proj.library) === name) return mk(verOf(proj.library), 'project', `project pin: ${proj.name} uses ${proj.library}${proj.pinBy ? ` (${proj.pinBy.replace(/^project pin,? ?/, '')})` : ''}`);
  const client = scope.client ?? proj?.client ?? undefined;
  const cp = client ? r.clients[client]?.pins?.[name] : undefined;
  if (client && cp) return mk(cp, 'client', `client pin: ${r.clients[client].name} uses ${name} ${cp}`);
  // a client read that names no project or product: the client's own products decide, when they agree
  if (client && !proj && !scope.product) {
    const each = (r.clients[client]?.products ?? []).map((id) => ({ id, pin: resolvePin(r, name, { product: id }) }));
    if (each.some((x) => x.pin.layer === 'product')) {
      if (new Set(each.map((x) => x.pin.key)).size === 1) return each.find((x) => x.pin.layer === 'product').pin;
      return { ambiguous: vers.map((v) => keyOf(name, v)), name, why: `the products of client ${r.clients[client].name} use different versions of ${name} (${each.map((x) => `${r.products[x.id]?.name ?? x.id}: ${x.pin.key ? verOf(x.pin.key) : 'not decided'}`).join(', ')}); name the project` };
    }
  }
  const product = scope.product ?? proj?.product;
  const pp = product ? r.products[product]?.pins?.[name] : undefined;
  if (product && pp) return mk(pp, 'product', `product pin: ${r.products[product].name} uses ${name} ${pp}`);
  const d = r.defaults?.[name];
  if (d) return mk(d, 'core', `core default: ${name} ${d}`);
  if (vers.length === 1) return mk(vers[0], 'core', `core default: ${name} ${vers[0]} is the only mapped version`);
  return { ambiguous: vers.map((v) => keyOf(name, v)), name, why: `no pin for ${name} at the project, client, product or core layer, and ${vers.length} versions are mapped (${vers.join(', ')})` };
}
export const isPin = (x                  )           => 'key' in x;
