// Portable paths: registry stores ~/… when a folder sits under the home directory, so the same knowledge base works on another Mac.
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HOME = homedir();
/** The folder behind a path, with symlinks and (on a case-insensitive disk) letter case resolved. For comparing only: stored paths stay as written. */
export const canon = (p) => { try { return realpathSync.native(p); } catch { return p; } };
export const sameFolder = (a, b) => canon(a) === canon(b);
export const inside = (dir, p) => { const d = canon(dir); const c = canon(p); return c === d || c.startsWith(`${d}/`); };
export const packPath = (p) => (typeof p === 'string' && (p === HOME || p.startsWith(`${HOME}/`)) ? `~${p.slice(HOME.length)}` : p);
export const unpackPath = (p) => (typeof p === 'string' && (p === '~' || p.startsWith('~/')) ? join(HOME, p.slice(2)) : p);

const PATH_KEYS = ['root', 'dsRoot', 'specs', 'items', 'catalog', 'reference', 'package'];
export function unpackRegistry(reg) {
  for (const lib of Object.values(reg.libraries ?? {})) for (const k of PATH_KEYS) if (lib[k]) lib[k] = unpackPath(lib[k]);
  for (const t of reg.themes ?? []) if (t.root) t.root = unpackPath(t.root);
  for (const p of reg.projects ?? []) if (p.root) p.root = unpackPath(p.root);
  return reg;
}
export function packRegistry(reg) {
  const copy = JSON.parse(JSON.stringify(reg));
  for (const lib of Object.values(copy.libraries ?? {})) for (const k of PATH_KEYS) if (lib[k]) lib[k] = packPath(lib[k]);
  for (const t of copy.themes ?? []) if (t.root) t.root = packPath(t.root);
  for (const p of copy.projects ?? []) if (p.root) p.root = packPath(p.root);
  return copy;
}
