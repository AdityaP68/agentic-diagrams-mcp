// The eval dataset is well formed: every expected tool exists, categories are covered, negatives are a quarter.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { registerAll } from '../../src/tools/index.ts';

const root = resolve(import.meta.dirname, '../..');
interface Prompt {
  id: string;
  category: string;
  prompt: string;
  expect: string[];
}
const prompts = JSON.parse(readFileSync(join(root, 'test/evals/prompts.json'), 'utf8')) as Prompt[];

describe('eval prompts', () => {
  const names = new Set<string>();
  registerAll({
    server: { registerTool: (n: string) => names.add(n) },
    config: {},
    sandbox: {},
  } as never);

  it('has 40 unique prompts (plus the implicit twins) with existing expected tools', () => {
    const originals = prompts.filter((p) => !p.id.endsWith('-implicit'));
    expect(originals.length).toBe(40);
    expect(new Set(prompts.map((p) => p.id)).size).toBe(prompts.length);
    expect(new Set(originals.map((p) => p.prompt)).size).toBe(40);
    for (const p of prompts)
      for (const t of p.expect) expect(names.has(t), `${p.id}: ${t}`).toBe(true);
  });

  it('covers every analyzer and authoring family, with about a quarter negatives', () => {
    const expected = new Set(prompts.flatMap((p) => p.expect));
    for (const t of [
      'analyze_imports',
      'analyze_calls',
      'analyze_types',
      'analyze_filesystem',
      'analyze_schema',
      'analyze_infra',
      'analyze_openapi',
      'analyze_bpmn',
      'analyze_git',
      'render_data_structure',
      'render_algorithm_trace',
      'render_diagram',
      'render_graph',
      'export_mermaid',
      'diagram_catalog',
    ])
      expect(expected.has(t), t).toBe(true);
    const neg = prompts.filter((p) => p.expect.length === 0);
    expect(neg.length).toBeGreaterThanOrEqual(10);
    expect(neg.every((p) => p.category === 'negative')).toBe(true);
  });
});
