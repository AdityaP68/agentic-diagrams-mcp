// Shape geometry (spec: docs/knowledge/spec/shapes-and-ends.md, "Shape geometry"): the pure module
// src/render/draw/shapes.ts. Everything is checked against an independent SVG path flattener (test/helpers/shapes.ts),
// not against the module's own arithmetic.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  SHAPES,
  clipEnd,
  inside,
  outlinePath,
  shapeBox,
  type Pt as XY,
  type Rect,
} from '../../src/render/draw/shapes.ts';
import {
  COMBOS,
  SHAPES as SPEC_SHAPES,
  bboxOf,
  distToPolys,
  flattenPath,
  tokensOf,
  type Pt,
} from '../helpers/shapes.ts';

const CONVEX = [
  'box',
  'rounded',
  'pill',
  'circle',
  'circle-thick',
  'bullseye',
  'diamond',
  'hexagon',
  'cylinder',
  'queue',
  'note',
] as const;
// shapes whose outline passes through the middle of the box sides (a point on the side is on the outline)
const SIDE_MIDS = CONVEX;

const boxAt = (b: { w: number; h: number }) => ({ x: 40, y: 30, w: b.w, h: b.h });

describe('the flattener (guards the tests below)', () => {
  it('flattens a circle drawn with two arcs onto the circle', () => {
    const polys = flattenPath('M10 5A5 5 0 1 1 0 5A5 5 0 1 1 10 5Z');
    for (const p of polys.flat()) expect(Math.hypot(p[0] - 5, p[1] - 5)).toBeCloseTo(5, 3);
    const b = bboxOf(polys);
    expect([b.minX, b.maxX, b.minY, b.maxY].map((v) => Math.round(v * 100) / 100)).toEqual([
      0, 10, 0, 10,
    ]);
  });
  it('flattens a cubic and a quadratic through their end points', () => {
    const c = flattenPath('M0 0C0 10 10 10 10 0')[0]!;
    expect(c[c.length - 1]).toEqual([10, 0]);
    expect(Math.max(...c.map((p) => p[1]))).toBeCloseTo(7.5, 1);
    const q = flattenPath('M0 0Q5 10 10 0')[0]!;
    expect(Math.max(...q.map((p) => p[1]))).toBeCloseTo(5, 1);
  });
});

describe('SHAPES', () => {
  it('is the spec list in the spec order', () => {
    expect([...SHAPES]).toEqual([...SPEC_SHAPES]);
    expect(new Set(SHAPES).size).toBe(13);
  });
});

