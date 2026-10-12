// The final diagram of a run is the files of the server's LAST render or export call plus what the agent wrote by
// hand; earlier renders and saved analyzer graphs are not the delivered picture. SVG text for coverage is words only.
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDiagramFiles, scoreArtifacts } from '../../scripts/trial/artifacts.mjs';
import { collectArtifacts, finalDocs, svgWords } from '../../scripts/trial/lib.mjs';

const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'final-docs-')));
const ir = (edges: [string, string][]) =>
  JSON.stringify({
    version: 1,
    nodes: [...new Set(edges.flat())].map((id) => ({ id })),
    edges: edges.map(([source, target]) => ({ source, target })),
  });
const line = (tool: string, names: string[], ok = true) =>
  `${JSON.stringify({ v: 1, tool, ok, files: names.map((name) => ({ name })) })}\n`;

function run() {
  const base = tmp();
  const out = join(base, 'out');
  const day = join(out, '2026-10-12');
  mkdirSync(day, { recursive: true });
  const hand = join(base, 'trial-output');
  mkdirSync(hand);
  return { base, out, day, hand };
}

describe('finalDocs', () => {
  it('keeps only the files of the last render call, not the analyzer graph or an earlier render', () => {
    const { out, day } = run();
    writeFileSync(
      join(day, 'full-aaaaaaaaaaaa.json'),
      ir([
        ['a', 'b'],
        ['b', 'c'],
        ['c', 'd'],
      ]),
    );
    writeFileSync(join(day, 'view-bbbbbbbbbbbb.json'), ir([['a', 'b']]));
    writeFileSync(join(day, 'final-cccccccccccc.json'), ir([['b', 'c']]));
    writeFileSync(
      join(day, 'index.jsonl'),
      line('analyze_imports', ['full-aaaaaaaaaaaa.json']) +
        line('render_graph', ['view-bbbbbbbbbbbb.json']) +
        line('render_graph', ['final-cccccccccccc.json']),
    );
    const docs = collectArtifacts([out]).docs;
    expect(docs).toHaveLength(3);
    const final = finalDocs(docs, out);
    expect(final.map((d: { path: string }) => d.path.split('/').pop())).toEqual([
      'final-cccccccccccc.json',
    ]);
    const s = scoreArtifacts(['b->c'], parseDiagramFiles(final));
    expect(s).toMatchObject({ edgePrecision: 1, edgeRecall: 1, edgesFound: 1 });
  });

  it('a failed render does not count as the last; hand-written files are always kept', () => {
    const { out, day, hand } = run();
    writeFileSync(join(day, 'ok-aaaaaaaaaaaa.json'), ir([['a', 'b']]));
    writeFileSync(join(day, 'bad-bbbbbbbbbbbb.json'), ir([['x', 'y']]));
    writeFileSync(join(hand, 'mine.mmd'), 'flowchart LR\n  A --> B');
    writeFileSync(
      join(day, 'index.jsonl'),
      line('render_graph', ['ok-aaaaaaaaaaaa.json']) +
        line('render_graph', ['bad-bbbbbbbbbbbb.json'], false),
    );
    const final = finalDocs(collectArtifacts([out, hand]).docs, out);
    expect(final.map((d: { path: string }) => d.path.split('/').pop()).sort()).toEqual([
      'mine.mmd',
      'ok-aaaaaaaaaaaa.json',
    ]);
  });

  it('without a record (or without a server) every document stays', () => {
    const { out, day, hand } = run();
    writeFileSync(join(day, 'x-aaaaaaaaaaaa.json'), ir([['a', 'b']]));
    writeFileSync(join(hand, 'mine.mmd'), 'flowchart LR\n  A --> B');
    expect(finalDocs(collectArtifacts([out, hand]).docs, out)).toHaveLength(2);
    expect(finalDocs(collectArtifacts([hand]).docs, join(hand, 'nope'))).toHaveLength(1);
  });

  it('is deterministic: files are read in sorted order', () => {
    const { out, day } = run();
    for (const n of ['c', 'a', 'b']) writeFileSync(join(day, `${n}.json`), ir([[n, 'z']]));
    const paths = collectArtifacts([out]).docs.map((d: { path: string }) =>
      d.path.split('/').pop(),
    );
    expect(paths).toEqual(['a.json', 'b.json', 'c.json']);
  });
});

describe('svgWords', () => {
  it('keeps the words of an SVG and drops coordinates and styles', () => {
    const svg =
      '<svg viewBox="0 0 580 310"><path d="M 58 120 L 580 58"/><text x="58" y="120">Q1: 120</text><title>Q2 150</title></svg>';
    const w = svgWords(svg);
    expect(w).toContain('Q1: 120');
    expect(w).toContain('Q2 150');
    expect(w).not.toMatch(/580|viewBox/);
  });
});
