/* eslint-disable @typescript-eslint/no-explicit-any */
// mapCanvasFindings (spec section 5), pure: canvas paths and related paths become process paths, codes, severities and
// hints stay, nothing is dropped, and anything unmapped goes to (root).
import { describe, expect, it } from 'vitest';
import {
  N,
  PURCHASE_BOX_NODE,
  loadLower,
  loadMap,
  parsed,
  purchase,
  withCooling,
} from '../helpers/process.ts';

const finding = (path: string, extra: Record<string, unknown> = {}): any => ({
  code: 'canvas-text-clipped',
  severity: 'warn',
  path,
  hint: 'fixed hint',
  ...extra,
});

async function mapper(raw: unknown): Promise<(findings: any[]) => any[]> {
  const lowerProcess = await loadLower();
  const map = await loadMap();
  const spec = await parsed(raw);
  const lowered = lowerProcess(spec);
  return (findings) => map(findings, lowered, spec);
}
async function mapped(raw: unknown, path: string): Promise<string> {
  const out = (await mapper(raw))([finding(path)]);
  expect(out).toHaveLength(1);
  return out[0].path;
}

const box = (node: number): number => PURCHASE_BOX_NODE.indexOf(node);

describe('box paths', () => {
  const cases: [string, string][] = [
    ['boxes[0]', 'nodes[0]'],
    [`boxes[${box(N.remind)}]`, 'nodes[4]'],
    [`boxes[${box(N.failed)}]`, 'nodes[11]'],
    [`boxes[${box(N.submit)}].label`, 'nodes[1].label'],
    [`boxes[${box(N.submit)}].body`, 'nodes[1].sla'],
    [`boxes[${box(N.ok)}].label`, 'nodes[5].question'],
    [`boxes[${box(N.ok)}]`, 'nodes[5]'],
  ];
  for (const [from, to] of cases)
    it(`${from} -> ${to}`, async () => {
      expect(await mapped(purchase(), from)).toBe(to);
    });

  it('the label of an xor without a question stays the label', async () => {
    const s = purchase();
    delete s.nodes[N.ok].question;
    expect(await mapped(s, `boxes[${box(N.ok)}].label`)).toBe('nodes[5].label');
  });

  it('the body of an unattached timer is its after', async () => {
    // box order: the cooling timer is the last non-boundary node (node 12, box 10)
    expect(await mapped(withCooling(), 'boxes[10].body')).toBe('nodes[12].after');
  });
});

describe('edge, lane and graph paths', () => {
  const cases: [string, string][] = [
    ['edges[3]', 'flows[3]'],
    ['edges[3].label', 'flows[3].label'],
    ['edges[7]', 'flows[7]'],
    ['edges[7].label', 'nodes[3].label'],
    ['edges[10].label', 'nodes[8].label'],
    ['edges', 'flows'],
    ['rows[0].label', 'lanes[0].label'],
    ['rows[2].label', 'lanes[2].label'],
    ['title', 'title'],
    ['takeaway', 'takeaway'],
    ['legend[0].label', '(root)'],
    ['zones[0].label', '(root)'],
    ['columns[1].label', '(root)'],
    ['legend', '(root)'],
    ['(root)', '(root)'],
    ['boxes[99].label', '(root)'],
    ['edges[99]', '(root)'],
  ];
  for (const [from, to] of cases)
    it(`${from} -> ${to}`, async () => {
      expect(await mapped(purchase(), from)).toBe(to);
    });
});

describe('what stays', () => {
  it('code, severity, hint; related paths are mapped; nothing is dropped', async () => {
    const map = await mapper(purchase());
    const input = [
      finding('edges[2]', {
        code: 'canvas-arrow-through-box',
        severity: 'error',
        hint: 'This arrow passes through a box; use route auto or move a box.',
        related: [`boxes[${box(N.failed)}]`],
      }),
      finding(`boxes[${box(N.review)}]`, { code: 'canvas-port-crowded', severity: 'info' }),
      finding('something[1]', { code: 'canvas-label-overlap' }),
      finding('something[1]', { code: 'canvas-label-overlap' }),
    ];
    const before = JSON.stringify(input);
    const out = map(input);
    expect(out).toHaveLength(4);
    const arrow = out.find((f) => f.code === 'canvas-arrow-through-box');
    expect(arrow).toEqual({
      code: 'canvas-arrow-through-box',
      severity: 'error',
      hint: 'This arrow passes through a box; use route auto or move a box.',
      path: 'flows[2]',
      related: ['nodes[11]'],
    });
    const crowded = out.find((f) => f.code === 'canvas-port-crowded');
    expect(crowded).toMatchObject({ severity: 'info', path: 'nodes[2]', hint: 'fixed hint' });
    expect(crowded.related).toBeUndefined();
    expect(out.filter((f) => f.path === '(root)')).toHaveLength(2);
    expect(JSON.stringify(input)).toBe(before);
  });

  it('no findings in, none out', async () => {
    expect((await mapper(purchase()))([])).toEqual([]);
  });
});