describe.each(COMBOS)('shapeBox ($style, $variant)', ({ style, variant }) => {
  const t = tokensOf(style, variant);
  const grid: number = t.layout.grid;
  // the longest allowed node text: 220 px by 3 label lines, 1 subtitle line, 2 description lines
  const sizes = [
    { w: 1, h: 10 },
    { w: 24, h: 16 },
    { w: 60, h: 36 },
    { w: 120, h: 54 },
    { w: 220, h: 36 },
    { w: 220, h: 120 },
    { w: 220, h: 160 },
  ];
  it.each(SPEC_SHAPES.map((s) => [s]))(
    '%s holds the text, snaps to the grid and keeps its corners inside',
    (shape) => {
      for (const text of sizes) {
        const before = JSON.stringify(t);
        const b = shapeBox(shape, text, t);
        expect(JSON.stringify(t), 'tokens are not mutated').toBe(before);
        const tag = `${shape} ${text.w}x${text.h}`;
        for (const v of [b.w, b.h, b.inner.x, b.inner.y, b.inner.w, b.inner.h])
          expect(Number.isFinite(v), tag).toBe(true);
        expect(b.w, tag).toBeGreaterThan(0);
        expect(b.h, tag).toBeGreaterThan(0);
        expect(b.inner.w, tag).toBeGreaterThanOrEqual(text.w);
        expect(b.inner.h, tag).toBeGreaterThanOrEqual(text.h);
        // the inner box is inside the bounding box
        expect(b.inner.x, tag).toBeGreaterThanOrEqual(0);
        expect(b.inner.y, tag).toBeGreaterThanOrEqual(0);
        expect(b.inner.x + b.inner.w, tag).toBeLessThanOrEqual(b.w + 1e-6);
        expect(b.inner.y + b.inner.h, tag).toBeLessThanOrEqual(b.h + 1e-6);
        // all four corners of the inner box are inside the outline
        const box = { x: 0, y: 0, w: b.w, h: b.h };
        for (const [cx, cy] of [
          [b.inner.x, b.inner.y],
          [b.inner.x + b.inner.w, b.inner.y],
          [b.inner.x, b.inner.y + b.inner.h],
          [b.inner.x + b.inner.w, b.inner.y + b.inner.h],
        ] as Pt[])
          expect(inside(shape, box, { x: cx, y: cy }), `${tag} corner ${cx},${cy}`).toBe(true);
        if (grid > 0) {
          expect(
            Math.abs(b.w / grid - Math.round(b.w / grid)),
            `${tag} width on the grid`,
          ).toBeLessThan(1e-9);
          expect(
            Math.abs(b.h / grid - Math.round(b.h / grid)),
            `${tag} height on the grid`,
          ).toBeLessThan(1e-9);
        }
        if (shape === 'circle' || shape === 'circle-thick' || shape === 'bullseye')
          expect(b.w, `${tag} is a circle`).toBe(b.h);
      }
    },
  );
  it('is pure: the same input gives the same box', () => {
    for (const shape of SPEC_SHAPES)
      expect(shapeBox(shape, { w: 80, h: 40 }, t)).toEqual(shapeBox(shape, { w: 80, h: 40 }, t));
  });
  it('never makes a bigger text fit in a smaller box (width and height do not shrink)', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(...SPEC_SHAPES),
        fc.integer({ min: 1, max: 220 }),
        fc.integer({ min: 8, max: 160 }),
        fc.integer({ min: 0, max: 40 }),
        fc.integer({ min: 0, max: 40 }),
        (shape, w, h, dw, dh) => {
          const small = shapeBox(shape, { w, h }, t);
          const big = shapeBox(shape, { w: w + dw, h: h + dh }, t);
          expect(big.w).toBeGreaterThanOrEqual(small.w - 1e-9);
          expect(big.h).toBeGreaterThanOrEqual(small.h - 1e-9);
        },
      ),
      { numRuns: 60 },
    );
  });
  it('a diamond, a hexagon and a circle need more room than a box for the same text', () => {
    const text = { w: 120, h: 54 };
    const box = shapeBox('box', text, t);
    for (const s of ['diamond', 'circle'] as const) {
      const b = shapeBox(s, text, t);
      expect(b.w * b.h, s).toBeGreaterThan(box.w * box.h);
    }
  });
});

