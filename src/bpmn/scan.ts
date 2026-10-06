// Linear pre-scan of untrusted XML before it reaches the parser: refuses DTDs and entity declarations outright
// (no external entities, no entity expansion, ever), and caps nesting depth and element count so the parser
// never sees a bomb. Pure and worker-safe.

export const XML_LIMITS = { maxDepth: 64, maxElements: 100_000 } as const;

export type ScanError =
  'DTD_NOT_ALLOWED' | 'XML_TOO_DEEP' | 'XML_TOO_MANY_ELEMENTS' | 'XML_MALFORMED';

/** Returns an error code, or undefined when the text is acceptable. */
export function scanXml(text: string): ScanError | undefined {
  const n = text.length;
  let i = 0;
  let depth = 0;
  let elements = 0;
  while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) break;
    if (text.startsWith('<!--', lt)) {
      const e = text.indexOf('-->', lt + 4);
      if (e < 0) return 'XML_MALFORMED';
      i = e + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', lt)) {
      const e = text.indexOf(']]>', lt + 9);
      if (e < 0) return 'XML_MALFORMED';
      i = e + 3;
      continue;
    }
    if (text.startsWith('<?', lt)) {
      const e = text.indexOf('?>', lt + 2);
      if (e < 0) return 'XML_MALFORMED';
      i = e + 2;
      continue;
    }
    if (text.startsWith('<!', lt)) {
      // <!DOCTYPE ...>, <!ENTITY ...>, <!ELEMENT ...> or anything else starting "<!": never accepted
      return 'DTD_NOT_ALLOWED';
    }
    if (text.charCodeAt(lt + 1) === 47) {
      // closing tag
      const e = text.indexOf('>', lt + 2);
      if (e < 0) return 'XML_MALFORMED';
      depth--;
      if (depth < 0) return 'XML_MALFORMED';
      i = e + 1;
      continue;
    }
    // opening tag: find its end, honoring quoted attribute values
    let j = lt + 1;
    let quote = 0;
    let selfClose = false;
    for (; j < n; j++) {
      const c = text.charCodeAt(j);
      if (quote) {
        if (c === quote) quote = 0;
      } else if (c === 34 || c === 39) quote = c;
      else if (c === 62) {
        selfClose = text.charCodeAt(j - 1) === 47;
        break;
      }
    }
    if (j >= n) return 'XML_MALFORMED';
    if (++elements > XML_LIMITS.maxElements) return 'XML_TOO_MANY_ELEMENTS';
    if (!selfClose) {
      depth++;
      if (depth > XML_LIMITS.maxDepth) return 'XML_TOO_DEEP';
    }
    i = j + 1;
  }
  return undefined;
}

/** Decode the five predefined entities and numeric character references (single pass, never recursive). */
export function decodeXml(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g, (_m, g: string) => {
    switch (g) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const cp = g[1] === 'x' ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
        return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
      }
    }
  });
}
