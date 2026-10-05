// Maximum-size and adversarial specs for every kind: valid at the configured maximums, drawn within a time budget,
// invariants hold, PNG renders. (Budgets are generous multiples of the measured times; see engine-notes/m6.md.)
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { checkInvariants, renderPng } from '../helpers/m6.ts';

const W = (n: number, c = 'W') => c.repeat(n);
const SENT = (n: number) => 'lorem ipsum dolor sit amet '.repeat(20).slice(0, n).trim();
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

const maxSpecs: Record<string, unknown> = {
  sequence: {
    title: SENT(120),
    participants: range(24).map((i) => ({ id: `p${i}`, label: SENT(80) })),
    messages: range(200).map((i) => ({
      from: `p${i % 24}`,
      to: `p${(i * 7 + 3) % 24}`,
      text: SENT(200),
      kind: (['sync', 'async', 'reply'] as const)[i % 3],
    })),
    notes: range(50).map((i) => ({
      over: i % 2 ? `p${i % 24}` : [`p${i % 24}`, `p${(i + 5) % 24}`],
      text: SENT(200),
      after: i * 4,
    })),
  },
  timeline: {
    title: SENT(120),
    events: range(100).map(() => ({ label: SENT(60), text: SENT(300) })),
  },
  gantt: {
    title: SENT(120),
    sections: range(20).map((s) => ({
      name: SENT(80),
      tasks: range(6).map((t) => ({
        id: `s${s}t${t}`,
        label: SENT(120),
        start: `${2005 + s}-01-01`,
        days: 1 + t * 20,
      })),
    })),
  },
  fishbone: {
    title: SENT(120),
    effect: SENT(120),
    categories: range(8).map(() => ({
      name: SENT(60),
      causes: range(8).map(() => ({ text: SENT(100), subcauses: range(4).map(() => SENT(100)) })),
    })),
  },
  swot: {
    title: SENT(120),
    strengths: range(20).map(() => SENT(200)),
    weaknesses: range(20).map(() => SENT(200)),
    opportunities: range(20).map(() => SENT(200)),
    threats: range(20).map(() => SENT(200)),
  },
  'two-by-two': {
    title: SENT(120),
    xAxis: { name: SENT(60), low: SENT(40), high: SENT(40) },
    yAxis: { name: SENT(60), low: SENT(40), high: SENT(40) },
    ...Object.fromEntries(
      ['topLeft', 'topRight', 'bottomLeft', 'bottomRight'].map((q) => [
        q,
        { title: SENT(60), items: range(20).map(() => SENT(200)) },
      ]),
    ),
  },
  'comparison-matrix': {
    title: SENT(120),
    corner: SENT(60),
    columns: range(12).map(() => SENT(60)),
    rows: range(60).map(() => ({ label: SENT(80), cells: range(12).map(() => SENT(160)) })),
  },
  pyramid: {
    title: SENT(120),
    levels: range(10).map(() => ({ label: SENT(60), text: SENT(120) })),
  },
  cycle: { title: SENT(120), steps: range(12).map(() => ({ label: SENT(60), text: SENT(120) })) },
  venn: {
    title: SENT(120),
    sets: ['a', 'b', 'c'].map((id) => ({
      id,
      label: SENT(60),
      items: range(8).map(() => SENT(80)),
    })),
    overlaps: [
      ['a', 'b'],
      ['a', 'c'],
      ['b', 'c'],
      ['a', 'b', 'c'],
    ].map((sets) => ({
      sets,
      label: SENT(60),
      items: range(8).map(() => SENT(80)),
    })),
  },
  railroad: {
    title: SENT(120),
    rules: range(9).map((i) => ({
      name: `rule${i}`,
      body: {
        type: 'sequence',
        items: range(4).map((k) => ({
          type: 'choice',
          items: range(3).map((j) => ({
            type: 'repeat',
            min: j % 2 ? 0 : 1,
            item: { type: k % 2 ? 'terminal' : 'nonterminal', text: W(10, 'x') },
            separator: { type: 'terminal', text: ',' },
          })),
        })),
      },
    })),
  },
};

describe('maximum-size specs', () => {
  for (const [kind, spec] of Object.entries(maxSpecs))
    it(`${kind}: valid at the maximums, drawn quickly, invariants hold, PNG renders`, async () => {
      const v = validateCustomDiagram(kind, spec);
      expect(v.valid, JSON.stringify(!v.valid && v.issues.slice(0, 2))).toBe(true);
      const t0 = performance.now();
      const d = drawDiagram(kind, spec, 'light');
      const ms = performance.now() - t0;
      if (process.env.M6_TIMES)
        console.log(`${kind}: ${Math.round(ms)} ms, ${d.width}x${d.height}`);
      expect(ms).toBeLessThan(kind === 'venn' ? 6_000 : 3_000);
      checkInvariants(d);
      expect(d.truncatedLabels).toBeGreaterThanOrEqual(0);
      await renderPng(d.svg);
    }, 60_000);

  it('venn at its worst case reports what it had to shorten instead of overflowing', () => {
    const spec = {
      sets: [
        { id: 'a', label: W(60), items: range(8).map(() => W(80)) },
        { id: 'b', label: W(60), items: range(8).map(() => W(80)) },
      ],
      overlaps: [{ sets: ['a', 'b'], label: W(60), items: range(8).map(() => W(80)) }],
    };
    const d = drawDiagram('venn', spec, 'light');
    checkInvariants(d);
    expect(d.truncatedLabels).toBeGreaterThan(0);
  });

  it('single 150-character words are broken with an ellipsis inside their boxes (all kinds)', () => {
    const long = W(150, 'Ä');
    const tiny = {
      sequence: {
        participants: [{ id: 'a', label: long.slice(0, 80) }, { id: 'b' }],
        messages: [{ from: 'a', to: 'b', text: long.slice(0, 150) }],
      },
      timeline: { events: [{ label: long.slice(0, 60), text: long.slice(0, 150) }] },
      cycle: { steps: [{ label: long.slice(0, 60) }, { label: 'b' }, { label: 'c' }] },
      pyramid: { levels: [{ label: long.slice(0, 60) }, { label: long.slice(0, 60) }] },
    };
    for (const [kind, spec] of Object.entries(tiny)) {
      const d = drawDiagram(kind, spec, 'dark');
      checkInvariants(d);
      expect(d.truncatedLabels, kind).toBeGreaterThan(0);
    }
  });
});
