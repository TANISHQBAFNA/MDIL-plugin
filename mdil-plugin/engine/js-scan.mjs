// JS scan helpers: skip strings, regexes and comments; extract balanced brackets.
export function isRegexStart(code        , slashIdx        )          {
  let j = slashIdx - 1;
  while (j >= 0 && /\s/.test(code[j])) j--;
  if (j < 0) return true;
  const ch = code[j];
  if ('(=:,[!&|?{};+-*%^~<>'.includes(ch)) return true;
  // Check keywords like `return /.../`
  const slice = code.slice(Math.max(0, j - 7), j + 1);
  if (/\b(?:return|typeof|void|delete|throw|in|of|case|else)$/.test(slice)) return true;
  return false;
}

export function skipRegexLiteral(code        , startIdx        )         {
  let i = startIdx + 1;
  let inClass = false;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '[') {
      inClass = true;
    } else if (ch === ']') {
      inClass = false;
    } else if (ch === '/' && !inClass) {
      i++;
      while (i < code.length && /[gimsuvy]/.test(code[i])) i++;
      return i;
    } else if (ch === '\n' && !inClass) {
      return startIdx + 1;
    }
    i++;
  }
  return code.length;
}

export function skipQuoted(code        , startIdx        )         {
  const quote = code[startIdx];
  let i = startIdx + 1;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (quote === '`' && ch === '$' && code[i + 1] === '{') {
      const { endIdx } = extractBalanced(code, i + 1, '{', '}');
      i = endIdx + 1;
      continue;
    }
    if (ch === quote) return i + 1;
    i++;
  }
  return code.length;
}

export function stripJsComments(code        )         {
  let out = '';
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      const end = skipQuoted(code, i);
      out += code.slice(i, end);
      i = end;
      continue;
    }
    if (ch === '/' && code[i + 1] === '/') {
      while (i < code.length && code[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && code[i + 1] === '*') {
      i += 2;
      while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (ch === '/' && isRegexStart(code, i)) {
      const end = skipRegexLiteral(code, i);
      out += code.slice(i, end);
      i = end;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** Like stripJsComments, but blanks comments with spaces (newlines kept) so offsets and line numbers stay true. */
export function blankJsComments(code        )         {
  let out = '';
  let i = 0;
  const blank = (t        ) => t.replace(/[^\n]/g, ' ');
  while (i < code.length) {
    const ch = code[i];
    if (ch === '"' || ch === "'" || ch === '`') { const end = skipQuoted(code, i); out += code.slice(i, end); i = end; continue; }
    if (ch === '/' && code[i + 1] === '/') { const s0 = i; while (i < code.length && code[i] !== '\n') i++; out += blank(code.slice(s0, i)); continue; }
    if (ch === '/' && code[i + 1] === '*') { const s0 = i; i += 2; while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) i++; i = Math.min(i + 2, code.length); out += blank(code.slice(s0, i)); continue; }
    if (ch === '/' && isRegexStart(code, i)) { const end = skipRegexLiteral(code, i); out += code.slice(i, end); i = end; continue; }
    out += ch; i++;
  }
  return out;
}

export function extractBalanced(str        , openIdx        , openChar        , closeChar        )                                   {
  let depth = 0;
  let i = openIdx;
  while (i < str.length) {
    const ch = str[i];
    if (ch === '"' || ch === "'" || ch === '`') {
      i = skipQuoted(str, i);
      continue;
    }
    if (ch === '/' && isRegexStart(str, i)) {
      i = skipRegexLiteral(str, i);
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return { text: str.slice(openIdx + 1, i), endIdx: i };
      }
    }
    i++;
  }
  return { text: str.slice(openIdx + 1), endIdx: str.length - 1 };
}
