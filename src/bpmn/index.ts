// analyze_bpmn core: BPMN 2.0 XML in, process Graph IR out (participants and lanes as groups). See
// docs/knowledge/spec/analyze_bpmn.md. XML is pre-scanned (no DTD/entities, depth and element caps) and parsed
// with fast-xml-parser with entity processing off. Pure and worker-safe.
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { finishResult, IrBuilder, Report } from '../m7a/ir.ts';
import type { AnalysisResult, AnalyzeContext, InputFile } from '../m7a/ir.ts';
import { arr, cmp, get, isObj, keys, mkId } from '../m7a/text.ts';
import { decodeXml, scanXml } from './scan.ts';

const TASKS = [
  'task',
  'userTask',
  'serviceTask',
  'scriptTask',
  'sendTask',
  'receiveTask',
  'manualTask',
  'businessRuleTask',
  'callActivity',
  'subProcess',
  'transaction',
  'adHocSubProcess',
];
const EVENTS = [
  'startEvent',
  'endEvent',
  'intermediateCatchEvent',
  'intermediateThrowEvent',
  'boundaryEvent',
];
const GATEWAYS = [
  'exclusiveGateway',
  'inclusiveGateway',
  'parallelGateway',
  'eventBasedGateway',
  'complexGateway',
];
const DATA = ['dataObject', 'dataObjectReference', 'dataStoreReference'];
const NODE_KINDS = [...TASKS, ...EVENTS, ...GATEWAYS, ...DATA];
const CONTAINERS = new Set(['subProcess', 'transaction', 'adHocSubProcess']);
const HANDLED = new Set([
  ...NODE_KINDS,
  'sequenceFlow',
  'laneSet',
  'documentation',
  'extensionElements',
  'ioSpecification',
  'property',
  'auditing',
  'monitoring',
  'resourceRole',
  'correlationSubscription',
  'supports',
  'dataStore',
  'isExecutable',
]);
const MAX_DEPTH = 24;

const attr = (n: unknown, name: string): string | undefined => {
  const v = get(n, `@_${name}`);
  return typeof v === 'string' ? decodeXml(v) : undefined;
};
const kids = (n: unknown, name: string): unknown[] => arr(get(n, name));
const label = (s: string | undefined): string | undefined =>
  s === undefined ? undefined : s.replace(/\s+/g, ' ').trim() || undefined;
const textOf = (v: unknown): string | undefined => {
  if (typeof v === 'string') return decodeXml(v).trim();
  if (isObj(v)) {
    const t = get(v, '#text');
    if (typeof t === 'string') return decodeXml(t).trim();
  }
  return undefined;
};

