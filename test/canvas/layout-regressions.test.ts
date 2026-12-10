// Regressions found by the generated-spec properties while routing-and-labels was built (spec A2 with C15: the gutter
// before the first column stays open when every row is banded; spans: a port on the far border of a spanning box follows the border when an inner gutter
// widens). Each spec once drew a diagonal or an arrow that did not start on its box.
import { describe, expect, it } from 'vitest';
import { layoutOfSpec, layoutProblems, routingProblems } from '../helpers/canvas.ts';

const WEST_INTO_FIRST_COLUMN = {
  title: 'Generated',
  rows: [
    { id: 'r0', label: 'Row 0' },
    { id: 'r1', label: 'Row 1' },
    { id: 'r2', label: 'Row 2' },
  ],
  columns: [
    { id: 'c0', label: 'Column 0' },
    { id: 'c1', label: 'Column 1' },
    { id: 'c2', label: 'Column 2' },
  ],
  boxes: [
    { id: 'b0', row: 'r2', col: 'c0', label: 'Order eligible?', colSpan: 2 },
    { id: 'b1', row: 'r1', col: 'c2', label: 'Order eligible?' },
    {
      id: 'b2',
      row: 'r0',
      col: 'c0',
      label: 'illl mmm WWW',
      colSpan: 2,
      body: 'WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW',
    },
    { id: 'b3', row: 'r2', col: 'c2', label: 'Some longer label that wraps' },
  ],
  edges: [
    {
      id: 'e0',
      from: 'b1',
      to: 'b0',
      label: 'WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW',
      exit: 'e',
      enter: 'w',
    },
    { id: 'e1', from: 'b3', to: 'b0', route: 'straight' },
    { id: 'e2', from: 'b0', to: 'b2', label: 'go', exit: 'e', enter: 'w' },
  ],
};
const SOUTH_PORT_OF_A_SPANNING_BOX = {
  title: 'Generated',
  rows: [
    { id: 'r0', label: 'Row 0' },
    { id: 'r1', label: 'Row 1' },
  ],
  columns: [
    { id: 'c0', label: 'Column 0' },
    { id: 'c1', label: 'Column 1' },
    { id: 'c2', label: 'Column 2' },
    { id: 'c3', label: 'Column 3' },
  ],
  boxes: [
    {
      id: 'b0',
      row: 'r0',
      col: 'c1',
      label: 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWW',
      rowSpan: 2,
      colSpan: 2,
      body: 'WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW',
    },
    { id: 'b1', row: 'r0', col: 'c3', label: 'WWWWWWWWWWWWWWWWWWWWWWWWWWWWWW' },
    { id: 'b2', row: 'r1', col: 'c3', label: 'A' },
    { id: 'b3', row: 'r1', col: 'c0', label: 'Order eligible?', body: 'Detail text' },
  ],
  edges: [
    { id: 'e0', from: 'b0', to: 'b2', label: 'a longer arrow label here', route: 'straight' },
    { id: 'e1', from: 'b1', to: 'b2', label: 'go', route: 'straight' },
    { id: 'e2', from: 'b2', to: 'b3', exit: 'w', enter: 'e' },
    { id: 'e3', from: 'b1', to: 'b3', exit: 'e', enter: 'w' },
    { id: 'e4', from: 'b3', to: 'b1', exit: 'n', enter: 'n' },
    { id: 'e5', from: 'b1', to: 'b3', label: 'go', exit: 'w', enter: 'n' },
    {
      id: 'e6',
      from: 'b0',
      to: 'b3',
      label: 'WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW WWWW',
      exit: 's',
      enter: 'n',
    },
  ],
};

describe('generated-spec regressions', () => {
  for (const [name, raw] of [
    [
      'an arrow that must enter a first-column box on its west side (all rows banded)',
      WEST_INTO_FIRST_COLUMN,
    ],
    ['an arrow that leaves a spanning box on its south side', SOUTH_PORT_OF_A_SPANNING_BOX],
  ] as const)
    it(name, async () => {
      const { spec, layout } = await layoutOfSpec(raw);
      expect(layoutProblems(spec, layout)).toEqual([]);
      expect(routingProblems(spec, layout)).toEqual([]);
    });
});
