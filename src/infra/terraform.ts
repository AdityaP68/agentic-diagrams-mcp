// Terraform graph: resources, data sources, modules, variables, outputs, locals and providers with the
// references between them (aws_x.y.attr, var.v, module.m, depends_on). Attribute VALUES are never captured.
// Pure and worker-safe.
import { posix } from 'node:path';
import type { IrBuilder, Report } from '../m7a/ir.ts';
import type { InputFile } from '../m7a/ir.ts';
import { clean, cmp, mkId, redactUrl } from '../m7a/text.ts';
import { HclError, parseHcl, referenceChains, type HBlock, type HTok } from './hcl.ts';

const RESERVED = new Set([
  'var',
  'local',
  'module',
  'data',
  'each',
  'count',
  'self',
  'path',
  'terraform',
  'provider',
]);
const KNOWN_BLOCKS = new Set([
  'resource',
  'data',
  'module',
  'variable',
  'output',
  'locals',
  'provider',
  'terraform',
]);

interface Entity {
  address: string;
  kind: string;
  block: HBlock;
  dir: string;
  file: string;
  /** For locals: the single attribute. */
  localTokens?: HTok[];
  id: string;
}

export interface TerraformSummary {
  modules: number;
  resources: number;
  dataSources: number;
  variables: number;
  outputs: number;
  locals: number;
  providers: number;
  moduleCalls: number;
  backends: string[];
}

const tokText = (t: HTok[]): string => t.map((x) => x.v).join('');
const strValue = (tokens: HTok[]): string | undefined =>
  tokens.length === 1 && tokens[0]!.t === 'str' && !tokens[0]!.interp ? tokens[0]!.v : undefined;
const boolValue = (tokens: HTok[]): boolean | undefined =>
  tokens.length === 1 &&
  tokens[0]!.t === 'id' &&
  (tokens[0]!.v === 'true' || tokens[0]!.v === 'false')
    ? tokens[0]!.v === 'true'
    : undefined;

