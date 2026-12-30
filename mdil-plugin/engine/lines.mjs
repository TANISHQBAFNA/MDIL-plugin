// Linear line lookup: build a newline index once per file, then binary-search.
export function newlineIndex(code) {
  const nl = [];
  for (let i = 0; i < code.length; i++) if (code[i] === '\n') nl.push(i);
  return nl;
}
export function lineAt(nl, i) {
  let lo = 0, hi = nl.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (nl[m] < i) lo = m + 1; else hi = m; }
  return lo + 1;
}
