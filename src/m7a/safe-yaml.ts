// Safe YAML loading for untrusted files: core schema only (no custom tags), alias expansion limit,
// document/depth/node caps, and error reporting by code and position only (the yaml library's messages
// quote the source text, which can hold secrets).
import YAML from 'yaml';
import { depthOf } from './text.ts';

export const YAML_LIMITS = {
  maxDocs: 2_000,
  maxDepth: 64,
  maxAlias: 100,
} as const;

export interface YamlError {
  code: string;
  line?: number;
}
export interface YamlResult {
  /** One entry per document: the JS value, or undefined when the document failed. */
  docs: { value: unknown; line: number }[];
  errors: YamlError[];
  /** More documents than YAML_LIMITS.maxDocs: the rest were not parsed. */
  truncated: boolean;
}

/** Position (1-based line) of the nth line starting with a document marker; used to cap multi-doc files. */
function cutAtDocument(text: string, max: number): { text: string; truncated: boolean } {
  let count = 0;
  let idx = 0;
  while (idx < text.length) {
    const isMarker =
      text.startsWith('---', idx) && (idx + 3 >= text.length || /\s/.test(text[idx + 3]!));
    if (isMarker && ++count > max) return { text: text.slice(0, idx), truncated: true };
    const nl = text.indexOf('\n', idx);
    if (nl < 0) break;
    idx = nl + 1;
  }
  return { text, truncated: false };
}

const OPTS = {
  version: '1.2' as const,
  schema: 'core' as const,
  customTags: [],
  merge: true,
  uniqueKeys: false,
  maxAliasCount: YAML_LIMITS.maxAlias,
  prettyErrors: false,
  keepSourceTokens: false,
  logLevel: 'silent' as const,
};

export function parseYaml(text: string): YamlResult {
  const cut = cutAtDocument(text, YAML_LIMITS.maxDocs);
  const out: YamlResult = { docs: [], errors: [], truncated: cut.truncated };
  let docs;
  try {
    docs = YAML.parseAllDocuments(cut.text, OPTS);
  } catch {
    out.errors.push({ code: 'YAML_PARSE_FAILED' });
    return out;
  }
  const list = Array.isArray(docs) ? docs : [docs];
  for (const d of list) {
    if (d.errors.length) {
      const e = d.errors[0]!;
      out.errors.push({
        code: e.code === 'RESOURCE_EXHAUSTION' ? 'TOO_DEEP' : String(e.code),
        ...(e.linePos?.[0] ? { line: e.linePos[0].line } : {}),
      });
      continue;
    }
    let value: unknown;
    try {
      value = d.toJS({ maxAliasCount: YAML_LIMITS.maxAlias });
    } catch (e) {
      const m = e instanceof Error ? e.message : '';
      out.errors.push({ code: /alias/i.test(m) ? 'ALIAS_LIMIT' : 'YAML_CONVERT_FAILED' });
      continue;
    }
    if (depthOf(value, YAML_LIMITS.maxDepth) > YAML_LIMITS.maxDepth) {
      out.errors.push({ code: 'TOO_DEEP' });
      continue;
    }
    out.docs.push({ value, line: 0 });
  }
  return out;
}

/** JSON text (OpenAPI .json): JSON.parse, depth-checked. Errors carry a code only. */
export function parseJson(text: string): { value?: unknown; error?: YamlError } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (e) {
    return { error: { code: e instanceof RangeError ? 'TOO_DEEP' : 'JSON_PARSE_FAILED' } };
  }
  if (depthOf(value, YAML_LIMITS.maxDepth) > YAML_LIMITS.maxDepth)
    return { error: { code: 'TOO_DEEP' } };
  return { value };
}
