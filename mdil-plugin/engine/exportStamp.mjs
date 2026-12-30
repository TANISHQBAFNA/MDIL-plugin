import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { homeDir, openHome } from './home.mjs';
import { sha, sourceStamp } from './freshness.mjs';

// Local consumers need to know whether a previous read is reusable, never the
// names or locations of other clients' inputs. Keep source discovery in MDIL.
export function exportStamp(home) {
  const h = openHome(homeDir(home));
  const parts = join(h.graph, 'parts');
  const inputs = [
    h.regFile, join(h.dir, 'system', 'approvals.json'), join(h.dir, 'system', 'intent.json'),
    ...readdirSync(parts).filter(name => name.endsWith('.jsonl') || name.endsWith('.sources.json')).sort().map(name => join(parts, name)),
  ];
  const stamps = inputs.map(file => {
    const stat = statSync(file, { bigint: true, throwIfNoEntry: false });
    return stat ? `${file}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}` : null;
  });
  return sha(JSON.stringify([h.dir, stamps, sourceStamp(h)]));
}
