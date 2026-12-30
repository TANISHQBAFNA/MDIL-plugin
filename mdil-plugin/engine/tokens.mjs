import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

function stripCssComments(css        )         {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

export function findTokenFiles(rootDir        )           {
  const candidates           = [];
  const subdirs = ['tokens', 'design-tokens', 'styles', 'css'];
  for (const sub of subdirs) {
    const dir = join(rootDir, sub);
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.css')) {
        if (sub === 'tokens' || sub === 'design-tokens' || /token/i.test(entry.name)) {
          candidates.push(join(dir, entry.name));
        }
      }
    }
  }
  if (candidates.length === 0) {
    for (const entry of readdirSync(rootDir, { withFileTypes: true })) {
      if (entry.isFile() && /token.*\.css$/i.test(entry.name)) {
        candidates.push(join(rootDir, entry.name));
      }
    }
  }
  return candidates.sort();
}

function inferPrefix(names          )                {
  const counts = new Map                ();
  for (const name of names) {
    const m = name.match(/^--([a-z0-9]+)-/i);
    if (m) {
      counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
    }
  }
  let best                = null;
  let bestCount = 0;
  for (const [prefix, count] of counts.entries()) {
    if (count > bestCount) {
      best = prefix;
      bestCount = count;
    }
  }
  return best;
}

function parseModeSelector(selector        )                                         {
  const results                                         = [];
  for (const m of selector.matchAll(/\[(data-[a-z0-9-]+)\s*=\s*["']?([^"'\]]+)["']?\]/gi)) {
    results.push({ axis: m[1], value: m[2] });
  }
  if (results.length === 0) {
    const trimmed = selector.trim();
    if (trimmed && trimmed !== ':root' && !trimmed.includes(':root')) {
      results.push({ axis: 'selector', value: trimmed });
    }
  }
  return results;
}

function extractBlocks(css        )                                            {
  const blocks                                            = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open === -1) break;
    const selector = css.slice(i, open).trim();
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}') depth--;
      j++;
    }
    const body = css.slice(open + 1, j - 1);
    if (selector.startsWith('@media') || selector.startsWith('@supports') || selector.startsWith('@layer')) {
      blocks.push(...extractBlocks(body));
    } else {
      blocks.push({ selector, body });
    }
    i = j;
  }
  return blocks;
}

export function parseTokenLibrary(rootDir        , explicitFiles           )               {
  const files = (explicitFiles && explicitFiles.length > 0 ? explicitFiles : findTokenFiles(rootDir));
  const tokens                                  = {};
  const modeAxesSet = new Map                     ();
  const rootSet = new Set        ();

  for (const file of files) {
    const raw = readFileSync(file, 'utf8');
    const clean = stripCssComments(raw);
    for (const block of extractBlocks(clean)) {
      const isRoot = /(?:^|,)\s*:root\s*(?:,|$)/.test(block.selector);
      const modes = isRoot ? [] : parseModeSelector(block.selector);
      for (const decl of block.body.matchAll(/(--[a-z0-9_-]+)\s*:\s*([^;]+);/gi)) {
        const name = decl[1].trim();
        const value = decl[2].trim().replace(/\s+/g, ' ');
        if (!tokens[name]) {
          tokens[name] = {
            name,
            defaultValue: isRoot ? value : '',
            tier: 'other',
            category: 'other',
            modes: {},
          };
        }
        if (isRoot) {
          rootSet.add(name);
          if (!tokens[name].defaultValue) tokens[name].defaultValue = value;
        } else {
          for (const mode of modes) {
            if (!modeAxesSet.has(mode.axis)) modeAxesSet.set(mode.axis, new Set());
            modeAxesSet.get(mode.axis) .add(mode.value);
            if (!tokens[name].modes[mode.axis]) tokens[name].modes[mode.axis] = {};
            tokens[name].modes[mode.axis][mode.value] = value;
          }
          if (!tokens[name].defaultValue) tokens[name].defaultValue = value;
        }
      }
    }
  }

  const allNames = Object.keys(tokens).sort();
  const prefix = inferPrefix(allNames);
  let coreCount = 0;
  let semanticCount = 0;
  const catCounts = new Map                ();

  for (const name of allNames) {
    const tok = tokens[name];
    const withoutPrefix = prefix && name.startsWith(`--${prefix}-`)
      ? name.slice(prefix.length + 3)
      : name.replace(/^--/, '');
    const parts = withoutPrefix.split('-');
    if (parts[0] === 'core') {
      tok.tier = 'core';
      tok.category = parts[1] ? `core/${parts[1]}` : 'core';
      coreCount++;
    } else if (prefix && name.startsWith(`--${prefix}-`)) {
      tok.tier = 'semantic';
      tok.category = parts[0] || 'other';
      semanticCount++;
    } else {
      tok.tier = 'other';
      tok.category = parts[0] || 'other';
    }
    catCounts.set(tok.category, (catCounts.get(tok.category) ?? 0) + 1);
  }

  const categories                         = [...catCounts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));

  const modeAxes                           = {};
  for (const [axis, vals] of [...modeAxesSet.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    modeAxes[axis] = [...vals].sort();
  }

  const orderedTokens                                  = {};
  for (const name of allNames) {
    orderedTokens[name] = tokens[name];
  }

  return {
    files: files.map((f) => relative(rootDir, f)),
    prefix,
    totalCount: allNames.length,
    rootCount: rootSet.size,
    coreCount,
    semanticCount,
    modeAxes,
    categories,
    tokens: orderedTokens,
  };
}