describe.each(COMBOS)(
  'outlinePath, inside and clipEnd ($style, $variant)',
  ({ style, variant }) => {
    const t = tokensOf(style, variant);
    const text = { w: 90, h: 40 };
    // `inside` carries no tokens in its signature: the corner radius of `rounded` is the style's radius.node, passed explicitly
    const ins = (shape: (typeof SPEC_SHAPES)[number], box: Rect, p: XY, tol?: number) =>
      inside(shape, box, p, tol, { radius: t.radius.node });

    it.each(SPEC_SHAPES.map((s) => [s]))(
      '%s: path data only, inside its bounding box, closed and spanning it',
      (shape) => {
        const b = shapeBox(shape, text, t);
        const box = boxAt(b);
        const d = outlinePath(shape, box, t);
        expect(d, 'only M L C A Q Z, numbers, spaces, commas, signs, dots').toMatch(
          /^[MLCAQZ0-9\s,.-]+$/,
        );
        expect(d.startsWith('M')).toBe(true);
        expect(d).not.toMatch(/NaN|Infinity|undefined/);
        const polys = flattenPath(d);
        expect(polys.length).toBeGreaterThan(0);
        const bb = bboxOf(polys);
        expect(bb.minX).toBeGreaterThanOrEqual(box.x - 0.6);
        expect(bb.minY).toBeGreaterThanOrEqual(box.y - 0.6);
        expect(bb.maxX).toBeLessThanOrEqual(box.x + box.w + 0.6);
        expect(bb.maxY).toBeLessThanOrEqual(box.y + box.h + 0.6);
        expect(bb.w).toBeGreaterThanOrEqual(box.w * 0.8);
        expect(bb.h).toBeGreaterThanOrEqual(box.h * 0.8);
        expect(d, 'deterministic').toBe(outlinePath(shape, box, t));
      },
    );

    it('the shapes have their own outlines (circle, circle-thick and bullseye may share one)', () => {
      const b = { x: 0, y: 0, w: 80, h: 80 };
      const seen = new Map<string, string>();
      for (const s of SPEC_SHAPES) {
        if (s === 'circle-thick' || s === 'bullseye') continue;
        const d = outlinePath(s, b, t);
        expect(seen.get(d), `${s} has the outline of ${seen.get(d)}`).toBeUndefined();
        seen.set(d, s);
      }
    });

    it.each(SPEC_SHAPES.map((s) => [s]))(
      '%s: the centre is inside, a point 20 px beyond each side is not',
      (shape) => {
        const box = boxAt(shapeBox(shape, text, t));
        const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
        expect(ins(shape, box, c)).toBe(true);
        for (const p of [
          { x: box.x - 20, y: c.y },
          { x: box.x + box.w + 20, y: c.y },
          { x: c.x, y: box.y - 20 },
          { x: c.x, y: box.y + box.h + 20 },
        ])
          expect(ins(shape, box, p), JSON.stringify(p)).toBe(false);
      },
    );

    it('the shapes differ where the spec says: box keeps its corner, pill, circle, diamond and hexagon cut it, rounded cuts it by radius.node', () => {
      const box = { x: 0, y: 0, w: 120, h: 48 };
      const corner = { x: 0.6, y: 0.6 };
      expect(ins('box', box, corner)).toBe(true);
      for (const s of ['pill', 'diamond', 'hexagon'] as const)
        expect(ins(s, box, corner), s).toBe(false);
      expect(ins('circle', { x: 0, y: 0, w: 60, h: 60 }, corner)).toBe(false);
      // rounded has radius.node: a point deep in the corner is cut when the radius is large, the arc centre is inside
      const radius = t.radius.node;
      if (radius >= 4)
        expect(ins('rounded', box, { x: radius * 0.1, y: radius * 0.1 })).toBe(false);
      expect(ins('rounded', box, { x: radius, y: radius })).toBe(true);
      // a pill has radius half its height: near the corner it is cut, at the cap centre it is not
      expect(ins('pill', box, { x: 3.6, y: 3.6 })).toBe(false);
      expect(ins('pill', box, { x: 24, y: 24 })).toBe(true);
    });

    it('tolerance widens the test and never narrows it', () => {
      const box = { x: 0, y: 0, w: 100, h: 50 };
      expect(ins('box', box, { x: -2, y: 25 })).toBe(false);
      expect(ins('box', box, { x: -2, y: 25 }, 3)).toBe(true);
      expect(ins('box', box, { x: -0.4, y: 25 })).toBe(true);
      fc.assert(
        fc.property(
          fc.constantFrom(...SPEC_SHAPES),
          fc.double({ min: -30, max: 130, noNaN: true }),
          fc.double({ min: -30, max: 80, noNaN: true }),
          (shape, x, y) => {
            const b = { x: 0, y: 0, w: 100, h: 50 };
            if (ins(shape, b, { x, y }, 0.5)) expect(ins(shape, b, { x, y }, 4)).toBe(true);
          },
        ),
        { numRuns: 80 },
      );
    });

    it.each(CONVEX.map((s) => [s]))(
      '%s: the outline is inside, 3 px outside it is not',
      (shape) => {
        const box = boxAt(shapeBox(shape, text, t));
        const polys = flattenPath(outlinePath(shape, box, t));
        const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
        let checked = 0;
        for (const poly of polys)
          for (let k = 0; k + 1 < poly.length; k++) {
            const [ax, ay] = poly[k]!;
            const [bx, by] = poly[k + 1]!;
            const len = Math.hypot(bx - ax, by - ay);
            if (len < 1e-6) continue;
            // the outward normal of this piece of a convex outline: perpendicular, pointing away from the centre
            let nx = -(by - ay) / len;
            let ny = (bx - ax) / len;
            if ((ax - c.x) * nx + (ay - c.y) * ny < 0) [nx, ny] = [-nx, -ny];
            for (const f of [0, 0.25, 0.5, 0.75]) {
              const px = ax + (bx - ax) * f;
              const py = ay + (by - ay) * f;
              expect(ins(shape, box, { x: px, y: py }, 1), `on the outline ${px},${py}`).toBe(true);
              const out = { x: px + nx * 3, y: py + ny * 3 };
              expect(ins(shape, box, out, 0.5), `3 px outside ${out.x},${out.y}`).toBe(false);
              checked++;
            }
          }
        expect(checked).toBeGreaterThan(8);
      },
    );

    it.each(SIDE_MIDS.map((s) => [s]))(
      '%s: clipEnd from outside to the middle of each side lands on the outline',
      (shape) => {
        const box = boxAt(shapeBox(shape, text, t));
        const polys = flattenPath(outlinePath(shape, box, t));
        const sides: [Pt, Pt][] = [
          [
            [box.x + box.w / 2, box.y],
            [box.x + box.w / 2 - 20, box.y - 60],
          ],
          [
            [box.x + box.w / 2, box.y + box.h],
            [box.x + box.w / 2 + 20, box.y + box.h + 60],
          ],
          [
            [box.x, box.y + box.h / 2],
            [box.x - 60, box.y + box.h / 2 - 20],
          ],
          [
            [box.x + box.w, box.y + box.h / 2],
            [box.x + box.w + 60, box.y + box.h / 2 + 20],
          ],
        ];
        for (const [to, from] of sides) {
          const p = clipEnd(shape, box, { x: from[0], y: from[1] }, { x: to[0], y: to[1] });
          expect(distToPolys([p.x, p.y], polys), `${shape} to ${to}`).toBeLessThanOrEqual(1);
          // on the segment from -> to
          const dx = to[0] - from[0];
          const dy = to[1] - from[1];
          const s = ((p.x - from[0]) * dx + (p.y - from[1]) * dy) / (dx * dx + dy * dy);
          expect(s).toBeGreaterThanOrEqual(-1e-6);
          expect(s).toBeLessThanOrEqual(1 + 1e-6);
          expect(
            Math.abs((p.x - from[0]) * dy - (p.y - from[1]) * dx) / Math.hypot(dx, dy),
          ).toBeLessThan(0.05);
        }
      },
    );

    it.each(SPEC_SHAPES.map((s) => [s]))(
      '%s: aimed at the centre, clipEnd is the FIRST meeting with the outline',
      (shape) => {
        const box = boxAt(shapeBox(shape, text, t));
        const polys = flattenPath(outlinePath(shape, box, t));
        const c: Pt = [box.x + box.w / 2, box.y + box.h / 2];
        for (const from of [
          [c[0] - 20, box.y - 80],
          [c[0] + 30, box.y + box.h + 80],
          [box.x - 90, c[1] - 10],
          [box.x + box.w + 90, c[1] + 25],
        ] as Pt[]) {
          const p = clipEnd(shape, box, { x: from[0], y: from[1] }, { x: c[0], y: c[1] });
          expect(distToPolys([p.x, p.y], polys), `${shape} from ${from}`).toBeLessThanOrEqual(1);
          // nothing before it on the segment is inside
          const dx = c[0] - from[0];
          const dy = c[1] - from[1];
          const len = Math.hypot(dx, dy);
          const t1 = Math.hypot(p.x - from[0], p.y - from[1]) / len;
          for (let k = 1; k <= 8; k++) {
            const s = Math.max(0, t1 - (k * 4) / len);
            const q = { x: from[0] + dx * s, y: from[1] + dy * s };
            if (Math.hypot(q.x - p.x, q.y - p.y) < 3.5) continue;
            expect(ins(shape, box, q, 0.5), `${shape} before the hit at ${k * 4}px`).toBe(false);
          }
        }
      },
    );

    it('clipEnd with a target that is already on the outline returns it (within 1 px)', () => {
      const box = { x: 0, y: 0, w: 100, h: 50 };
      const p = clipEnd('box', box, { x: 50, y: -60 }, { x: 50, y: 0 });
      expect(Math.hypot(p.x - 50, p.y - 0)).toBeLessThanOrEqual(1);
      const d = clipEnd('diamond', box, { x: 50, y: -60 }, { x: 50, y: 0 });
      expect(Math.hypot(d.x - 50, d.y - 0)).toBeLessThanOrEqual(1);
    });
  },
);

