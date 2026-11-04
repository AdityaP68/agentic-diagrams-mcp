// M10: label each call against the expected-tool table (docs/plans/docs-site.md 5.1). Rules, in order, per agent (role).
import { codeUnit } from './read.ts';
import { copySidecar, getSidecar } from './sidecar.ts';
import type { Label, TraceCall } from './types.ts';

export interface LabelContext {
  /** Paths whose facts the facts file already holds: a Read of one is avoidable. */
  factsPaths?: string[];
  /** Diagram kinds whose format the skill already gives: diagram_catalog for one is wrong. */
  knownKinds?: string[];
}

/** Tool name without the mcp__server__ prefix. */
export const baseName = (tool: string): string =>
  tool.startsWith('mcp__') ? tool.slice(tool.lastIndexOf('__') + 2) : tool;

const STRUCTURE_MCP = /^analyze_|^(transform|query)_graph$/;
/** How many calls ahead a validate_diagram looks for the render it belongs to. */
const VALIDATE_WINDOW = 5;
/** The fifth structure-hunting call in a row is the first one labelled wrong. */
const STRUCTURE_RUN = 5;

interface AgentState {
  run: number;
  read: Set<string>;
  seen: Set<string>;
}

export function labelCalls(calls: TraceCall[], ctx: LabelContext = {}): TraceCall[] {
  const facts = new Set(ctx.factsPaths ?? []);
  const kinds = new Set(ctx.knownKinds ?? []);
  const agents = new Map<string, AgentState>();
  const out: TraceCall[] = calls.map((c) => {
    const n = { ...c };
    copySidecar(c, n);
    return n;
  });
  for (let i = 0; i < out.length; i++) {
    const c = out[i]!;
    let a = agents.get(c.role);
    if (!a) {
      a = { run: 0, read: new Set(), seen: new Set() };
      agents.set(c.role, a);
    }
    c.label = decide(out, i, a, facts, kinds);
  }
  return out;
}

function decide(
  all: TraceCall[],
  i: number,
  a: AgentState,
  facts: Set<string>,
  kinds: Set<string>,
): Label {
  const c = all[i]!;
  const side = getSidecar(c);
  const name = baseName(c.tool);
  const key = `${c.tool}|${c.argHash}`;
  const repeat = a.seen.has(key);
  a.seen.add(key);

  if (c.tool.startsWith('mcp__')) {
    if (STRUCTURE_MCP.test(name)) a.run = 0;
    if (name === 'diagram_catalog')
      return side.kind !== undefined && kinds.has(side.kind) ? 'wrong' : 'right';
    if (name === 'validate_diagram' && side.src !== undefined) {
      for (let j = i + 1; j < all.length && j <= i + VALIDATE_WINDOW; j++) {
        const r = all[j]!;
        if (r.role !== c.role || baseName(r.tool) !== 'render_diagram') continue;
        if (getSidecar(r).src === side.src && r.error === null) return 'avoidable';
        break;
      }
      return 'right';
    }
    return repeat ? 'avoidable' : 'right';
  }

  switch (c.tool) {
    case 'Read': {
      const p = c.target;
      if (p === null) return 'right';
      if (facts.has(p)) return 'avoidable';
      if (a.read.has(p)) return 'avoidable';
      a.read.add(p);
      return 'right';
    }
    case 'Edit':
    case 'Write':
    case 'NotebookEdit':
      if (c.target !== null) a.read.delete(c.target);
      return 'right';
    case 'Grep':
    case 'Glob':
      a.run++;
      if (a.run >= STRUCTURE_RUN) return 'wrong';
      return repeat ? 'avoidable' : 'unplaced';
    case 'Bash':
      if (side.bashStructure) {
        a.run++;
        if (a.run >= STRUCTURE_RUN) return 'wrong';
        return 'unplaced';
      }
      return 'right';
    default:
      return 'right';
  }
}

export { codeUnit };
