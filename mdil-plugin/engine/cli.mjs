// mdil CLI: map a folder into the shared MDIL folder, refresh it, and read it.
//   map <folder> [--kind library|project|theme] [--product id] [--client id|none] [--library key] [--name text] [--id id] [--version x.y.z]
//   pin project|client|product <id> <library>@<version> · pin core <library>@<version>   (which library version a layer uses)
//   unmap project|theme <id>   (take it out of the registry; its code folder is not touched)
//   refresh [--check] [--force] · status · index · entry <name> [--full] · links <name> · find <words>   each read takes [--client client] [--project id]
//   entry gives a component's short summary unless --full is given; entry --<token> gives that one token in every mode
//   exit codes: 0 done · 1 error · 2 unknown command · 3 map asks questions · 4 map refused (the reason is printed: code of another layer, or nothing found)
// The shared folder is --home <dir>, else MDIL_HOME, else the path in ~/.config/mdil/home, else ~/MDIL-knowledge.
import { fileURLToPath } from 'node:url';
import { homeDir, mapFolder, openHome, refresh, setPin, tokens, unmap } from './home.mjs';
import { Reader } from './read.mjs';
import { readFileSync } from 'node:fs';
import { movedNote } from './freshness.mjs';
import { approvalsNote } from './approvals.mjs';
import { join } from 'node:path';

const argv = process.argv.slice(2);
const flags                         = {}; const pos           = [];
// in the name slot of `entry`, a `--x` that is not one of its flags is a CSS token name
const ENTRY_FLAGS = new Set(['home', 'client', 'project', 'full']);
for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--') && (pos[0] !== 'entry' || pos.length > 1 || ENTRY_FLAGS.has(a.slice(2)))) { const k = a.slice(2); const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true'; flags[k] = v; } else pos.push(a); }
const [cmd, ...rest] = pos;
const home = homeDir(flags.home);
const out = (s        ) => process.stdout.write(s.endsWith('\n') ? s : `${s}\n`);

async function main() {
  if (cmd === 'map') {
    if (!rest[0]) throw new Error('usage: map <folder> [--kind --product --client --library --name --id]');
    const h = openHome(home); const t = performance.now();
    const r = await mapFolder(h, rest[0], { ...(flags.kind ? { kind: flags.kind          } : {}), ...(flags.product ? { product: flags.product } : {}), ...(flags.client ? { client: flags.client } : {}), ...(flags.library ? { library: flags.library } : {}), ...(flags.name ? { name: flags.name } : {}), ...(flags.id ? { id: flags.id } : {}), ...(flags.version ? { version: flags.version } : {}) });
    const d = r.detection;
    out(`What MDIL found in ${rest[0]}:\n${d.reasons.map((x) => `- ${x}`).join('\n')}`);
    if (d.refused) { out(`\nNOT MAPPED. ${d.refused}`); process.exitCode = 4; return; }
    if (!r.recorded) {
      out(`\nQUESTIONS (answer them, then run map again with the flags):\n${JSON.stringify(d.questions.map((q) => ({ flag: `--${q.key}`, ask: q.ask, ...(q.options ? { options: q.options } : {}) })), null, 2)}`);
      process.exitCode = 3; return;
    }
    out(`\nRecorded in ${h.regFile}: ${r.recorded}`);
    for (const w of r.refresh.warnings ?? []) out(w);
    out(`Built: ${r.refresh .rebuilt.map((x) => `${x.part} ${x.ms} ms`).join(', ') || 'nothing changed'} (total ${Math.round(performance.now() - t)} ms)`);
    out(`Top map: ${tokens(readFileSync(join(h.dir, 'overview', 'index.md'), 'utf8'))} tokens (chars/4) · ${home}/overview/index.md`);
    return;
  }
  if (cmd === 'refresh') {
    const h = openHome(home); const t = performance.now();
    const r = await refresh(h, { rebuild: !flags.check, force: Boolean(flags.force) });
    out(r.stale.length ? `${flags.check ? 'Out of date' : 'Refreshed'}: ${flags.check ? r.stale.join(', ') : r.rebuilt.map((x) => `${x.part} ${x.ms} ms`).join(', ')} (check ${r.checkMs} ms, total ${Math.round(performance.now() - t)} ms)` : `Up to date (check ${r.checkMs} ms).`);
    if (r.absent.length) out(`Not on this machine (kept as last built): ${r.absent.join(', ')}.`);
    for (const m of r.moved) out(movedNote(m));
    for (const w of r.warnings ?? []) out(w);
    const note = approvalsNote(h); if (note) out(note);
    if (flags.check && r.stale.length) process.exitCode = 1;
    return;
  }
  if (cmd === 'unmap') {
    if (!['project', 'theme'].includes(rest[0]) || !rest[1]) throw new Error('usage: unmap project|theme <id>');
    const r = await unmap(openHome(home), rest[0]                       , rest[1]);
    out(`${r.recorded}\nBuilt: ${r.refresh.rebuilt.map((x) => `${x.part} ${x.ms} ms`).join(', ') || 'nothing changed'}`);
    return;
  }
  if (cmd === 'pin') {
    const layer = rest[0]                                           ; const core = layer === 'core';
    if (!['project', 'client', 'product', 'core'].includes(layer) || (core ? !rest[1] : !rest[2])) throw new Error('usage: pin project|client|product <id> <library>@<version>   or   pin core <library>@<version>');
    const r = await setPin(openHome(home), layer, core ? '' : rest[1], core ? rest[1] : rest[2]);
    out(`Pinned. ${r.recorded}\nBuilt: ${r.refresh.rebuilt.map((x) => `${x.part} ${x.ms} ms`).join(', ') || 'nothing changed'}`);
    return;
  }
  const rd = new Reader(home); const p = { project: flags.project, client: flags.client };
  if (cmd === 'status') return out(await rd.status(fileURLToPath(import.meta.url)));
  if (cmd === 'index') return out(await rd.map(p));
  if (cmd === 'entry') return out(await rd.entry(rest.join(' '), p, { summary: !flags.full }));
  if (cmd === 'links') return out(await rd.links(rest.join(' '), p));
  if (cmd === 'export') return out(JSON.stringify(await rd.exportFacts(p)));
  if (cmd === 'lookup' || cmd === 'find') return out(await rd.find(rest.join(' '), p));
  out('usage: mdil map <folder> | unmap project|theme <id> | pin <layer> <id> <library>@<version> | refresh [--check] [--force] | status | index | entry <name> [--full] | links <name> | lookup <words> | find <words> | export   [--client client] [--project id] [--home dir]');
  process.exitCode = cmd ? 2 : 0;
}
main().catch((e) => { process.stderr.write(`mdil: ${e instanceof Error ? e.message : e}\n`); process.exitCode = 1; });
