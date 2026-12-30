import { posix } from 'node:path';
import { extractBalanced, isRegexStart, skipQuoted, skipRegexLiteral, stripJsComments } from './js-scan.mjs';

export { blankJsComments, extractBalanced, isRegexStart, skipQuoted, skipRegexLiteral } from './js-scan.mjs';

export function inferTargetIdFromSpecifier(specifier        , currentDirPosix        )                                             {
  const resolved = posix.normalize(posix.join(currentDirPosix, specifier));
  const parts = resolved.split('/').filter(Boolean);
  const file = parts[parts.length - 1] || '';
  const baseName = file.replace(/\.(js|ts|mjs|jsx|tsx|css|html)$/i, '');
  if (parts.length >= 2) {
    const parent = parts[parts.length - 2];
    if (parent && parent !== '.' && parent !== '..' && parent !== 'components' && parent !== 'recipes' && parent !== 'ingredients' && parent !== 'base') {
      return { targetId: parent, resolvedPath: resolved };
    }
  }
  return { targetId: baseName, resolvedPath: resolved };
}

export function parseImports(code        , currentDirPosix        )                   {
  const symbols                   = [];
  const importRe = /import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/g;
  for (const m of code.matchAll(importRe)) {
    const clause = m[1].trim();
    const specifier = m[2].trim();
    if (!specifier.startsWith('.')) continue;
    const { targetId, resolvedPath } = inferTargetIdFromSpecifier(specifier, currentDirPosix);

    const namedMatch = clause.match(/\{([\s\S]*?)\}/);
    if (namedMatch) {
      for (const part of namedMatch[1].split(',')) {
        const cleaned = part.trim();
        if (!cleaned) continue;
        const asMatch = cleaned.match(/^([a-zA-Z_$][\w$]*)\s+as\s+([a-zA-Z_$][\w$]*)$/);
        if (asMatch) {
          symbols.push({ importedName: asMatch[1], localName: asMatch[2], specifier, targetId, resolvedPath });
        } else {
          symbols.push({ importedName: cleaned, localName: cleaned, specifier, targetId, resolvedPath });
        }
      }
    }
    const defaultPart = clause.replace(/\{[\s\S]*?\}/, '').replace(/,/g, '').trim();
    if (defaultPart && /^[a-zA-Z_$][\w$]*$/.test(defaultPart)) {
      symbols.push({ importedName: 'default', localName: defaultPart, specifier, targetId, resolvedPath });
    }
  }
  return symbols;
}

function parseStaticPresets(argText        )                                     {
  const trimmed = argText.trim();
  if (!trimmed.startsWith('{')) return undefined;
  const presets                         = {};
  for (const m of trimmed.matchAll(/([a-zA-Z_$][\w$]*)\s*:\s*('([^']*)'|"([^"]*)"|\b(true|false|\d+)\b)/g)) {
    const key = m[1];
    const val = m[3] ?? m[4] ?? m[5];
    if (val !== undefined) presets[key] = val;
  }
  return Object.keys(presets).length > 0 ? presets : undefined;
}

function cleanClassList(rawClassAttr        )           {
  const stripped = rawClassAttr.replace(/\$\{[^}]*\}/g, ' ');
  return stripped
    .split(/\s+/)
    .map((c) => c.trim())
    .filter((c) => Boolean(c) && !/(--|__)$/.test(c) && /^[a-z][a-z0-9_-]*$/i.test(c));
}

