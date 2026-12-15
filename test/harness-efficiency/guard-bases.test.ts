// T10 of docs/knowledge/spec/harness-efficiency.md: the seven migrated guards keep the same base commits as before.
// Green before and after the migration (it does not import the registry): the base each guard names now is the commit the
// guard held before, so moving the lists into the registry cannot move the comparison point. The guards themselves run in
// the normal suite; their own tests are the "pass on this repo" half.
import { describe, expect, it } from 'vitest';
import { git, refExists, tag } from './support.ts';

/** Guard -> item, the base it held before the migration, and the registry base it must have after (the previous item tag). */
const GUARDS = [
  {
    guard: 'test/styles/goldens-unchanged.test.ts',
    item: 'shapes-and-ends',
    was: 'e473c5b',
    now: 'e473c5b',
  },
  {
    guard: 'test/member-rows/goldens-unchanged.test.ts',
    item: 'readable-pictures',
    was: '0dd744f',
    now: tag('shapes-and-ends'),
  },
  {
    guard: 'test/routing-and-labels/goldens-moved.test.ts',
    item: 'routing-and-labels',
    was: '6b331ef',
    now: tag('process-kind'),
  },
  {
    guard: 'test/guide-and-validate-text/nothing-moves.test.ts',
    item: 'guide-and-validate-text',
    was: tag('authored-retest-3'),
    now: tag('authored-retest-3'),
  },
  {
    guard: 'test/end-label-layer/surface-and-goldens.test.ts',
    item: 'end-label-layer',
    was: 'ca05a6c',
    now: tag('guide-and-validate-text'),
  },
  {
    guard: 'test/process-band-polish/goldens-and-surface.test.ts',
    item: 'process-band-polish',
    was: tag('end-label-layer'),
    now: tag('end-label-layer'),
  },
  {
    guard: 'test/panels-for-lifecycle-and-graph/goldens-and-surface.test.ts',
    item: 'panels-for-lifecycle-and-graph',
    was: tag('process-band-polish'),
    now: tag('process-band-polish'),
  },
] as const;

const commitOf = (ref: string): string => git(['rev-parse', '--verify', `${ref}^{commit}`]).trim();

describe('T10: the migrated guards compare against the same commits as before', () => {
  describe.each(GUARDS)('$item ($guard)', (g) => {
    it('the registry base resolves to the commit the guard used before', (ctx) => {
      if (!refExists(g.was) || !refExists(g.now)) return ctx.skip();
      expect(commitOf(g.now)).toBe(commitOf(g.was));
    });
  });

  it('the item tags of the chain resolve to distinct commits in tag order (each is an ancestor of the next)', (ctx) => {
    const chain = [
      'shapes-and-ends',
      'readable-pictures',
      'process-kind',
      'routing-and-labels',
      'authored-retest-3',
      'guide-and-validate-text',
      'end-label-layer',
      'process-band-polish',
      'panels-for-lifecycle-and-graph',
    ];
    if (!chain.every((c) => refExists(tag(c)))) return ctx.skip();
    for (let i = 1; i < chain.length; i++) {
      expect(
        () => git(['merge-base', '--is-ancestor', tag(chain[i - 1]!), tag(chain[i]!)]),
        chain[i],
      ).not.toThrow();
    }
  });
});
