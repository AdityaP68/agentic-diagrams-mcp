// Mermaid text export: dispatch by catalog id, generate, validate structurally, never emit unvalidated output.
import { createHash } from 'node:crypto';
import type { z } from 'zod';
import type { Config } from '../config.ts';
import { DiagramError, invalidInput } from '../errors.ts';
import { inDrawMode } from '../ir/draw-mode.ts';
import { assertWithin } from '../sandbox.ts';
import { parseGraph } from '../tools/context.ts';
import {
  c4,
  classDiagram,
  flowchart,
  mindMap,
  stateMachine,
  type C4Level,
  type Direction,
  type Gen,
} from './graph-types.ts';
import {
  erDiagram,
  gantt,
  gitGraph,
  kanban,
  quadrantChart,
  sequence,
  timeline,
  userJourney,
  type Caps,
} from './native-types.ts';
import {
  ErSpec,
  GanttSpec,
  GitGraphSpec,
  JourneySpec,
  KanbanSpec,
  QuadrantSpec,
  RoadmapSpec,
  SequenceSpec,
  TimelineSpec,
} from './specs.ts';
import {
  EXPORT_VERSION,
  MAX_OUTPUT_BYTES,
  MERMAID_DEFAULT_EDGES,
  MERMAID_DEFAULT_TEXT,
  Warnings,
} from './text.ts';
import { validateMermaid, type Family, type Verdict } from './validate.ts';

export const MERMAID_TYPES = [
  'flowchart',
  'state-machine',
  'class-diagram',
  'er-diagram',
  'c4-context',
  'c4-container',
  'c4-component',
  'sequence',
  'gantt',
  'timeline',
  'roadmap',
  'kanban',
  'quadrant-chart',
  'user-journey',
  'mind-map',
  'git-graph',
] as const;
export type MermaidTypeId = (typeof MERMAID_TYPES)[number];

const GRAPH_TYPES = new Set<MermaidTypeId>([
  'flowchart',
  'state-machine',
  'class-diagram',
  'c4-context',
  'c4-container',
  'c4-component',
  'mind-map',
]);
const USES_DIRECTION = new Set<MermaidTypeId>(['flowchart', 'state-machine', 'class-diagram']);
const MAX_SPEC_NODES = 1_000_000;

export interface ExportRequest {
  type: MermaidTypeId;
  spec: unknown;
  direction?: Direction | undefined;
  config: Config;
}
export interface ExportResult {
  type: MermaidTypeId;
  family: Family;
  /** The Mermaid diagram keyword on the first line. */
  mermaidType: string;
  text: string;
  stats: Record<string, number>;
  warnings: string[];
  truncated: string[];
  validate: Verdict;
  hash: string;
}

/** Cheap iterative size check on raw JSON before any schema work (arrays and objects, not depth-recursive). */
function assertSpecBudget(spec: unknown): void {
  let seen = 0;
  const stack: unknown[] = [spec];
  while (stack.length) {
    const v = stack.pop();
    if (v === null || typeof v !== 'object') continue;
    if (++seen > MAX_SPEC_NODES)
      throw new DiagramError('LIMIT_EXCEEDED', `spec has more than ${MAX_SPEC_NODES} values`, {
        expected: `<= ${MAX_SPEC_NODES} values`,
        hint: 'split the diagram into several smaller ones',
      });
    for (const x of Array.isArray(v) ? v : Object.values(v)) stack.push(x);
  }
}

function parse<S extends z.ZodType>(schema: S, spec: unknown): z.infer<S> {
  const r = schema.safeParse(spec);
  if (!r.success) throw invalidInput(r.error, spec, 'spec', schema);
  return r.data;
}

const FAMILY: Record<Exclude<MermaidTypeId, 'roadmap'>, Family> = {
  flowchart: 'flowchart',
  'state-machine': 'state',
  'class-diagram': 'class',
  'er-diagram': 'er',
  'c4-context': 'c4Context',
  'c4-container': 'c4Container',
  'c4-component': 'c4Component',
  sequence: 'sequence',
  gantt: 'gantt',
  timeline: 'timeline',
  kanban: 'kanban',
  'quadrant-chart': 'quadrant',
  'user-journey': 'journey',
  'mind-map': 'mindmap',
  'git-graph': 'gitgraph',
};

