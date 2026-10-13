// The catalog is honest: every supported row names a tool that exists, a syntax guide that exists and evidence
// files that exist; every other row says why; the generated matrix is current (brief section 9.7).
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../../src/catalog.ts';
import { renderMatrix } from '../../scripts/catalog-matrix-lib.ts';
import { PLANNED, SUPPORT } from '../../src/catalog-tools.ts';
import { registerAll } from '../../src/tools/index.ts';

const root = resolve(import.meta.dirname, '../..');

function toolNames(): Set<string> {
  const names = new Set<string>();
  const fake = {
    registerTool: (name: string) => {
      names.add(name);
    },
  };
  registerAll({ server: fake, config: {}, sandbox: {} } as never);
  return names;
}

const norm = (s: string): string =>
  s
    .replace(/-{3,}/g, '---')
    .replace(/[ \t]+/g, ' ')
    .replace(/ ?\| ?/g, '|')
    .trim();

describe('catalog rows', () => {
  const tools = toolNames();
  it('has no id twice, and every row is either supported with proof or planned with a reason', () => {
    const ids = CATALOG.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of CATALOG) {
      const s = SUPPORT[c.id];
      const p = PLANNED[c.id];
      if (c.status === 'supported') {
        expect(s, `${c.id} is supported but has no tool mapping`).toBeDefined();
        expect(p, `${c.id} is both supported and planned`).toBeUndefined();
      } else {
        expect(p, `${c.id} is planned but has no reason`).toBeDefined();
        expect(p!.reason.length).toBeGreaterThan(5);
        expect(s, `${c.id} has a tool mapping but is not marked supported`).toBeUndefined();
      }
    }
    for (const id of [...Object.keys(SUPPORT), ...Object.keys(PLANNED)])
      expect(ids, `${id} is not a catalog id`).toContain(id);
  });

  it('names registered tools, existing syntax guides and existing evidence files', () => {
    for (const [id, s] of Object.entries(SUPPORT)) {
      expect(s.tools.length, id).toBeGreaterThan(0);
      for (const t of s.tools)
        expect(tools.has(t), `${id}: tool ${t} is not registered`).toBe(true);
      expect(
        existsSync(join(root, 'docs/knowledge/syntax', `${s.guide}.md`)),
        `${id}: guide ${s.guide}`,
      ).toBe(true);
      expect(s.evidence.length, id).toBeGreaterThan(0);
      for (const e of s.evidence)
        expect(existsSync(join(root, e)), `${id}: evidence ${e}`).toBe(true);
    }
  });

  it('evidence is about the type it backs: a per-type pattern must appear in an evidence file', () => {
    for (const [id, s] of Object.entries(SUPPORT)) {
      if (!s.proof) continue;
      const texts = s.evidence.map((e) => readFileSync(join(root, e), 'utf8'));
      expect(
        texts.some((t) => new RegExp(s.proof!, 'i').test(t)),
        `${id}: no evidence file mentions /${s.proof}/`,
      ).toBe(true);
    }
    // types drawn as plain boxes say so
    for (const id of ['flowchart', 'decision-tree', 'state-machine', 'c4-context', 'mind-map'])
      expect(SUPPORT[id]!.note, id).toMatch(/box/);
  });

  it('keeps charts and the other unimplemented types out of the supported set', () => {
    const planned = new Set(CATALOG.filter((c) => c.status === 'planned').map((c) => c.id));
    for (const id of ['react-component-tree', 'petri-net', 'funnel'])
      expect(planned.has(id), id).toBe(true);
    // v1.1: every chart type is drawn by render_diagram
    for (const c of CATALOG.filter((x) => x.category === 'chart')) {
      expect(c.status, c.id).toBe('supported');
      expect(SUPPORT[c.id]!.tools, c.id).toEqual(['render_diagram']);
    }
  });

  it('generated matrix file is current', () => {
    const file = readFileSync(join(root, 'docs/knowledge/diagram-catalog.md'), 'utf8');
    expect(norm(file)).toBe(norm(renderMatrix()));
  });
});
