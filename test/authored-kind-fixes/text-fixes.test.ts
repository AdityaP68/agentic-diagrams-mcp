// Text fixes (spec section 5): V1 validate_diagram without `source` names the field; V2 the syntax guides name
// `source`, teach `legendLabels`, the alert colour, the sequence legend rule and the new lifecycle fields.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { repo } from '../helpers/authored-kind-fixes.ts';
import { callTool, errorOf, small, startServer, type Server } from '../helpers/draw.ts';
import { base } from '../helpers/lifecycle.ts';

let s: Server;
beforeAll(async () => {
  s = await startServer();
}, 60_000);
afterAll(async () => s?.close());

const KINDS = ['graph', 'lifecycle', 'process', 'comparison-matrix', 'sequence', 'canvas'];

describe('V1: validate_diagram without source (tool definition unchanged; parked/authored-kind-fixes-decisions.md)', () => {
  // The structured INVALID_INPUT at `source` needs `source` to become optional in the tool definition: a tool-surface
  // change, which waits for the owner. Until then the definition keeps `source` required and the SDK refusal names it.
  const refusal = async (args: Record<string, unknown>): Promise<string> => {
    try {
      const r = await callTool(s, 'validate_diagram', args);
      expect(r.isError, JSON.stringify(r).slice(0, 300)).toBe(true);
      return JSON.stringify(r.content ?? r);
    } catch (e) {
      return String((e as Error).message);
    }
  };
  it('the tool definition still requires kind and source', async () => {
    const { tools } = await s.client.listTools();
    const t = tools.find((x: { name: string }) => x.name === 'validate_diagram');
    expect([...(t?.inputSchema.required ?? [])].sort()).toEqual(['kind', 'source']);
  });
  for (const kind of KINDS)
    it(`${kind}: a call without source is refused and the refusal names source`, async () => {
      expect(await refusal({ kind })).toMatch(/\bsource\b/);
    });

  it('a call that sends the document as `spec` (the render_diagram name) is refused the same way', async () => {
    expect(await refusal({ kind: 'lifecycle', spec: base() })).toMatch(/\bsource\b/);
  });

  it('a present source behaves as today (control)', async () => {
    const a = await callTool(s, 'validate_diagram', { kind: 'lifecycle', source: base() });
    expect(a.isError, JSON.stringify(a.structuredContent).slice(0, 300)).toBeFalsy();
    expect(a.structuredContent.valid).toBe(true);
    const g = await callTool(s, 'validate_diagram', { kind: 'graph', source: small() });
    expect(g.isError, JSON.stringify(g.structuredContent).slice(0, 300)).toBeFalsy();
    const bad = await callTool(s, 'validate_diagram', {
      kind: 'lifecycle',
      source: { ...base(), initial: 'nowhere' },
    });
    expect(errorOf(bad).path).toBe('initial');
  });
});

const guide = (name: string): string =>
  readFileSync(join(repo, 'docs/knowledge/syntax', `${name}.md`), 'utf8');

describe('V2: the syntax guides', () => {
  for (const name of ['canvas', 'comparison-matrix', 'lifecycle', 'process', 'sequence'])
    it(`${name} names source where it mentions validate_diagram`, () => {
      const text = guide(name);
      expect(text).toContain('`validate_diagram` with the same `kind` and the spec as `source`');
    });

  it('graph-ir documents legendLabels, the alert colour of highlight and a thick main path', () => {
    const text = guide('graph-ir');
    expect(text).toContain('legendLabels');
    expect(text).toMatch(/emphasis: "highlight"/);
    expect(text).toMatch(/alert colou?r/);
    expect(text).toContain('style: "thick"');
  });

  it('sequence says a legend entry draws only the fields it has', () => {
    expect(guide('sequence')).toMatch(/draws only the fields it has/);
  });

  it('lifecycle documents tone, happy, notes and legend', () => {
    const text = guide('lifecycle');
    for (const field of ['tone', 'happy', 'notes', 'legend'])
      expect(text, field).toMatch(new RegExp('`' + field + '`'));
  });
});