export function analyzeBpmn(
  files: InputFile[],
  _options: Record<string, unknown>,
  ctx: AnalyzeContext,
): AnalysisResult {
  const report = new Report();
  const b = new IrBuilder(ctx.limits, 'bpmn');
  const truncated = new Set<string>();
  const elementCounts = new Map<string, number>();
  const bump = (k: string) => elementCounts.set(k, (elementCounts.get(k) ?? 0) + 1);
  let analyzed = 0;
  let unclassified = 0;
  let diagramShapes = 0;
  let processes = 0;
  let participants = 0;
  let lanes = 0;
  let sequenceFlows = 0;
  let messageFlows = 0;

  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: true,
    processEntities: false,
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: true,
    ignoreDeclaration: true,
    ignorePiTags: true,
    maxNestedTags: 100,
    isArray: (_name: string, _path: unknown, _leaf: boolean, isAttribute: boolean) => !isAttribute,
  });

  for (const f of files) {
    if (Date.now() > ctx.endMs) {
      truncated.add('timeout');
      break;
    }
    const scanErr = scanXml(f.text);
    if (scanErr) {
      report.parseError(f.path, scanErr);
      continue;
    }
    const valid = XMLValidator.validate(f.text);
    if (valid !== true) {
      const line = (valid as { err?: { line?: number } }).err?.line;
      report.parseError(f.path, 'XML_MALFORMED', typeof line === 'number' ? line : undefined);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = parser.parse(f.text);
    } catch {
      report.parseError(f.path, 'XML_PARSE_FAILED');
      continue;
    }
    const defs = kids(parsed, 'definitions')[0];
    if (!isObj(defs)) {
      unclassified++;
      continue;
    }
    analyzed++;
    const scope = f.path;
    const nid = (bpmnId: string) => mkId('bpmn', scope, bpmnId);
    const known = new Map<string, string>(); // bpmn id -> node id
    const nodeSpecs: { tag: string; el: unknown; group: string; host: string }[] = [];
    const laneOf = new Map<string, string>();
    let auto = 0;

    // ---- participants (collaboration)
    const partOfProcess = new Map<string, { id: string; name?: string }>();
    const allParticipants: { id: string; name?: string; processRef?: string }[] = [];
    const msgFlows: unknown[] = [];
    for (const col of kids(defs, 'collaboration'))
      for (const p of kids(col, 'participant')) {
        const id = attr(p, 'id');
        if (!id) continue;
        participants++;
        const part = { id, name: label(attr(p, 'name')), processRef: attr(p, 'processRef') };
        allParticipants.push(part);
        if (part.processRef) partOfProcess.set(part.processRef, part);
      }
    for (const col of kids(defs, 'collaboration')) msgFlows.push(...kids(col, 'messageFlow'));

    // ---- processes: groups, lanes, flow nodes
    for (const proc of kids(defs, 'process')) {
      const pid = attr(proc, 'id');
      if (pid === undefined) {
        report.unsupported('process without id');
        continue;
      }
      processes++;
      const part = partOfProcess.get(pid);
      const container = part
        ? mkId('group', 'participant', scope, part.id)
        : mkId('group', 'process', scope, pid);
      b.group(container, { label: part?.name ?? label(attr(proc, 'name')) ?? part?.id ?? pid });
      // lanes (recursive through childLaneSet), deepest lane wins
      const walkLanes = (set: unknown, parent: string, depth: number) => {
        for (const lane of kids(set, 'lane')) {
          const lid = attr(lane, 'id');
          if (lid === undefined || depth > MAX_DEPTH) continue;
          lanes++;
          const gid = mkId('group', 'lane', scope, lid);
          b.group(gid, { label: label(attr(lane, 'name')) ?? lid, parent });
          for (const ref of kids(lane, 'flowNodeRef')) {
            const t = textOf(ref);
            if (t) laneOf.set(t, gid);
          }
          for (const child of kids(lane, 'childLaneSet')) walkLanes(child, gid, depth + 1);
        }
      };
      for (const set of kids(proc, 'laneSet')) walkLanes(set, container, 0);

      // flow nodes, nested sub-processes included (iterative)
      const stack: { el: unknown; group: string; depth: number }[] = [
        { el: proc, group: container, depth: 0 },
      ];
      while (stack.length) {
        const { el, group, depth } = stack.pop()!;
        for (const k of keys(el)) {
          if (k.startsWith('@_') || k === '#text') continue;
          if (!HANDLED.has(k)) {
            if (get(el, k) !== undefined) report.unsupported(k, kids(el, k).length);
          }
        }
        for (const tag of NODE_KINDS)
          for (const n of kids(el, tag)) {
            nodeSpecs.push({ tag, el: n, group, host: container });
            if (CONTAINERS.has(tag) && depth < MAX_DEPTH) {
              const sid = attr(n, 'id');
              const gid = sid ? mkId('group', 'sub', scope, sid) : undefined;
              if (gid) {
                b.group(gid, {
                  label: label(attr(n, 'name')) ?? sid,
                  parent: laneOf.get(sid!) ?? group,
                });
                stack.push({ el: n, group: gid, depth: depth + 1 });
              }
            }
          }
        // flows of this level
        for (const sf of kids(el, 'sequenceFlow'))
          nodeSpecs.push({ tag: 'sequenceFlow', el: sf, group, host: container });
      }
    }

    // ---- nodes
    for (const s of nodeSpecs) {
      if (s.tag === 'sequenceFlow') continue;
      let bid = attr(s.el, 'id');
      const missing = bid === undefined;
      if (missing) {
        report.unsupported('element without id');
        bid = `#auto${++auto}`;
      }
      bump(s.tag);
      const evDefs = keys(s.el)
        .filter((k) => k.endsWith('EventDefinition'))
        .map((k) => k.slice(0, -'EventDefinition'.length));
      for (const dk of ['dataInputAssociation', 'dataOutputAssociation'])
        if (get(s.el, dk) !== undefined) report.unsupported(dk, kids(s.el, dk).length);
      const loop =
        get(s.el, 'multiInstanceLoopCharacteristics') !== undefined
          ? 'multiInstance'
          : get(s.el, 'standardLoopCharacteristics') !== undefined
            ? 'standard'
            : undefined;
      const id = nid(bid!);
      const added = b.node(id, {
        label: label(attr(s.el, 'name')) ?? bid,
        kind: s.tag,
        group: (!missing && laneOf.get(bid!)) || s.group,
        attrs: {
          bpmnId: missing ? undefined : bid,
          eventDefinition: evDefs.length ? evDefs.sort(cmp).join(',') : undefined,
          attachedTo: attr(s.el, 'attachedToRef'),
          cancelActivity: attr(s.el, 'cancelActivity') === 'false' ? false : undefined,
          triggeredByEvent: attr(s.el, 'triggeredByEvent') === 'true' ? true : undefined,
          calledElement: attr(s.el, 'calledElement'),
          default: attr(s.el, 'default'),
          loop,
          file: scope,
        },
      });
      if (added && !missing) known.set(bid!, id);
    }

    // black-box (or dangling) participants become nodes
    const defined = new Set(processProcessIds(defs));
    for (const part of allParticipants) {
      if (part.processRef && defined.has(part.processRef)) continue;
      const id = nid(part.id);
      const dangling = part.processRef !== undefined;
      b.node(id, {
        label: part.name ?? part.id,
        kind: 'participant',
        unresolved: dangling,
        reason: dangling ? 'undefined-process' : undefined,
        attrs: { bpmnId: part.id, file: scope },
      });
      known.set(part.id, id);
    }

    const endpoint = (ref: string | undefined, kind: 'flow' | 'message'): string | undefined => {
      if (ref === undefined) return undefined;
      const hit = known.get(ref);
      if (hit) return hit;
      // a pool that has a process of its own but is addressed by a message flow
      const part = allParticipants.find((p) => p.id === ref);
      if (part && kind === 'message') {
        const id = nid(part.id);
        b.node(id, {
          label: part.name ?? part.id,
          kind: 'participant',
          attrs: { bpmnId: part.id, file: scope },
        });
        known.set(ref, id);
        return id;
      }
      const id = mkId('unresolved', 'bpmn', scope, ref);
      b.unresolvedNode(id, {
        label: ref,
        kind: 'element',
        reason: 'undefined-element',
        attrs: { file: scope },
      });
      return id;
    };

    // ---- edges
    const flowEdge = (el: unknown, kind: 'sequence' | 'message', conditional: boolean) => {
      const src = attr(el, 'sourceRef');
      const dst = attr(el, 'targetRef');
      const fid = attr(el, 'id');
      if (src === undefined || dst === undefined) {
        report.unsupported(`${kind}Flow without endpoints`);
        return;
      }
      const s = endpoint(src, kind === 'sequence' ? 'flow' : 'message');
      const t = endpoint(dst, kind === 'sequence' ? 'flow' : 'message');
      if (!s || !t) return;
      const dflt = kind === 'sequence' && fid !== undefined && attrOfNode(src, 'default') === fid;
      b.edge(s, t, {
        id: fid ? mkId('flow', scope, fid) : undefined,
        dedupe: false,
        kind,
        label: label(attr(el, 'name')),
        attrs: {
          bpmnId: fid,
          conditional: conditional ? true : undefined,
          default: dflt ? true : undefined,
        },
        unresolved:
          b.getNode(s)?.reason === 'undefined-element' ||
          b.getNode(t)?.reason === 'undefined-element',
        reason:
          b.getNode(s)?.reason === 'undefined-element' ||
          b.getNode(t)?.reason === 'undefined-element'
            ? 'undefined-element'
            : undefined,
      });
    };
    const attrOfNode = (bid: string, name: string): string | undefined => {
      const id = known.get(bid);
      const v = id ? b.getNode(id)?.attrs[name] : undefined;
      return typeof v === 'string' ? v : undefined;
    };
    for (const s of nodeSpecs)
      if (s.tag === 'sequenceFlow') {
        sequenceFlows++;
        flowEdge(s.el, 'sequence', get(s.el, 'conditionExpression') !== undefined);
      }
    for (const mf of msgFlows) {
      messageFlows++;
      flowEdge(mf, 'message', false);
    }
    // boundary events are attached to their host activity
    for (const s of nodeSpecs)
      if (s.tag === 'boundaryEvent') {
        const bid = attr(s.el, 'id');
        const host = attr(s.el, 'attachedToRef');
        if (!bid || !host || !known.has(bid)) continue;
        const target = endpoint(host, 'flow');
        if (target)
          b.edge(known.get(bid)!, target, {
            kind: 'attached',
            unresolved: b.getNode(target)?.reason === 'undefined-element',
            reason:
              b.getNode(target)?.reason === 'undefined-element' ? 'undefined-element' : undefined,
          });
      }
    for (const d of kids(defs, 'BPMNDiagram'))
      for (const pl of kids(d, 'BPMNPlane'))
        diagramShapes += kids(pl, 'BPMNShape').length + kids(pl, 'BPMNEdge').length;
  }

  const elements = Object.fromEntries([...elementCounts].sort((a, c) => cmp(a[0], c[0])));
  return finishResult(
    b,
    report,
    { analyzed, unclassified },
    {
      processes,
      participants,
      lanes,
      sequenceFlows,
      messageFlows,
      elements,
      diagramShapes,
    },
    { processes, lanes },
    truncated,
  );
}

function processProcessIds(defs: unknown): string[] {
  const out: string[] = [];
  for (const p of kids(defs, 'process')) {
    const id = attr(p, 'id');
    if (id) out.push(id);
  }
  return out;
}
