// The version a lockfile installed for one project: npm, yarn (classic and 2+) and pnpm, in the project folder or at its workspace root.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

const one = (versions) => (new Set(versions).size === 1 ? versions[0] : null);

/** package-lock.json. `at` is the project's folder below the lockfile ('' when they are the same). */
function npm(text, name, at) {
  let j; try { j = JSON.parse(text); } catch { return null; } // unreadable lockfile: no evidence
  const ver = (k) => { const e = j.packages?.[k]; return e?.link ? j.packages[e.resolved]?.version : e?.version; };
  return (at && ver(`${at}/node_modules/${name}`)) || ver(`node_modules/${name}`) || j.dependencies?.[name]?.version || null;
}

/** yarn.lock: one block per resolved version, headed by the ranges it answers. The project's own range picks the block. */
function yarn(text, name, at, range) {
  const found = [];
  for (const block of text.split(/\n(?=\S)/)) {
    const head = block.split('\n')[0]; if (!head.endsWith(':')) continue;
    const ranges = head.slice(0, -1).split(', ').map((x) => x.replace(/^"|"$/g, '')).filter((x) => x.startsWith(`${name}@`)).map((x) => x.slice(name.length + 1).replace(/^npm:/, ''));
    const version = ranges.length && /^\s+version:? +"?([^"\s]+)/m.exec(block)?.[1];
    if (version) found.push({ ranges, version });
  }
  return found.find((f) => f.ranges.includes(range))?.version ?? one(found.map((f) => f.version));
}

/** pnpm-lock.yaml (v5 to v9): what this project's importer installed, else the only version of the package in the file. */
function pnpm(text, name, at) {
  const entries = []; const stack = [];
  for (const line of text.split('\n')) {
    const m = /^( *)([^\s#].*?):(?: +(.*))?$/.exec(line); if (!m) continue;
    while (stack.length && stack[stack.length - 1].indent >= m[1].length) stack.pop();
    stack.push({ indent: m[1].length, key: m[2].replace(/^['"]|['"]$/g, '') });
    entries.push({ path: stack.map((x) => x.key), value: (m[3] ?? '').replace(/^['"]|['"]$/g, '') });
  }
  const version = (v) => /^\d[^(_\s]*/.exec(v)?.[0] ?? null; // drop the peer suffix: 1.0.0(react@18.2.0)
  for (const { path, value } of entries) {
    const rest = path[0] === 'importers' ? (path[1] === (at || '.') ? path.slice(2) : []) : at ? [] : path;
    if (!/^(dependencies|devDependencies|optionalDependencies)$/.test(rest[0]) || rest[1] !== name) continue;
    const v = rest.length === 2 || rest[2] === 'version' ? version(value) : null; if (v) return v;
  }
  const listed = entries.filter((e) => e.path[0] === 'packages' && e.path.length === 2).map((e) => e.path[1].replace(/^\//, ''))
    .filter((k) => k.startsWith(`${name}@`) || k.startsWith(`${name}/`)).map((k) => version(k.slice(name.length + 1))).filter(Boolean);
  return one(listed);
}

const LOCKS = [['package-lock.json', npm], ['yarn.lock', yarn], ['pnpm-lock.yaml', pnpm]];
const isWorkspaceRoot = (d) => { if (existsSync(join(d, 'pnpm-workspace.yaml'))) return true; try { return Boolean(JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).workspaces); } catch { return false; } };

/** { file, version } from the project's own lockfile, else the lockfile of the workspace it belongs to; null when neither names one version. */
export function lockedVersion(dir, name, range) {
  for (let d = dir; ; d = dirname(d)) {
    if (d === dir || isWorkspaceRoot(d)) {
      for (const [file, read] of LOCKS) {
        const f = join(d, file); if (!existsSync(f)) continue;
        const version = read(readFileSync(f, 'utf8').replace(/\r/g, ''), name, relative(d, dir).split(sep).join('/'), range);
        if (version) return { version, file: d === dir ? file : `${file} at the workspace root` };
      }
    }
    if (d === dirname(d) || existsSync(join(d, '.git'))) return null;
  }
}
