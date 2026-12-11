/* eslint-disable @typescript-eslint/no-explicit-any */
// Finding paths on a wrapped picture (contract: docs/knowledge/spec/png-scale.md section 3.6): today's mapping is
// unchanged for band-0 rows, node boxes and first segments; band rows map to their lane label, link boxes and second
// segments to their flow, anything else (spacer rows, out-of-range indexes) to (root). Nothing is dropped.
import { describe, expect, it } from 'vitest';
import { loadLower, loadMap } from '../helpers/process.ts';
import { disputeWrap, parsedSpec, withoutLayout } from '../helpers/png-scale.ts';

const finding = (path: string): any => ({
  code: 'canvas-text-clipped',
  severity: 'warn',
  path,
  hint: 'fixed hint',
});

async function mappers(raw: any): Promise<{
  wrapped: (p: string[]) => string[];
  base: (p: string[]) => string[];
  lw: any;
  lb: any;
  spec: any;
}> {
  const lowerProcess = await loadLower();
  const map = await loadMap();
  const spec = await parsedSpec(raw);
  const baseSpec = await parsedSpec(withoutLayout(raw));
  const lw = lowerProcess(spec);
  const lb = lowerProcess(baseSpec);
  const run = (lowered: any, s: any) => (paths: string[]) => {
    const out = map(paths.map(finding), lowered, s);
    expect(out).toHaveLength(paths.length);
    return out.map((f: any) => f.path);
  };
  return { wrapped: run(lw, spec), base: run(lb, baseSpec), lw, lb, spec };
}

// dispute-wrap: 6 lanes, 2 bands (rows 0-5, gap-1 at 6, rows 7-12), 33 node boxes then x15-out, x15-in, x16-out,
// x16-in, 38 flows then f15-in (edges[38]) and f16-in (edges[39]).
describe('dispute-wrap', () => {
  it('today’s paths map as without layout', async () => {
    const m = await mappers(disputeWrap());
    const nodeBoxes = m.lb.canvas.boxes.length;
    expect(nodeBoxes).toBe(33);
    const paths: string[] = ['title', 'takeaway', 'edges', 'legend[0].label', 'columns[1].label'];
    for (let i = 0; i < 6; i++) paths.push(`rows[${i}].label`);
    for (let j = 0; j < nodeBoxes; j++)
      paths.push(`boxes[${j}]`, `boxes[${j}].label`, `boxes[${j}].body`);
    for (let k = 0; k < 38; k++) paths.push(`edges[${k}]`, `edges[${k}].label`);
    expect(m.wrapped(paths)).toEqual(m.base(paths));
  });

  it('band-1 rows map to their lane label; the spacer row to (root)', async () => {
    const m = await mappers(disputeWrap());
    expect(
      m.wrapped(['rows[7].label', 'rows[8].label', 'rows[12].label', 'rows[6].label', 'rows[6]']),
    ).toEqual(['lanes[0].label', 'lanes[1].label', 'lanes[5].label', '(root)', '(root)']);
  });

  it('link boxes, their label and body map to their flow', async () => {
    const m = await mappers(disputeWrap());
    expect(
      m.wrapped(['boxes[33]', 'boxes[33].label', 'boxes[34].body', 'boxes[35]', 'boxes[36].label']),
    ).toEqual(['flows[15]', 'flows[15]', 'flows[15]', 'flows[16]', 'flows[16]']);
  });

  it('second segments and their label map to their flow; first segments keep today’s mapping', async () => {
    const m = await mappers(disputeWrap());
    expect(m.wrapped(['edges[38]', 'edges[38].label', 'edges[39]', 'edges[39].label'])).toEqual([
      'flows[15]',
      'flows[15]',
      'flows[16]',
      'flows[16]',
    ]);
    expect(m.wrapped(['edges[16]', 'edges[16].label'])).toEqual(['flows[16]', 'flows[16].label']);
    // flow 15 leaves a boundary event: its label maps to the event's label as today
    expect(m.wrapped(['edges[15].label'])).toEqual(m.base(['edges[15].label']));
  });

  it('anything else maps to (root) and nothing is dropped', async () => {
    const m = await mappers(disputeWrap());
    expect(
      m.wrapped([
        'boxes[37]',
        'boxes[999].label',
        'edges[40]',
        'edges[999].label',
        'rows[13].label',
        'zones[0].label',
      ]),
    ).toEqual(Array(6).fill('(root)'));
  });

  it('related paths are mapped by the same rules', async () => {
    const lowerProcess = await loadLower();
    const map = await loadMap();
    const spec = await parsedSpec(disputeWrap());
    const out = map(
      [{ ...finding('edges[38]'), related: ['boxes[35]', 'rows[9].label'] }],
      lowerProcess(spec),
      spec,
    );
    expect(out).toHaveLength(1);
    expect(out[0].path).toBe('flows[15]');
    expect(out[0].related).toEqual(['flows[16]', 'lanes[2].label']);
  });
});
