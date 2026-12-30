// Version helpers. A library key is "<name>@<version>"; the name may itself contain "@" (a scope), so split at the last one.
export const nameOf = (key        ) => (key.lastIndexOf('@') > 0 ? key.slice(0, key.lastIndexOf('@')) : key);
export const verOf = (key        ) => (key.lastIndexOf('@') > 0 ? key.slice(key.lastIndexOf('@') + 1) : '');
export const keyOf = (name        , ver        ) => `${name}@${ver}`;
const parts = (v        ) => v.replace(/^[v=]/, '').split(/[-+]/)[0].split('.').map((x) => (/^\d+$/.test(x) ? Number(x) : 0));
/** Numeric dotted compare (26.1.2 < 27.1.2; 1.3 = 1.3.0). */
export function cmpVer(a        , b        )         {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); if (d) return d; }
  return a.localeCompare(b);
}
export const cmpKey = (a        , b        ) => nameOf(a).localeCompare(nameOf(b)) || cmpVer(verOf(a), verOf(b));
/** Does a version satisfy an npm range: exact, ^, ~, >=, >, <=, <, x-ranges, partial versions, "a - b", several comparators and "a || b". */
export function satisfies(ver        , specIn        )          {
  return specIn.split('||').some((alt) => {
    const range = alt.trim().replace(/^(\S+)\s+-\s+(\S+)$/, '>=$1 <=$2').replace(/(\^|~|>=|<=|>|<|=)\s+/g, '$1');
    return range.split(/\s+/).every((c) => meets(ver, c));
  });
}
function meets(ver, comparator) {
  if (/^v?[x*]?$/.test(comparator)) return true;
  const m = /^(\^|~|>=|<=|>|<|=)?v?(\d+(?:\.(?:\d+|[x*]))*(?:[-+][\w.+-]*)?)$/.exec(comparator); if (!m) return false;
  const op = m[1] ?? ''; const places = m[2].split(/[-+]/)[0].split('.'); const wild = places.findIndex((p) => /[x*]/.test(p));
  const b = (wild < 0 ? places : places.slice(0, wild)).map(Number); const v = parts(ver);
  // compare only as many places as the range names: "1.9" stands for every 1.9.x
  const same = (n) => b.slice(0, n).every((x, i) => x === (v[i] ?? 0));
  const i = b.findIndex((x, k) => x !== (v[k] ?? 0)); const d = i < 0 ? 0 : (v[i] ?? 0) - b[i];
  if (op === '' || op === '=') return b.length >= 3 ? cmpVer(ver, m[2]) === 0 : d === 0;
  if (op === '>=') return d >= 0; if (op === '>') return d > 0; if (op === '<=') return d <= 0; if (op === '<') return d < 0;
  if (op === '~') return d >= 0 && same(2);
  const first = b.findIndex((x) => x > 0); // ^ keeps everything up to the first place that is not zero
  return d >= 0 && same(first < 0 ? b.length : first + 1);
}
