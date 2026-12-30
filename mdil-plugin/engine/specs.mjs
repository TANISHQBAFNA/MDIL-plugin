// The component specs of a core-ds library: playground/specs.json (older layout) or the specs array in playground/playground-data.js (generated, newer layout).
import { readFileSync } from 'node:fs';
export function readSpecs(file        )                {
  const text = readFileSync(file, 'utf8');
  if (!file.endsWith('.js')) return JSON.parse(text);
  const m = /=\s*(\{[\s\S]*\})\s*;?\s*$/.exec(text); if (!m) throw new Error(`${file}: no data object found`);
  return JSON.parse(m[1]).specs;
}