function extractHtmlAttributesAndAlpine(text        , fileLabel        , prefixHint               )

  {
  const attrMap = new Map                     ();
  const alpineState                    = [];
  const extraBem = new Set        ();

  const recordAttr = (name        , value         ) => {
    if (!attrMap.has(name)) attrMap.set(name, new Set());
    if (value !== undefined && value !== '' && !value.includes('${')) {
      attrMap.get(name) .add(value);
    }
  };

  // Strip `${...}` inside template strings before matching HTML tags so inner JS expressions don't distort quotes
  const sanitized = text.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, ' ');

  for (const tagMatch of sanitized.matchAll(/<([a-z][a-z0-9-]*)(\s+[^>]*?)?>/gi)) {
    const attrsStr = tagMatch[2] || '';
    if (!attrsStr) continue;

    for (const cm of attrsStr.matchAll(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      const val = cm[1] ?? cm[2] ?? '';
      for (const cleanCls of cleanClassList(val)) {
        if (prefixHint && cleanCls.startsWith(`${prefixHint}-`)) {
          extraBem.add(cleanCls);
        } else if (cleanCls.startsWith('is-') || cleanCls.startsWith('has-')) {
          extraBem.add(cleanCls);
        }
      }
    }

    for (const am of attrsStr.matchAll(/\s(x-[a-z0-9:._-]+|@[a-z0-9:._-]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'))?/gi)) {
      const directive = am[1];
      const expr = (am[2] ?? am[3] ?? '').trim();
      alpineState.push({ directive, expression: expr, file: fileLabel });
      recordAttr(directive, expr || 'true');
    }

    for (const am of attrsStr.matchAll(/\s(aria-[a-z0-9-]+|data-[a-z0-9-]+|role|type|disabled|checked|readonly|required|tabindex|for)\b(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/gi)) {
      const attr = am[1];
      const val = am[2] ?? am[3];
      recordAttr(attr, val);
    }
  }

  const attributes                   = [...attrMap.entries()]
    .map(([name, vals]) => ({
      name,
      values: [...vals].sort(),
      source: (fileLabel.endsWith('.html') ? 'html' : 'js')                 ,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    attributes,
    alpineState,
    extraBemClasses: [...extraBem].sort(),
  };
}

function readStatementUntilEnd(code        , startIdx        , stopOnComma = false)                                   {
  let i = startIdx;
  let pDepth = 0;
  let bDepth = 0;
  let kDepth = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipQuoted(code, i);
      continue;
    }
    if (ch === '/' && isRegexStart(code, i)) {
      i = skipRegexLiteral(code, i);
      continue;
    }
    if (ch === '(') pDepth++;
    else if (ch === ')') pDepth--;
    else if (ch === '{') bDepth++;
    else if (ch === '}') bDepth--;
    else if (ch === '[') kDepth++;
    else if (ch === ']') kDepth--;
    else if (pDepth <= 0 && bDepth <= 0 && kDepth <= 0) {
      if (ch === ';' || (stopOnComma && ch === ',')) break;
    }
    i++;
  }
  return { expr: code.slice(startIdx, i).trim(), endIdx: i };
}

function parseOpenTagEnd(chunk        , startIdx        )                                                                                  {
  const m = chunk.slice(startIdx).match(/^<([a-z][a-z0-9-]*)(?=[\s/>])/i);
  if (!m) return null;
  const tagName = m[1].toLowerCase();
  let i = startIdx + m[0].length;
  let quote                = null;
  while (i < chunk.length) {
    const ch = chunk[i];
    if (quote) {
      if (ch === '\\') { i += 2; continue; }
      if (quote === '`' || quote === '"' || quote === "'") {
        if (ch === '$' && chunk[i + 1] === '{') {
          const { endIdx } = extractBalanced(chunk, i + 1, '{', '}');
          i = endIdx + 1;
          continue;
        }
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      i++;
      continue;
    }
    if (ch === '$' && chunk[i + 1] === '{') {
      const { endIdx } = extractBalanced(chunk, i + 1, '{', '}');
      i = endIdx + 1;
      continue;
    }
    if (ch === '>') {
      const selfClosing = chunk[i - 1] === '/' || ['input', 'img', 'br', 'hr', 'use'].includes(tagName);
      const attrs = chunk.slice(startIdx + m[0].length, chunk[i - 1] === '/' ? i - 1 : i);
      return { tagName, attrs, selfClosing, endIdx: i + 1 };
    }
    i++;
  }
  return null;
}

function scanCallsInCode(
  code        ,
  symbolToTarget                             ,
  rootClassHint               ,
)                   {
  const helperBodies = new Map                ();
  for (const m of code.matchAll(/(?:const|let)\s+([a-zA-Z_$][\w$]*)\s*=\s*\([^)]*\)\s*=>\s*/g)) {
    const name = m[1];
    const start = m.index  + m[0].length;
    if (code[start] === '{') {
      helperBodies.set(name, extractBalanced(code, start, '{', '}').text);
    } else {
      helperBodies.set(name, readStatementUntilEnd(code, start).expr);
    }
  }
  for (const m of code.matchAll(/function\s+([a-zA-Z_$][\w$]*)\s*\([^)]*\)\s*\{/g)) {
    const name = m[1];
    if (name === 'render') continue;
    const braceIdx = m.index  + m[0].length - 1;
    helperBodies.set(name, extractBalanced(code, braceIdx, '{', '}').text);
  }

  let renderBody = code;
  const renderMatch = code.match(/export\s+function\s+render\s*\([^)]*\)\s*\{/);
  if (renderMatch) {
    const braceIdx = renderMatch.index  + renderMatch[0].length - 1;
    renderBody = extractBalanced(code, braceIdx, '{', '}').text;
  }

  const varExprs = new Map                ();
  const stmtRe = /\b(?:const|let|var)\s+([a-zA-Z_$][\w$]*)\s*=\s*/g;
  for (const m of renderBody.matchAll(stmtRe)) {
    const vName = m[1];
    if (vName === 'p' || vName === 'cls' || vName === 'id') continue;
    const { expr } = readStatementUntilEnd(renderBody, m.index  + m[0].length, true);
    if (expr) varExprs.set(vName, expr);
  }

  // Capture `if (cond) x = ...; else if (cond2) x = ...; else x = ...;` assignments
  for (const m of renderBody.matchAll(/(?:\belse\s+)?\bif\s*\(([^)]+)\)\s*([a-zA-Z_$][\w$]*)\s*=\s*/g)) {
    const cond = m[1].trim();
    const vName = m[2];
    const { expr: rhs } = readStatementUntilEnd(renderBody, m.index  + m[0].length);
    const prev = varExprs.get(vName);
    const tagged = `${cond} ? (${rhs}) : ''`;
    varExprs.set(vName, prev && prev !== "''" && prev !== '""' ? `${prev} + (${tagged})` : tagged);
  }
  for (const m of renderBody.matchAll(/\belse\s+([a-zA-Z_$][\w$]*)\s*=\s*/g)) {
    const vName = m[1];
    const { expr: rhs } = readStatementUntilEnd(renderBody, m.index  + m[0].length);
    const prev = varExprs.get(vName);
    const tagged = `else ? (${rhs}) : ''`;
    varExprs.set(vName, prev && prev !== "''" && prev !== '""' ? `${prev} + (${tagged})` : tagged);
  }

  const returnExprs                                              = [];
  const returnRe = /\breturn\s+/g;
  for (const m of renderBody.matchAll(returnRe)) {
    const { expr } = readStatementUntilEnd(renderBody, m.index  + m[0].length);
    const before = renderBody.slice(Math.max(0, m.index  - 160), m.index );
    const ifMatch = before.match(/if\s*\(([^)]+)\)\s*\{?\s*$/);
    returnExprs.push({
      expr,
      condition: ifMatch ? ifMatch[1].trim() : undefined,
    });
  }

  const results                   = [];

  function walkChunk(
    chunk        ,
    tagStack                                           ,
    conditional         ,
    condition                    ,
    multiplier        ,
    depth        ,
    visitedVars             ,
  ) {
    if (depth > 6) return;
    let i = 0;
    while (i < chunk.length) {
      if (chunk[i] === '<') {
        const closeTag = chunk.slice(i).match(/^<\/([a-z][a-z0-9-]*)\s*>/i);
        if (closeTag) {
          const tName = closeTag[1].toLowerCase();
          for (let k = tagStack.length - 1; k >= 0; k--) {
            if (tagStack[k].tag === tName) {
              tagStack.splice(k);
              break;
            }
          }
          i += closeTag[0].length;
          continue;
        }
        const openTag = parseOpenTagEnd(chunk, i);
        if (openTag) {
          let classes           = [];
          const clsM = openTag.attrs.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
          if (clsM) {
            const rawAttr = clsM[1] ?? clsM[2] ?? '';
            classes = cleanClassList(rawAttr);
            if (classes.length === 0 && rawAttr.includes('${cls') && rootClassHint) {
              classes = [rootClassHint];
            }
          }
          if (!openTag.selfClosing) {
            tagStack.push({ tag: openTag.tagName, classes });
          }
          i = openTag.endIdx;
          continue;
        }
      }

      if (chunk[i] === '$' && chunk[i + 1] === '{') {
        const { text: inner, endIdx } = extractBalanced(chunk, i + 1, '{', '}');
        walkExpression(inner, tagStack, conditional, condition, multiplier, depth + 1, new Set(visitedVars));
        i = endIdx + 1;
        continue;
      }

      if (chunk[i] === '/' && isRegexStart(chunk, i)) {
        i = skipRegexLiteral(chunk, i);
        continue;
      }

      if (/[a-zA-Z_$]/.test(chunk[i])) {
        const prevChar = i > 0 ? chunk[i - 1] : '';
        const idMatch = chunk.slice(i).match(/^[a-zA-Z_$][\w$]*/);
        if (idMatch && prevChar !== '.' && prevChar !== '-') {
          const ident = idMatch[0];
          const afterIdx = i + ident.length;
          const restTrim = chunk.slice(afterIdx).trimStart();
          if (restTrim.startsWith(':') && !chunk.slice(0, i).trimEnd().endsWith('?')) {
            i = afterIdx;
            continue;
          }

          if (ident === 'Array' && chunk.slice(afterIdx).startsWith('.from(')) {
            const { text: args, endIdx } = extractBalanced(chunk, afterIdx + 5, '(', ')');
            walkExpression(args, tagStack, conditional, condition, '1..n', depth + 1, new Set(visitedVars));
            i = endIdx + 1;
            continue;
          }

          if (chunk[afterIdx] === '(') {
            const { text: argText, endIdx } = extractBalanced(chunk, afterIdx, '(', ')');
            const sym = symbolToTarget.get(ident);
            if (sym) {
              const nestingPath = tagStack.flatMap((t) => (t.classes.length ? [t.classes[0]] : [t.tag]));
              results.push({
                targetId: sym.targetId,
                symbolName: ident,
                nestingPath,
                conditional,
                condition,
                count: multiplier,
                presets: parseStaticPresets(argText),
              });
              walkExpression(argText, [...tagStack, { tag: sym.targetId, classes: [sym.targetId] }], conditional, condition, multiplier, depth + 1, new Set(visitedVars));
              i = endIdx + 1;
              continue;
            }
            if (helperBodies.has(ident) && !visitedVars.has(`fn:${ident}`)) {
              const nextVisited = new Set(visitedVars);
              nextVisited.add(`fn:${ident}`);
              walkChunk(helperBodies.get(ident) , [...tagStack], conditional, condition, multiplier, depth + 1, nextVisited);
              i = endIdx + 1;
              continue;
            }
            i = afterIdx + 1;
            continue;
          }

          if (varExprs.has(ident) && !visitedVars.has(ident)) {
            const nextVisited = new Set(visitedVars);
            nextVisited.add(ident);
            walkExpression(varExprs.get(ident) , [...tagStack], conditional, condition, multiplier, depth + 1, nextVisited);
            i = afterIdx;
            continue;
          }
        }
      }

      i++;
    }
  }

  function walkExpression(
    expr        ,
    tagStack                                           ,
    conditional         ,
    condition                    ,
    multiplier        ,
    depth        ,
    visitedVars             ,
  ) {
    if (depth > 6) return;
    let pDepth = 0;
    let bDepth = 0;
    let qIdx = -1;
    let colonIdx = -1;
    for (let i = 0; i < expr.length; i++) {
      const ch = expr[i];
      if (ch === '"' || ch === "'" || ch === '`') {
        i = skipQuoted(expr, i) - 1;
        continue;
      }
      if (ch === '/' && isRegexStart(expr, i)) {
        i = skipRegexLiteral(expr, i) - 1;
        continue;
      }
      if (ch === '(') pDepth++;
      else if (ch === ')') pDepth--;
      else if (ch === '{') bDepth++;
      else if (ch === '}') bDepth--;
      else if (pDepth === 0 && bDepth === 0) {
        if (ch === '?' && qIdx === -1) qIdx = i;
        else if (ch === ':' && qIdx !== -1 && colonIdx === -1) { colonIdx = i; break; }
      }
    }

    if (qIdx !== -1 && colonIdx !== -1) {
      const condPart = expr.slice(0, qIdx).trim();
      const truePart = expr.slice(qIdx + 1, colonIdx).trim();
      const falsePart = expr.slice(colonIdx + 1).trim();
      walkExpression(truePart, [...tagStack], true, condPart === 'else' ? 'else branch' : condPart, multiplier, depth + 1, new Set(visitedVars));
      if (falsePart && falsePart !== "''" && falsePart !== '""') {
        walkExpression(falsePart, [...tagStack], true, `!(${condPart})`, multiplier, depth + 1, new Set(visitedVars));
      }
      return;
    }

    const mapIdx = expr.indexOf('.map(');
    if (mapIdx !== -1 && expr.slice(0, mapIdx).indexOf('(') === -1) {
      const { text: mapBody } = extractBalanced(expr, mapIdx + 4, '(', ')');
      walkChunk(mapBody, [...tagStack], conditional, condition, '1..n', depth + 1, new Set(visitedVars));
      return;
    }

    walkChunk(expr, tagStack, conditional, condition, multiplier, depth, visitedVars);
  }

  if (returnExprs.length > 0) {
    for (const ret of returnExprs) {
      walkExpression(ret.expr, [], Boolean(ret.condition), ret.condition, '1', 0, new Set());
    }
  } else {
    walkChunk(renderBody, [], false, undefined, '1', 0, new Set());
  }

  const seenTargets = new Set(results.map((r) => r.targetId));
  for (const sym of symbolToTarget.values()) {
    if (!seenTargets.has(sym.targetId)) {
      const callRe = new RegExp(`\\b${sym.localName}\\s*\\(`);
      if (callRe.test(code)) {
        results.push({
          targetId: sym.targetId,
          symbolName: sym.localName,
          nestingPath: [],
          conditional: true,
          condition: callRe.test(renderBody) ? 'dynamic branch' : 'helper outside render()',
          count: '0..n',
        });
      }
    }
  }

  return results;
}

export function parseJsFile(
  rawJs        ,
  fileRelPosix        ,
  prefixHint               ,
  rootClassHint                = null,
)                 {
  const clean = stripJsComments(rawJs);
  const currentDir = posix.dirname(fileRelPosix);
  const importedSymbols = parseImports(clean, currentDir);

  const importGroups = new Map                                                                                             ();
  const symbolToTarget = new Map                        ();
  for (const sym of importedSymbols) {
    symbolToTarget.set(sym.localName, sym);
    if (!importGroups.has(sym.resolvedPath)) {
      importGroups.set(sym.resolvedPath, {
        specifier: sym.specifier,
        targetId: sym.targetId,
        resolvedPath: sym.resolvedPath,
        localNames: [],
      });
    }
    importGroups.get(sym.resolvedPath) .localNames.push(sym.localName);
  }

  const rawCalls = scanCallsInCode(clean, symbolToTarget, rootClassHint);
  const madeOf                = rawCalls.map((c, idx) => ({
    targetId: c.targetId,
    resolvedKind: 'unresolved',
    order: idx + 1,
    count: c.count,
    nestingPath: c.nestingPath,
    conditional: c.conditional,
    ...(c.condition ? { condition: c.condition } : {}),
    source: 'render-call',
    ...(c.presets ? { presets: c.presets } : {}),
  }));

  const { attributes, alpineState, extraBemClasses } = extractHtmlAttributesAndAlpine(clean, fileRelPosix, prefixHint);

  return {
    imports: [...importGroups.values()],
    madeOf,
    attributes,
    alpineState,
    extraBemClasses,
  };
}

export function parseHtmlFile(
  rawHtml        ,
  fileRelPosix        ,
  prefixHint               ,
)                                                                                              {
  return extractHtmlAttributesAndAlpine(rawHtml, fileRelPosix, prefixHint);
}