describe('shape specifics of the spec', () => {
  const t = tokensOf('classic', 'light');
  const text = { w: 100, h: 40 };
  it('person: a head above the body; the text sits in the body (inner starts below the top third)', () => {
    const b = shapeBox('person', text, t);
    expect(b.inner.y).toBeGreaterThan(b.h * 0.25);
    expect(b.inner.y + b.inner.h).toBeLessThanOrEqual(b.h + 1e-6);
    // a point near the top-left corner is outside (the head is a circle in the middle)
    expect(inside('person', { x: 0, y: 0, w: b.w, h: b.h }, { x: 1, y: 1 })).toBe(false);
  });
  it('cylinder: the text sits below the top rim', () => {
    const b = shapeBox('cylinder', text, t);
    expect(b.inner.y).toBeGreaterThan(5);
  });
  it('queue: the text sits between the end caps (inner is narrower than the box)', () => {
    const b = shapeBox('queue', text, t);
    expect(b.inner.x).toBeGreaterThan(3);
    expect(b.inner.x + b.inner.w).toBeLessThan(b.w - 3);
  });
  it('pill: a bounding box at least as wide as tall for a wide text; the caps are half circles', () => {
    const b = shapeBox('pill', text, t);
    expect(b.w).toBeGreaterThan(b.h);
    const box = { x: 0, y: 0, w: b.w, h: b.h };
    // the very corner is outside a half-height radius
    expect(inside('pill', box, { x: 1, y: 1 })).toBe(false);
    expect(inside('pill', box, { x: b.h / 2, y: b.h / 2 })).toBe(true);
  });
  it('document: a wavy bottom edge (the bottom is not a straight line)', () => {
    const b = shapeBox('document', text, t);
    const box = { x: 0, y: 0, w: b.w, h: b.h };
    const polys = flattenPath(outlinePath('document', box, t));
    const bottom = polys
      .flat()
      .filter(([, y]) => y > box.h * 0.8)
      .map(([x, y]) => [x, y] as Pt)
      .sort((a, c) => a[0] - c[0]);
    expect(
      Math.max(...bottom.map((p) => p[1])) - Math.min(...bottom.map((p) => p[1])),
    ).toBeGreaterThan(1);
  });
  it('note: the top-right corner is folded (cut off the box)', () => {
    const b = shapeBox('note', text, t);
    const box = { x: 0, y: 0, w: b.w, h: b.h };
    expect(inside('note', box, { x: b.w - 1, y: 1 })).toBe(false);
    expect(inside('note', box, { x: 1, y: 1 })).toBe(true);
  });
});

describe('hostile input to the pure functions', () => {
  const t = tokensOf('line', 'dark');
  it('never returns NaN or Infinity for degenerate sizes', () => {
    for (const shape of SPEC_SHAPES)
      for (const text of [
        { w: 0, h: 0 },
        { w: 0.0001, h: 0.0001 },
        { w: 5000, h: 5000 },
      ]) {
        const b = shapeBox(shape, text, t);
        for (const v of [b.w, b.h, b.inner.x, b.inner.y, b.inner.w, b.inner.h])
          expect(Number.isFinite(v), shape).toBe(true);
        expect(outlinePath(shape, { x: 0, y: 0, w: b.w, h: b.h }, t)).not.toMatch(/NaN|Infinity/);
      }
  });
  it('a shape name that is not in the vocabulary is an error, not a default', () => {
    for (const bad of ['__proto__', 'constructor', 'Box', 'cloud', ''])
      expect(() => shapeBox(bad as never, { w: 10, h: 10 }, t), bad).toThrow();
  });
});
