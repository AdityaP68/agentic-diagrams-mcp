// Guide texts (contract: docs/knowledge/spec/guide-and-validate-text.md rules 1, 4, 5; T21, T22): G1-G5 sit exactly
// once, byte for byte, where the rules say; the er-diagram catalog answer routes to the dress format.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { callTool, startServer, type Server } from '../helpers/draw.ts';
import {
  G1,
  G2,
  G3,
  G4,
  G5,
  G6,
  SYNTAX,
  okContent,
  read,
  specBlocks,
} from '../helpers/guide-and-validate-text.ts';

const guide = (name: string): string => read(`${SYNTAX}/${name}.md`);
const lines = (md: string): string[] => md.split('\n');
const count = (hay: string, needle: string): number => hay.split(needle).length - 1;

/** The lines of the `## <name>` section (up to the next `## ` heading). */
function section(md: string, name: string): string[] {
  const ls = lines(md);
  const start = ls.findIndex((l) => l === `## ${name}`);
  expect(start, `## ${name}`).toBeGreaterThanOrEqual(0);
  const rest = ls.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return end < 0 ? rest : rest.slice(0, end);
}

describe('the exact texts are the spec blocks', () => {
  it('G1-G6 here equal the six fenced text blocks of the spec, in order', () => {
    expect(specBlocks()).toEqual([G1, G2, G3, G4, G5, G6]);
  });
  it('no exact text holds a line break', () => {
    for (const g of [G1, G2, G3, G4, G5, G6]) expect(g).not.toMatch(/[\r\n]/);
  });
});

describe('rule 1: process.md column order and the Layout sentence (T21)', () => {
  const md = guide('process');
  it('G1 is present exactly once, as its own line', () => {
    expect(count(md, G1)).toBe(1);
    expect(lines(md)).toContain(G1);
  });
  it('G1 is the bullet directly after the `- Flow:` bullet', () => {
    const ls = lines(md);
    const flow = ls.findIndex((l) => l.startsWith('- Flow:'));
    expect(flow).toBeGreaterThanOrEqual(0);
    expect(ls[flow + 1]).toBe(G1);
  });
  it('G2 is present exactly once, appended to the `## Layout` paragraph after one space', () => {
    expect(count(md, G2)).toBe(1);
    const para = section(md, 'Layout').filter((l) => l.trim() !== '');
    expect(para).toHaveLength(1);
    expect(para[0]!.endsWith(` ${G2}`)).toBe(true);
    expect(para[0]!.startsWith('`layout:')).toBe(true);
    // the sentence before it is kept and ends a sentence
    expect(para[0]!.slice(0, -G2.length - 1)).toMatch(/\.$/);
  });
});

describe('rule 4: the panel sentence in all three guides (T21)', () => {
  for (const name of ['process', 'sequence', 'comparison-matrix'])
    it(`${name}.md: G3 once, a bullet of the Panels section after its \`- Colours:\` bullet`, () => {
      const md = guide(name);
      expect(count(md, G3)).toBe(1);
      const panels = section(md, 'Panels');
      const colours = panels.findIndex((l) => l.startsWith('- Colours:'));
      const at = panels.indexOf(G3);
      expect(colours).toBeGreaterThanOrEqual(0);
      expect(at).toBeGreaterThan(colours);
      // C8: the next bullet after the Colours bullet
      expect(at).toBe(colours + 1);
    });

  it('comparison-matrix.md: G4 once, appended to the `- `pairs`:` bullet after one space', () => {
    const md = guide('comparison-matrix');
    expect(count(md, G4)).toBe(1);
    const pairs = lines(md).filter((l) => l.startsWith('- `pairs`:'));
    expect(pairs).toHaveLength(1);
    expect(pairs[0]!.endsWith(` ${G4}`)).toBe(true);
    expect(pairs[0]!.slice(0, -G4.length - 1)).toMatch(/\.$/);
  });

  it('G1, G2, G4 and G5 appear in no other guide than the one named', () => {
    for (const name of ['sequence', 'comparison-matrix', 'analyzers', 'graph-ir'])
      expect(count(guide(name), G1) + count(guide(name), G2), name).toBe(0);
    for (const name of ['process', 'sequence', 'analyzers'])
      expect(count(guide(name), G4), name).toBe(0);
    for (const name of ['process', 'sequence', 'comparison-matrix', 'graph-ir'])
      expect(count(guide(name), G5), name).toBe(0);
  });
});

describe('rule 5: analyzers.md routes to the dress format (T21)', () => {
  const md = guide('analyzers');
  it('G5 is present exactly once, as a paragraph of its own', () => {
    expect(count(md, G5)).toBe(1);
    const ls = lines(md);
    const at = ls.indexOf(G5);
    expect(at).toBeGreaterThan(0);
    expect(ls[at - 1]).toBe('');
    expect(ls[at + 1]).toBe('');
  });
  it('G5 is the paragraph before the `Reading results:` paragraph', () => {
    const ls = lines(md);
    const at = ls.indexOf(G5);
    const next = ls.slice(at + 1).find((l) => l.trim() !== '');
    expect(next?.startsWith('Reading results:')).toBe(true);
  });
  it('no json fence in analyzers.md (no example for its types)', () => {
    expect(md).not.toContain('```json');
  });
  it('the graph guide paragraph G5 names exists', () => {
    expect(guide('graph-ir')).toContain('Dressing a saved analyzer IR');
  });
});

describe('rule 5.1, 5.2: diagram_catalog over the protocol (T22)', () => {
  let server: Server;
  beforeAll(async () => {
    server = await startServer();
  }, 60_000);
  afterAll(async () => server?.close());

  it('er-diagram: guide analyzers, markdown names dress and component-diagram, no example', async () => {
    const sc = okContent(await callTool(server, 'diagram_catalog', { type: 'er-diagram' }));
    expect(sc.guide).toBe('analyzers');
    expect(typeof sc.markdown).toBe('string');
    expect(sc.markdown).toContain('dress');
    expect(sc.markdown).toContain('component-diagram');
    expect(sc.markdown).toContain(G5);
    expect(Object.hasOwn(sc, 'example')).toBe(false);
  }, 60_000);

  it('component-diagram markdown still holds the paragraph G5 points to', async () => {
    const sc = okContent(await callTool(server, 'diagram_catalog', { type: 'component-diagram' }));
    expect(sc.markdown).toContain('Dressing a saved analyzer IR');
  }, 60_000);

  it('process, sequence and comparison-matrix answers carry the new guide texts', async () => {
    const want: [string, string[]][] = [
      ['process', [G1, G3]],
      ['sequence', [G3]],
      ['comparison-matrix', [G3, G4]],
    ];
    for (const [type, texts] of want) {
      const sc = okContent(await callTool(server, 'diagram_catalog', { type }));
      for (const g of texts) expect(sc.markdown, type).toContain(g);
    }
    const proc = okContent(await callTool(server, 'diagram_catalog', { type: 'process' }));
    expect(proc.markdown).toContain(G2);
  }, 60_000);
});
