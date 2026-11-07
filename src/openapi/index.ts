// analyze_openapi core: OpenAPI 3.x / Swagger 2 documents in, endpoint-tree Graph IR out. See
// docs/knowledge/spec/analyze_openapi.md. Only LOCAL `$ref`s are followed; everything else is unresolved
// (`remote-ref`) and never fetched. Pure and worker-safe.
import { finishResult, IrBuilder, Report } from '../m7a/ir.ts';
import type { AnalysisResult, AnalyzeContext, InputFile } from '../m7a/ir.ts';
import { parseJson, parseYaml } from '../m7a/safe-yaml.ts';
import { arr, clean, cmp, get, isObj, keys, mkId, redactUrl, sha, str } from '../m7a/text.ts';

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
/** Subtrees whose contents are data, not schema structure: never searched for `$ref`. */
const DATA_KEYS = new Set(['example', 'examples', 'default', 'enum', 'const']);
const MAX_INDIRECT_DEPTH = 64;

interface Target {
  id: string;
  unresolved?: boolean;
  reason?: string;
}

function decodePointer(ptr: string): string[] | undefined {
  let raw: string;
  try {
    raw = decodeURIComponent(ptr);
  } catch {
    return undefined;
  }
  if (raw === '') return [];
  if (!raw.startsWith('/')) return undefined;
  return raw
    .slice(1)
    .split('/')
    .map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
}

function walkPointer(root: unknown, segs: string[]): unknown {
  let cur: unknown = root;
  for (const s of segs) {
    if (Array.isArray(cur)) {
      if (!/^(0|[1-9]\d{0,8})$/.test(s)) return undefined; // RFC 6901: no leading zeros (aliases would defeat caches)
      cur = cur[Number(s)];
    } else if (isObj(cur) && Object.hasOwn(cur, s)) cur = cur[s];
    else return undefined;
    if (cur === undefined) return undefined;
  }
  return cur;
}

/** Every string `$ref` below `root` (iterative; data subtrees skipped), in document order. */
function refsIn(root: unknown, overDeadline: () => boolean): string[] {
  const out: string[] = [];
  const stack: unknown[] = [root];
  let visited = 0;
  while (stack.length) {
    const v = stack.pop();
    if (++visited > 2_000_000) break;
    if (visited % 4096 === 0 && overDeadline()) break;
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) stack.push(v[i]);
    } else if (isObj(v)) {
      const r = get(v, '$ref');
      if (typeof r === 'string') out.push(r);
      const ks = Object.keys(v);
      for (let i = ks.length - 1; i >= 0; i--) {
        const k = ks[i]!;
        if (k === '$ref' || DATA_KEYS.has(k) || k.startsWith('x-')) continue;
        stack.push(v[k]);
      }
    }
  }
  return out;
}

