// Goldens (one per catalog id) and validator verdicts for the Mermaid text export.
import { describe, expect, it } from 'vitest';
import { MERMAID_TYPES, exportMermaid } from '../../src/mermaid/index.ts';
import { SUPPORTED } from '../../src/catalog-status/index.ts';
import { CATALOG } from '../../src/catalog.ts';
import { expectGolden } from '../helpers/golden.ts';
import { config } from '../helpers/m8-config.ts';
import { FIXTURES } from '../helpers/m8-fixtures.ts';

const run = (type: (typeof MERMAID_TYPES)[number]) =>
  exportMermaid({ type, spec: FIXTURES[type].spec, direction: FIXTURES[type].direction, config });

describe('m8 goldens', () => {
  it.each(MERMAID_TYPES)('%s', (type) => {
    const r = run(type);
    expect(r.validate).toMatchObject({ ok: true, issues: [] });
    expect(r.text.endsWith('\n')).toBe(true);
    expect(r.text.endsWith('\n\n')).toBe(false);
    expectGolden(`m8.${type}.mmd`, r.text);
  });

  it('every golden is deterministic: three runs give identical text and hash', () => {
    for (const type of MERMAID_TYPES) {
      const [a, b, c] = [run(type), run(type), run(type)];
      expect(b.text).toBe(a.text);
      expect(c.text).toBe(a.text);
      expect(c.hash).toBe(a.hash);
      expect(c.warnings).toEqual(a.warnings);
    }
  });

  it('claims exactly the catalog ids whose engines include M and that it implements', () => {
    const mIds = CATALOG.filter((c) => c.engines.includes('M')).map((c) => c.id);
    for (const id of MERMAID_TYPES) {
      expect(mIds).toContain(id);
      expect(SUPPORTED.has(id)).toBe(true);
    }
    expect([...MERMAID_TYPES].sort()).toEqual([...mIds].sort());
  });

  it('hash covers type and text: different specs give different hashes', () => {
    const hashes = new Set(MERMAID_TYPES.map((t) => run(t).hash));
    expect(hashes.size).toBe(MERMAID_TYPES.length);
  });
});
