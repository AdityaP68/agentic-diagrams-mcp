// JSON with comments and trailing commas (tsconfig.json, jsconfig.json). Pure; never evaluates anything.

/** Remove comments and trailing commas outside strings; returns undefined when the text is not even tokenizable. */
export function stripJsonc(text: string): string {
  let out = '';
  let i = 0;
  const n = text.length;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  while (i < n) {
    const c = text[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < n && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
    } else {
      out += c;
      i++;
    }
  }
  // trailing commas: a comma followed only by whitespace and a closing bracket (strings were copied verbatim,
  // so scan again while skipping them)
  let res = '';
  i = 0;
  const m = out.length;
  while (i < m) {
    const c = out[i]!;
    if (c === '"') {
      let j = i + 1;
      while (j < m && out[j] !== '"') j += out[j] === '\\' ? 2 : 1;
      res += out.slice(i, j + 1);
      i = j + 1;
    } else if (c === ',') {
      let j = i + 1;
      while (j < m && /\s/.test(out[j]!)) j++;
      if (out[j] === '}' || out[j] === ']') i++;
      else {
        res += c;
        i++;
      }
    } else {
      res += c;
      i++;
    }
  }
  return res;
}

export function parseJsonc(text: string): unknown {
  try {
    return JSON.parse(stripJsonc(text));
  } catch {
    return undefined;
  }
}

export const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