export function analyzeOpenapi(
  files: InputFile[],
  options: Record<string, unknown>,
  ctx: AnalyzeContext,
): AnalysisResult {
  const groupBy = options.groupBy === 'tag' ? 'tag' : 'prefix';
  const groupDepth = Math.min(4, Math.max(1, Number(options.groupDepth) || 1));
  const includeSchemas = options.schemas !== false;
  const report = new Report();
  const b = new IrBuilder(ctx.limits, 'openapi');
  const specs: { file: string; format: string; version: string }[] = [];
  const methodCounts = new Map<string, number>();
  const tagSet = new Set<string>();
  let paths = 0;
  let operations = 0;
  let schemaCount = 0;
  let unclassified = 0;
  const truncated = new Set<string>();

  for (const f of files) {
    if (Date.now() > ctx.endMs) {
      truncated.add('timeout');
      break;
    }
    let doc: unknown;
    if (f.path.toLowerCase().endsWith('.json')) {
      const r = parseJson(f.text);
      if (r.error) {
        report.parseError(f.path, r.error.code);
        continue;
      }
      doc = r.value;
    } else {
      const r = parseYaml(f.text);
      for (const e of r.errors) report.parseError(f.path, e.code, e.line);
      if (r.truncated) truncated.add('maxDocs');
      doc = r.docs[0]?.value;
      if (doc === undefined) continue;
    }
    const oas = str(get(doc, 'openapi'));
    const sw = str(get(doc, 'swagger'));
    if (!isObj(doc) || (oas === undefined && sw === undefined)) {
      unclassified++;
      continue;
    }
    const version = oas ?? sw ?? '';
    const format = oas !== undefined ? 'openapi' : 'swagger';
    if (!(
      (format === 'openapi' && /^3\./.test(version)) ||
      (format === 'swagger' && version === '2.0')
    )) {
      report.parseError(f.path, 'UNSUPPORTED_VERSION');
      continue;
    }
    specs.push({ file: f.path, format, version });
    const root: Record<string, unknown> = doc;
    const specGroup = mkId('group', 'spec', f.path);
    b.group(specGroup, { label: f.path });

    // ---- schema components
    const schemaSection =
      format === 'openapi' ? get(get(root, 'components'), 'schemas') : get(root, 'definitions');
    const schemaPrefix = format === 'openapi' ? ['components', 'schemas'] : ['definitions'];
    const schemaIds = new Map<string, string>();
    let schemaGroup: string | undefined;
    if (includeSchemas) {
      for (const name of keys(schemaSection)) {
        schemaGroup ??= mkId('group', 'schemas', f.path);
        if (!b.groups.has(schemaGroup))
          b.group(schemaGroup, { label: 'schemas', parent: specGroup });
        const s = get(schemaSection, name);
        const id = mkId('schema', f.path, name);
        b.node(id, {
          label: name,
          kind: 'schema',
          group: schemaGroup,
          attrs: {
            type: str(get(s, 'type')),
            properties: isObj(get(s, 'properties')) ? keys(get(s, 'properties')).length : undefined,
            spec: f.path,
          },
        });
        schemaIds.set(name, id);
        schemaCount++;
      }
    }

    // ---- ref resolution
    const indirect = new Map<string, Target[]>();
    const indirectByNode = new WeakMap<object, Target[]>();
    const overDeadline = () => {
      if (Date.now() <= ctx.endMs) return false;
      truncated.add('timeout');
      return true;
    };
    const inProgress = new Set<string>();
    const placeholder = (ref: string, reason: string): Target => {
      // every ref goes through redactUrl (a plain local pointer "#/components/..." survives unchanged; a tail with
      // a query or odd characters becomes "#…"); when redaction removed something the id carries a short hash so
      // different refs never merge into one node
      const safe = redactUrl(ref);
      const id = mkId('unresolved', 'ref', f.path, safe, ...(safe.includes('…') ? [sha(ref)] : []));
      const shown = clean(safe, 120);
      b.unresolvedNode(id, {
        label: shown,
        kind: 'ref',
        group: specGroup,
        reason,
        attrs: { spec: f.path },
      });
      return { id, unresolved: true, reason };
    };
    const resolveRef = (ref: string, depth: number): Target[] => {
      if (!ref.startsWith('#')) {
        return [placeholder(ref, 'remote-ref')];
      }
      const segs = decodePointer(ref.slice(1));
      if (!segs || walkPointer(root, segs) === undefined) {
        return [placeholder(ref, 'missing-ref')];
      }
      const inSchemas =
        schemaPrefix.every((p, i) => segs[i] === p) && segs.length > schemaPrefix.length;
      if (inSchemas) {
        const name = segs[schemaPrefix.length]!;
        const sid = schemaIds.get(name);
        if (sid) return [{ id: sid }];
        if (!includeSchemas) return [];
      }
      // a reference into another component (parameter, response, request body, path item ...): follow it
      const key = `#/${segs.join('/')}`;
      const cached = indirect.get(key);
      if (cached) return cached;
      const target = walkPointer(root, segs);
      // different spellings of one pointer (escapes) reach the same node: cache by node identity too
      const byNode =
        isObj(target) || Array.isArray(target) ? indirectByNode.get(target as object) : undefined;
      if (byNode) return byNode;
      if (inProgress.has(key)) return [placeholder(ref, 'ref-cycle')];
      if (depth > MAX_INDIRECT_DEPTH) return [placeholder(ref, 'ref-too-deep')];
      inProgress.add(key);
      const out: Target[] = [];
      const seen = new Set<string>();
      for (const r of refsIn(target, overDeadline)) {
        for (const t of resolveRef(r, depth + 1))
          if (!seen.has(t.id)) {
            seen.add(t.id);
            out.push(t);
          }
      }
      inProgress.delete(key);
      indirect.set(key, out);
      if (isObj(target) || Array.isArray(target)) indirectByNode.set(target as object, out);
      return out;
    };
    const targetsOf = (node: unknown): Target[] => {
      const out: Target[] = [];
      const seen = new Set<string>();
      for (const r of refsIn(node, overDeadline))
        for (const t of resolveRef(r, 0))
          if (!seen.has(t.id)) {
            seen.add(t.id);
            out.push(t);
          }
      return out;
    };
    const link = (source: string, targets: Target[], kind: string, label?: string) => {
      for (const t of targets)
        b.edge(source, t.id, { kind, label, unresolved: t.unresolved, reason: t.reason });
    };

    // ---- schema -> schema edges
    if (includeSchemas)
      for (const [name, sid] of schemaIds) {
        if (Date.now() > ctx.endMs) {
          truncated.add('timeout');
          break;
        }
        link(sid, targetsOf(get(schemaSection, name)), 'ref');
      }

    /** parameter list: `in: body` parameters are requests; the rest are parameters. */
    const targetsOfParams = (list: unknown): [string, Target[]][] => {
      const parts = new Map<string, Target[]>();
      for (const p of arr(list)) {
        let obj = p;
        const r = get(p, '$ref');
        if (typeof r === 'string' && r.startsWith('#')) {
          const segs = decodePointer(r.slice(1));
          if (segs) obj = walkPointer(root, segs);
        }
        const role = get(obj, 'in') === 'body' ? 'request' : 'parameter';
        const l = parts.get(role) ?? [];
        l.push(...targetsOf(p));
        parts.set(role, l);
      }
      return [...parts];
    };

    // ---- operations
    const pathsObj = get(root, 'paths');
    const groupFor = (path: string, tag: string | undefined): string => {
      if (groupBy === 'tag') {
        const t = tag ?? '(untagged)';
        const id = mkId('group', 'tag', f.path, t);
        return b.group(id, { label: t, parent: specGroup }) ? id : specGroup;
      }
      const segs = path.split('/').filter(Boolean);
      let parent = specGroup;
      for (let k = 1; k <= Math.min(groupDepth, segs.length); k++) {
        if (segs[k - 1]!.includes('{')) break;
        const prefix = `/${segs.slice(0, k).join('/')}`;
        const id = mkId('group', 'prefix', f.path, prefix);
        if (!b.group(id, { label: prefix, parent })) break;
        parent = id;
      }
      return parent;
    };
    const seenEdge = new Set<string>();
    const linkOnce = (source: string, targets: Target[], kind: string, label?: string) => {
      for (const t of targets) {
        const key = `${source}\u0000${t.id}\u0000${kind}\u0000${label ?? ''}`;
        if (seenEdge.has(key)) continue;
        seenEdge.add(key);
        b.edge(source, t.id, {
          kind,
          label,
          unresolved: t.unresolved,
          reason: t.reason,
          dedupe: false,
        });
      }
    };
    for (const path of keys(pathsObj)) {
      if (Date.now() > ctx.endMs) {
        truncated.add('timeout');
        break;
      }
      if (path.startsWith('x-')) continue;
      paths++;
      let item = get(pathsObj, path);
      const itemRef = get(item, '$ref');
      if (typeof itemRef === 'string') {
        // path item reference: local ones are followed, others are unresolved
        const segs = itemRef.startsWith('#') ? decodePointer(itemRef.slice(1)) : undefined;
        const target = segs ? walkPointer(root, segs) : undefined;
        if (isObj(target)) item = target;
        else {
          const reason = itemRef.startsWith('#') ? 'missing-ref' : 'remote-ref';
          b.unresolvedNode(mkId('op', f.path, 'ANY', path), {
            label: `ANY ${path}`,
            kind: 'operation',
            group: groupFor(path, undefined),
            reason,
            attrs: { path, spec: f.path },
          });
          continue;
        }
      }
      const pathParams = targetsOfParams(get(item, 'parameters'));
      for (const m of METHODS) {
        const op = get(item, m);
        if (!isObj(op)) continue;
        operations++;
        const M = m.toUpperCase();
        methodCounts.set(M, (methodCounts.get(M) ?? 0) + 1);
        const tags = arr(get(op, 'tags')).filter((x): x is string => typeof x === 'string');
        for (const t of tags) tagSet.add(t);
        const id = mkId('op', f.path, M, path);
        const resp = get(op, 'responses');
        b.node(id, {
          label: `${M} ${path}`,
          kind: 'operation',
          group: groupFor(path, tags[0]),
          attrs: {
            method: M,
            path,
            operationId: str(get(op, 'operationId')),
            tags: tags.length ? tags.join(',') : undefined,
            deprecated: get(op, 'deprecated') === true ? true : undefined,
            responses: keys(resp).length,
            spec: f.path,
          },
        });
        if (get(op, 'callbacks') !== undefined) report.unsupported('callbacks');
        if (!includeSchemas) continue;
        for (const [role, ts] of pathParams) linkOnce(id, ts, role);
        for (const [role, ts] of targetsOfParams(get(op, 'parameters'))) linkOnce(id, ts, role);
        linkOnce(id, targetsOf(get(op, 'requestBody')), 'request');
        for (const status of keys(resp))
          linkOnce(id, targetsOf(get(resp, status)), 'response', status);
      }
    }
    if (get(root, 'webhooks') !== undefined) report.unsupported('webhooks');
  }

  let remoteRefs = 0;
  let missingRefs = 0;
  for (const n of b.nodes.values()) {
    if (n.reason === 'remote-ref') remoteRefs++;
    else if (n.reason === 'missing-ref') missingRefs++;
  }
  const methods = Object.fromEntries([...methodCounts].sort((a, c) => cmp(a[0], c[0])));
  return finishResult(
    b,
    report,
    { analyzed: specs.length, unclassified },
    {
      groupBy,
      specs,
      paths,
      operations,
      schemas: schemaCount,
      methods,
      tags: [...tagSet].sort(cmp).map((t) => clean(t, 64)),
      remoteRefs,
      missingRefs,
    },
    { paths, operations, schemas: schemaCount },
    truncated,
  );
}