export function exportMermaid(req: ExportRequest): ExportResult {
  const { type, config } = req;
  const w = new Warnings();
  assertSpecBudget(req.spec);
  const caps: Caps = { items: config.limits.maxNodes, relations: config.limits.maxEdges };
  const direction = req.direction ?? 'TB';
  if (req.direction !== undefined && !USES_DIRECTION.has(type))
    w.note(`direction is ignored for ${type}`);

  let family: Family;
  let gen: Gen;
  if (GRAPH_TYPES.has(type)) {
    const g = parseGraph(req.spec, config);
    if (inDrawMode(g))
      w.note('draw block ignored (export_mermaid does not draw titles, legends or line styles)');
    switch (type) {
      case 'flowchart':
        family = 'flowchart';
        gen = flowchart(g, { direction }, w);
        break;
      case 'state-machine':
        family = 'state';
        gen = stateMachine(g, { direction }, w);
        break;
      case 'class-diagram':
        family = 'class';
        gen = classDiagram(g, { direction }, w);
        break;
      case 'mind-map':
        family = 'mindmap';
        gen = mindMap(g, w);
        break;
      default: {
        const level: C4Level =
          type === 'c4-context'
            ? 'C4Context'
            : type === 'c4-container'
              ? 'C4Container'
              : 'C4Component';
        family = FAMILY[type as 'c4-context'];
        gen = c4(g, { level }, w);
      }
    }
  } else {
    let t: Exclude<MermaidTypeId, 'roadmap'>;
    if (type === 'roadmap') {
      const isGantt = typeof req.spec === 'object' && req.spec !== null && 'sections' in req.spec;
      const isTimeline = typeof req.spec === 'object' && req.spec !== null && 'events' in req.spec;
      if (!isGantt && !isTimeline) parse(RoadmapSpec, req.spec); // throws with details
      t = isGantt ? 'gantt' : 'timeline';
    } else t = type as Exclude<MermaidTypeId, 'roadmap'>;
    family = FAMILY[t];
    switch (t) {
      case 'sequence':
        gen = sequence(parse(SequenceSpec, req.spec), caps, w);
        break;
      case 'timeline':
        gen = timeline(parse(TimelineSpec, req.spec), caps, w);
        break;
      case 'gantt':
        gen = gantt(parse(GanttSpec, req.spec), caps, w);
        break;
      case 'er-diagram':
        gen = erDiagram(parse(ErSpec, req.spec), caps, w);
        break;
      case 'kanban':
        gen = kanban(parse(KanbanSpec, req.spec), caps, w);
        break;
      case 'quadrant-chart':
        gen = quadrantChart(parse(QuadrantSpec, req.spec), caps, w);
        break;
      case 'user-journey':
        gen = userJourney(parse(JourneySpec, req.spec), caps, w);
        break;
      default:
        gen = gitGraph(parse(GitGraphSpec, req.spec), caps, w);
    }
  }

  const text = `${gen.lines.join('\n')}\n`;
  assertWithin('output bytes', Buffer.byteLength(text), MAX_OUTPUT_BYTES);
  if (text.length > MERMAID_DEFAULT_TEXT)
    w.note(
      `output is ${text.length} characters; Mermaid's default maxTextSize is ${MERMAID_DEFAULT_TEXT}, so a renderer must raise it`,
    );
  const rel = gen.stats['edges'] ?? gen.stats['messages'] ?? gen.stats['relationships'] ?? 0;
  if (rel > MERMAID_DEFAULT_EDGES)
    w.note(
      `${rel} relations exceed Mermaid's default maxEdges (${MERMAID_DEFAULT_EDGES}); a renderer must raise it`,
    );

  const validate = validateMermaid(family, text);
  if (!validate.ok) {
    const first = validate.issues[0]!;
    process.stderr.write(
      `[diagram-mcp] export_mermaid(${type}) failed its own validator at line ${first.line}: ${first.message}\n`,
    );
    throw new DiagramError(
      'INTERNAL',
      'generated Mermaid failed structural validation; nothing written',
    );
  }
  const hash = createHash('sha256')
    .update(`${EXPORT_VERSION}\0${type}\0${text}`)
    .digest('hex')
    .slice(0, 12);
  return {
    type,
    family,
    mermaidType: gen.lines[0]!.split(' ')[0]!,
    text,
    stats: gen.stats,
    warnings: w.list(),
    truncated: [...w.truncated].sort(),
    validate,
    hash,
  };
}