export function analyzeTerraform(
  b: IrBuilder,
  report: Report,
  files: InputFile[],
  endMs: number,
  truncated: Set<string>,
): TerraformSummary {
  const sum: TerraformSummary = {
    modules: 0,
    resources: 0,
    dataSources: 0,
    variables: 0,
    outputs: 0,
    locals: 0,
    providers: 0,
    moduleCalls: 0,
    backends: [],
  };
  const byDir = new Map<string, Entity[]>();
  const dirs = new Set<string>();
  const backends = new Set<string>();

  for (const f of files) {
    if (Date.now() > endMs) {
      truncated.add('timeout');
      break;
    }
    let blocks: HBlock[];
    try {
      blocks = parseHcl(f.text);
    } catch (e) {
      if (e instanceof HclError) report.parseError(f.path, e.code, e.line);
      else report.parseError(f.path, 'HCL_PARSE_FAILED');
      continue;
    }
    const dir = posix.dirname(f.path);
    dirs.add(dir);
    const list = byDir.get(dir) ?? [];
    byDir.set(dir, list);
    for (const blk of blocks) {
      if (!KNOWN_BLOCKS.has(blk.type)) {
        report.unsupported(`terraform block ${blk.type}`);
        continue;
      }
      const L = blk.labels;
      const mk = (address: string, kind: string): Entity => ({
        address,
        kind,
        block: blk,
        dir,
        file: f.path,
        id: mkId('tf', dir, address),
      });
      switch (blk.type) {
        case 'resource':
          if (L.length === 2) list.push(mk(`${L[0]}.${L[1]}`, 'resource'));
          else report.parseError(f.path, 'HCL_BAD_LABELS', blk.line);
          break;
        case 'data':
          if (L.length === 2) list.push(mk(`data.${L[0]}.${L[1]}`, 'data'));
          else report.parseError(f.path, 'HCL_BAD_LABELS', blk.line);
          break;
        case 'module':
          if (L.length === 1) list.push(mk(`module.${L[0]}`, 'module'));
          else report.parseError(f.path, 'HCL_BAD_LABELS', blk.line);
          break;
        case 'variable':
          if (L.length === 1) list.push(mk(`var.${L[0]}`, 'variable'));
          else report.parseError(f.path, 'HCL_BAD_LABELS', blk.line);
          break;
        case 'output':
          if (L.length === 1) list.push(mk(`output.${L[0]}`, 'output'));
          else report.parseError(f.path, 'HCL_BAD_LABELS', blk.line);
          break;
        case 'provider': {
          if (L.length !== 1) {
            report.parseError(f.path, 'HCL_BAD_LABELS', blk.line);
            break;
          }
          const alias = blk.attrs.find((a) => a.name === 'alias');
          const al = alias ? strValue(alias.tokens) : undefined;
          list.push(mk(al ? `provider.${L[0]}.${al}` : `provider.${L[0]}`, 'provider'));
          break;
        }
        case 'locals':
          for (const a of blk.attrs) {
            const e = mk(`local.${a.name}`, 'local');
            e.localTokens = a.tokens;
            list.push(e);
          }
          break;
        case 'terraform':
          for (const inner of blk.blocks)
            if (inner.type === 'backend' && inner.labels[0])
              backends.add(clean(inner.labels[0], 40));
          break;
      }
    }
  }

  const resourceTypes = new Set<string>();
  for (const list of byDir.values())
    for (const e of list) if (e.kind === 'resource') resourceTypes.add(e.address.split('.')[0]!);

  const sortedDirs = [...dirs].sort(cmp);
  const entityMaps = new Map<string, Map<string, Entity>>();
  // nodes
  for (const dir of sortedDirs) {
    const group = mkId('group', 'tf', dir);
    b.group(group, { label: dir });
    const map = new Map<string, Entity>();
    entityMaps.set(dir, map);
    for (const e of byDir.get(dir) ?? []) {
      if (map.has(e.address)) {
        report.unsupported('duplicate terraform block');
        continue;
      }
      map.set(e.address, e);
      const blk = e.block;
      const attrs: Record<string, string | number | boolean | undefined> = {
        file: e.file,
        line: blk.line,
        address: e.address,
      };
      const kind = e.kind;
      if (e.kind === 'resource' || e.kind === 'data') {
        attrs.type = blk.labels[0];
        if (blk.attrs.some((a) => a.name === 'count')) attrs.count = true;
        if (blk.attrs.some((a) => a.name === 'for_each')) attrs.forEach = true;
        if (e.kind === 'resource') sum.resources++;
        else sum.dataSources++;
      } else if (e.kind === 'module') {
        sum.moduleCalls++;
        const src = blk.attrs.find((a) => a.name === 'source');
        const s = src ? strValue(src.tokens) : undefined;
        if (s !== undefined) attrs.source = clean(redactUrl(s), 200);
        if (blk.attrs.some((a) => a.name === 'count')) attrs.count = true;
        if (blk.attrs.some((a) => a.name === 'for_each')) attrs.forEach = true;
      } else if (e.kind === 'variable') {
        sum.variables++;
        const sens = blk.attrs.find((a) => a.name === 'sensitive');
        attrs.sensitive = sens ? boolValue(sens.tokens) : undefined;
        attrs.hasDefault = blk.attrs.some((a) => a.name === 'default');
        const ty = blk.attrs.find((a) => a.name === 'type');
        if (ty) attrs.valueType = clean(tokText(ty.tokens), 60);
      } else if (e.kind === 'output') {
        sum.outputs++;
        const sens = blk.attrs.find((a) => a.name === 'sensitive');
        attrs.sensitive = sens ? boolValue(sens.tokens) : undefined;
      } else if (e.kind === 'provider') {
        sum.providers++;
        const al = blk.attrs.find((a) => a.name === 'alias');
        attrs.alias = al ? strValue(al.tokens) : undefined;
      } else if (e.kind === 'local') sum.locals++;
      b.node(e.id, { label: e.address, kind, group, attrs });
    }
  }
  sum.modules = sortedDirs.length;

  const placeholder = (dir: string, address: string, kind: string, reason: string): string => {
    const id = mkId('unresolved', 'tf', dir, address);
    b.unresolvedNode(id, { label: address, kind, reason, group: mkId('group', 'tf', dir) });
    return id;
  };

  const classify = (segs: string[]): { address: string; kind: string } | undefined => {
    const root = segs[0]!;
    if (root === 'var' && segs[1]) return { address: `var.${segs[1]}`, kind: 'variable' };
    if (root === 'local' && segs[1]) return { address: `local.${segs[1]}`, kind: 'local' };
    if (root === 'module' && segs[1]) return { address: `module.${segs[1]}`, kind: 'module' };
    if (root === 'data' && segs[1] && segs[2])
      return { address: `data.${segs[1]}.${segs[2]}`, kind: 'data' };
    if (RESERVED.has(root)) return undefined;
    if (segs[1] && (root.includes('_') || resourceTypes.has(root)))
      return { address: `${root}.${segs[1]}`, kind: 'resource' };
    return undefined;
  };

  const collect = (
    blk: HBlock,
    scope: Set<string>,
    out: { chains: string[][]; depends: string[][] },
  ) => {
    for (const a of blk.attrs) {
      if (a.name === 'depends_on') out.depends.push(...referenceChains(a.tokens, scope));
      else if (a.name === 'provider' && blk.type === 'resource') continue;
      else out.chains.push(...referenceChains(a.tokens, scope));
    }
    for (const inner of blk.blocks) {
      let s = scope;
      if (inner.type === 'dynamic' && inner.labels[0]) {
        s = new Set(scope);
        s.add(inner.labels[0]);
        const it = inner.attrs.find((x) => x.name === 'iterator');
        if (it && it.tokens[0]?.t === 'id') s.add(it.tokens[0].v);
      }
      collect(inner, s, out);
    }
  };

  // edges
  for (const dir of sortedDirs) {
    const map = entityMaps.get(dir)!;
    for (const e of map.values()) {
      if (Date.now() > endMs) {
        truncated.add('timeout');
        return sum;
      }
      const out = { chains: [] as string[][], depends: [] as string[][] };
      if (e.kind === 'local') out.chains.push(...referenceChains(e.localTokens ?? []));
      else if (e.kind !== 'variable') collect(e.block, new Set(), out);
      const link = (chains: string[][], kind: string) => {
        for (const segs of chains) {
          const c = classify(segs);
          if (!c || c.address === e.address) continue;
          const target = map.get(c.address);
          if (target) b.edge(e.id, target.id, { kind });
          else {
            const pid = placeholder(dir, c.address, c.kind, 'undefined-reference');
            b.edge(e.id, pid, { kind, unresolved: true, reason: 'undefined-reference' });
          }
        }
      };
      link(out.chains, 'reference');
      link(out.depends, 'depends_on');
      // explicit provider meta-argument: provider = aws.west
      if (e.kind === 'resource') {
        const pa = e.block.attrs.find((a) => a.name === 'provider');
        if (pa) {
          const segs = referenceChains(pa.tokens)[0];
          if (segs?.[0]) {
            const addr = segs[1] ? `provider.${segs[0]}.${segs[1]}` : `provider.${segs[0]}`;
            const target = map.get(addr);
            if (target) b.edge(e.id, target.id, { kind: 'provider' });
            else {
              const pid = placeholder(dir, addr, 'provider', 'undefined-reference');
              b.edge(e.id, pid, {
                kind: 'provider',
                unresolved: true,
                reason: 'undefined-reference',
              });
            }
          }
        }
      }
      // module source: local directories resolve to the module's directory node, others are never fetched
      if (e.kind === 'module') {
        const sa = e.block.attrs.find((a) => a.name === 'source');
        const s = sa ? strValue(sa.tokens) : undefined;
        if (s === undefined) {
          const pid = placeholder(dir, `${e.address} source`, 'module', 'dynamic-module-source');
          b.edge(e.id, pid, {
            kind: 'module-source',
            unresolved: true,
            reason: 'dynamic-module-source',
          });
        } else if (s.startsWith('./') || s.startsWith('../')) {
          const child = posix.normalize(posix.join(dir, s));
          if (dirs.has(child)) {
            const rid = mkId('tf', child, '(module)');
            b.node(rid, {
              label: child,
              kind: 'module-root',
              group: mkId('group', 'tf', child),
              attrs: { dir: child },
            });
            b.edge(e.id, rid, { kind: 'module-source' });
          } else {
            const pid = placeholder(dir, clean(s, 120), 'module', 'unanalyzed-module');
            b.edge(e.id, pid, {
              kind: 'module-source',
              unresolved: true,
              reason: 'unanalyzed-module',
            });
          }
        } else {
          const pid = placeholder(dir, clean(redactUrl(s), 120), 'module', 'remote-module');
          b.edge(e.id, pid, { kind: 'module-source', unresolved: true, reason: 'remote-module' });
        }
      }
    }
  }
  sum.backends = [...backends].sort(cmp);
  return sum;
}
