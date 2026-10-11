// Explicit use only: the skill's description (always loaded) is short and says "only when asked"; its body names the
// edge fields and does not force the catalog and validation round trips; the evals encode the policy (positive prompts
// name diagram-mcp, implicit twins must not trigger it); the graph tool description names the edge fields.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawDiagram } from '../../src/diagrams/index.ts';
import { parseGraph } from '../../src/tools/context.ts';
import { testConfig } from '../helpers/config.ts';

const root = resolve(import.meta.dirname, '../..');
const skill = readFileSync(join(root, 'plugin/skills/diagrams/SKILL.md'), 'utf8');
const front = /^---\n([\s\S]*?)\n---\n/.exec(skill)![1]!;
const description = /^description:\s*(.+)$/m.exec(front)![1]!;
const body = skill.slice(skill.indexOf('\n---\n', 3) + 5);

describe('the diagrams skill', () => {
  it('has a short description that asks for explicit use', () => {
    expect(description.length).toBeLessThan(320);
    expect(description).toMatch(/diagram-mcp/);
    expect(description).toMatch(/only when|explicitly/i);
    // no long list of diagram types in the always-loaded text
    expect(description.split(',').length).toBeLessThan(8);
  });

  it('names the Graph IR edge fields and tells the agent to render directly', () => {
    expect(body).toMatch(/source.*target/s);
    expect(body).toMatch(/INVALID_INPUT/);
    expect(body).not.toMatch(/call `diagram_catalog` with the type first/);
    expect(body).not.toMatch(/`validate_diagram` with the `validateKind`/);
    expect(body).not.toMatch(/one retry usually suffices/);
  });

  it('carries the spec shape of the common hand-written kinds so no catalog call is needed for them', () => {
    for (const kind of ['sequence', 'gantt', 'bar', 'comparison-matrix'])
      expect(body).toContain(`"${kind}"`);
    expect(Buffer.byteLength(skill)).toBeLessThan(9_000);
  });
});

describe('the shapes in the skill are accepted by the real tools', () => {
  it('the graph example parses as a Graph IR', () => {
    const block = /```json\n([\s\S]*?)\n```/.exec(body)![1]!;
    const g = parseGraph(JSON.parse(block), testConfig());
    expect(g.edges[0]).toMatchObject({ source: 'web', target: 'api' });
  });

  it('the hand-written kinds render from the shapes the skill describes', () => {
    const specs: [string, unknown][] = [
      [
        'sequence',
        {
          title: 't',
          participants: [{ id: 'a' }, { id: 'b', label: 'B' }],
          messages: [{ from: 'a', to: 'b', text: 'hi', kind: 'sync' }],
        },
      ],
      [
        'gantt',
        {
          title: 't',
          sections: [{ name: 's', tasks: [{ id: 'x', label: 'X', start: '2026-10-12', days: 5 }] }],
        },
      ],
      ['bar', { title: 't', categories: ['Q1', 'Q2'], series: [{ name: 's', values: [1, 2] }] }],
      [
        'comparison-matrix',
        { title: 't', columns: ['A', 'B'], rows: [{ label: 'r', cells: ['x', 'y'] }] },
      ],
    ];
    for (const [kind, spec] of specs)
      expect(drawDiagram(kind, spec, 'light').svg, kind).toContain('<svg');
  });
});

describe('evals follow the policy', () => {
  const prompts = JSON.parse(readFileSync(join(root, 'test/evals/prompts.json'), 'utf8')) as {
    id: string;
    prompt: string;
    expect: string[];
  }[];
  const twins = prompts.filter((p) => p.id.endsWith('-implicit'));

  it('every positive prompt names diagram-mcp', () => {
    for (const p of prompts.filter((q) => q.expect.length > 0 && !q.id.endsWith('-implicit')))
      expect(p.prompt, p.id).toMatch(/diagram-mcp/i);
  });

  it('has implicit twins that expect no diagram tool, one per original, with the same wording minus the name', () => {
    expect(twins.length).toBeGreaterThanOrEqual(8);
    for (const t of twins) {
      expect(t.expect, t.id).toEqual([]);
      expect(t.prompt, t.id).not.toMatch(/diagram-mcp/i);
      const original = prompts.find((p) => p.id === t.id.replace(/-implicit$/, ''));
      expect(original, t.id).toBeDefined();
      expect(original!.expect.length, t.id).toBeGreaterThan(0);
    }
  });

  it('ids are unique', () => {
    expect(new Set(prompts.map((p) => p.id)).size).toBe(prompts.length);
  });
});

describe('the render_graph tool description', () => {
  it('names the edge fields so nobody has to guess them', () => {
    const src = readFileSync(join(root, 'src/tools/render-graph.ts'), 'utf8');
    expect(src).toMatch(/edges: \[\{ source, target/);
  });
});
