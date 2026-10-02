import { describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';

const ok = (g: unknown) => GraphSchema.safeParse(g).success;
const base = { version: 1, nodes: [{ id: 'a' }] };

describe('IR hardening', () => {
  it('rejects unknown keys instead of silently stripping them (typos must be visible)', () => {
    expect(ok({ ...base, edgez: [] })).toBe(false);
    expect(ok({ version: 1, nodes: [{ id: 'a', groupId: 'g' }] })).toBe(false);
    expect(
      ok({ version: 1, nodes: [{ id: 'a' }], edges: [{ source: 'a', target: 'a', lable: 'x' }] }),
    ).toBe(false);
  });

  it('rejects reserved attribute names', () => {
    const attrs = JSON.parse('{"__proto__": "x"}');
    expect(ok({ version: 1, nodes: [{ id: 'a', attrs }] })).toBe(false);
    expect(ok({ version: 1, nodes: [{ id: 'a', attrs: { constructor: 1 } }] })).toBe(false);
    expect(ok({ version: 1, nodes: [{ id: 'a', attrs: { fine: 1 } }] })).toBe(true);
  });

  it('nodes and groups share one id namespace', () => {
    expect(ok({ version: 1, nodes: [{ id: 'a' }], groups: [{ id: 'a' }] })).toBe(false);
    expect(ok({ version: 1, nodes: [{ id: 'a' }], groups: [{ id: 'g' }] })).toBe(true);
  });

  it('detects group cycles of any length and flags only cyclic groups', () => {
    const groups = [
      { id: 'root' },
      { id: 'ok', parent: 'root' },
      { id: 'c1', parent: 'c3' },
      { id: 'c2', parent: 'c1' },
      { id: 'c3', parent: 'c2' },
      { id: 'tail', parent: 'c1' },
    ];
    const r = GraphSchema.safeParse({ ...base, groups });
    expect(r.success).toBe(false);
    if (!r.success) {
      const paths = r.error.issues.map((i) => i.path.join('.')).sort();
      expect(paths).toEqual(['groups.2.parent', 'groups.3.parent', 'groups.4.parent']);
    }
  });

  it('rejects (in linear time) a 20,000-deep group chain', () => {
    const groups = Array.from({ length: 20_000 }, (_, i) =>
      i === 0 ? { id: 'g0' } : { id: `g${i}`, parent: `g${i - 1}` },
    );
    const t0 = Date.now();
    expect(ok({ ...base, groups })).toBe(false);
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it('validates a 20,000-group cycle in linear time and reports it', () => {
    const groups = Array.from({ length: 20_000 }, (_, i) => ({
      id: `g${i}`,
      parent: `g${(i + 1) % 20_000}`,
    }));
    const t0 = Date.now();
    expect(ok({ ...base, groups })).toBe(false);
    expect(Date.now() - t0).toBeLessThan(2500);
  });

  it('limits group nesting depth to 32 and stays linear on deep chains', () => {
    const chain = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        i === 0 ? { id: 'g0' } : { id: `g${i}`, parent: `g${i - 1}` },
      );
    expect(ok({ ...base, groups: chain(32) })).toBe(true); // 32 levels allowed
    expect(ok({ ...base, groups: chain(33) })).toBe(false);
    const t0 = Date.now();
    expect(ok({ ...base, groups: chain(20_000) })).toBe(false);
    expect(Date.now() - t0).toBeLessThan(1500);
  });

  it('rejects control characters in ids', () => {
    expect(ok({ version: 1, nodes: [{ id: 'a\u0001' }] })).toBe(false);
  });
});
