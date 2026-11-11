// The collapse attempts and the time limit of one readable render (prepareReadable): the readable pass and the cap loop
// together make at most 32 collapses, ids that collapse keeps as they are (unresolved:, ext:) are not folders to try,
// and the deadline is checked again before cycle highlighting.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiagramError } from '../../src/errors.ts';
import { GraphSchema, type Graph } from '../../src/ir/schema.ts';

const spy = vi.hoisted(() => ({ calls: 0, after: undefined as undefined | (() => void) }));
vi.mock('../../src/graph/transform.ts', async (original) => {
  const m = await original<typeof import('../../src/graph/transform.ts')>();
  return {
    ...m,
    collapse: (...a: Parameters<typeof m.collapse>) => {
      spy.calls++;
      const r = m.collapse(...a);
      spy.after?.();
      return r;
    },
  };
});
const { prepareReadable } = await import('../../src/graph/render.ts');

const FAR = Date.now() + 3_600_000;
const base = { by: 'path', tool: 'imports', rootName: 'p', highlightCycles: true } as const;
const mk = (
  ids: string[],
  edges: [string, string][],
  extra: Record<string, unknown>[] = [],
): Graph =>
  GraphSchema.parse({
    version: 1,
    directed: true,
    nodes: [...ids.map((id) => ({ id, label: id, kind: 'file' })), ...extra],
    edges: edges.map(([source, target]) => ({ source, target, kind: 'import' })),
    groups: [],
    meta: {},
  });
const complete = (ids: string[]): [string, string][] =>
  ids.flatMap((a) => ids.filter((b) => b !== a).map((b): [string, string] => [a, b]));

afterEach(() => {
  spy.calls = 0;
  spy.after = undefined;
  vi.restoreAllMocks();
});

describe('collapse attempts per render', () => {
  it('at most 32 in all, over 2,000 lines at 32 folder levels', () => {
    // 55 chains of 32 folders with two files at the end: every depth gives 55 boxes and 2,970 lines, so the readable
    // pass takes depth 32 at once and the cap loop tries every other depth and finds none that fits
    const tops = Array.from({ length: 55 }, (_, i) => `t${i}`);
    const deep = Array.from({ length: 31 }, (_, k) => `s${k}`).join('/');
    const ids = tops.flatMap((t) => [`${t}/${deep}/a.ts`, `${t}/${deep}/b.ts`]);
    const edges = complete(tops.map((t) => `${t}/${deep}/a.ts`));
    const p = prepareReadable(mk(ids, edges), { ...base, capLoop: true, deadline: FAR });
    expect(p.readable.collapsed).toBeDefined();
    expect(spy.calls).toBeGreaterThan(1);
    expect(spy.calls).toBeLessThanOrEqual(32);
  });

  it('ids that collapse keeps as they are are no folders: one attempt, not five', () => {
    const files = Array.from({ length: 50 }, (_, i) => `a/f${i}.ts`);
    const g = mk(files, complete(files), [
      { id: 'unresolved:x/y/z/w/v/u', label: 'u', kind: 'unresolved', unresolved: true },
      { id: 'ext:p/q/r/s/t', label: 't', kind: 'package' },
    ]);
    const p = prepareReadable(g, { ...base, capLoop: true, deadline: FAR });
    expect(spy.calls).toBe(1);
    expect(p.readable.collapsed).toMatchObject({ depth: 1, boxes: 1, kept: 2 });
  });
});

describe('deadline', () => {
  it('is checked again before cycle highlighting: TIMEOUT, as in the readable pass', () => {
    let now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    spy.after = () => {
      now = 3_000;
    };
    const ids = Array.from({ length: 70 }, (_, i) => `d${i % 7}/f${i}.ts`);
    const g = mk(ids, complete(ids.slice(0, 7)));
    let err: unknown;
    try {
      prepareReadable(g, { ...base, capLoop: true, deadline: 2_000 });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(DiagramError);
    expect((err as DiagramError).code).toBe('TIMEOUT');
    expect(spy.calls).toBe(1);
  });
});
