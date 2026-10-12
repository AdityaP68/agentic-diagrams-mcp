// The rating sheet: blind labels (random but reproducible), the key kept apart, escaped, and ratings imported only
// when they match the key and the scale.
import { describe, expect, it } from 'vitest';
import { buildSheet, importRatings, summarizeRatings } from '../../scripts/trial/rating.mjs';

const items = (n = 6) =>
  Array.from({ length: n }, (_, i) => ({
    task: `task-${i}`,
    runs: {
      A: { id: `run-a-${i}`, text: `flowchart LR\n  A --> B <script>alert(${i})</script>` },
      C: { id: `run-c-${i}`, image: `/runs/c-${i}/out/x.png` },
    },
  }));

describe('buildSheet', () => {
  const { html, key, images } = buildSheet(items(), { seed: 's' });

  it('shows letters, never the conditions or run ids; the key maps them back', () => {
    expect(html).not.toMatch(/run-a-|run-c-/);
    expect(html).not.toMatch(/name="[^"]*\|(A|C)\|/);
    expect(Object.keys(key).filter((k) => !k.startsWith('_'))).toHaveLength(6);
    for (const labels of Object.entries(key)
      .filter(([k]) => !k.startsWith('_'))
      .map(([, v]) => v) as Record<string, { condition: string; run: string }>[]) {
      expect(
        Object.values(labels)
          .map((x) => x.condition)
          .sort(),
      ).toEqual(['A', 'C']);
    }
  });

  it('varies which condition gets which letter, reproducibly', () => {
    const letters = (k: unknown) =>
      Object.entries(k as Record<string, Record<string, { condition: string }>>)
        .filter(([t]) => !t.startsWith('_'))
        .map(([, v]) => v)
        .map((l) => l['X']?.condition);
    const big = buildSheet(items(40), { seed: 's' }).key;
    expect(new Set(letters(big))).toEqual(new Set(['A', 'C']));
    expect(buildSheet(items(), { seed: 's' }).key).toEqual(key);
    expect(buildSheet(items(), { seed: 'other' }).key).not.toEqual(key);
  });

  it('copies images under neutral names and escapes everything that is text', () => {
    expect(images).toHaveLength(6);
    for (const i of images) expect(i.to).toMatch(/^img\/task-\d-[XY]\.png$/);
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;alert');
  });

  it('has four questions per picture, an export button, and no network unless asked', () => {
    expect((html.match(/type="radio"/g) ?? []).length).toBe(6 * 2 * 4 * 5);
    expect(html).toContain('id="export"');
    expect(html).not.toMatch(/https?:\/\//);
    const cdn = buildSheet(items(1), { seed: 's', cdn: true }).html;
    expect(cdn).toContain('https://cdn.jsdelivr.net/npm/mermaid@11.4.0');
    expect(cdn).toContain('class="mermaid"');
  });

  it('skips a task with only one condition', () => {
    const r = buildSheet([{ task: 'solo', runs: { A: { id: 'a', text: 'x' } } }]);
    expect(Object.keys(r.key).filter((k) => !k.startsWith('_'))).toEqual([]);
  });
});

describe('importRatings', () => {
  const key = { t1: { X: { condition: 'A', run: 'ra' }, Y: { condition: 'C', run: 'rc' } } };
  it('joins ratings with the key', () => {
    const { ratings, problems } = importRatings(
      { t1: { X: { legible: 2, usable: 3 }, Y: { legible: 5 } } },
      key,
    );
    expect(problems).toEqual([]);
    expect(ratings).toEqual([
      { task: 't1', condition: 'A', run: 'ra', scores: { legible: 2, usable: 3 } },
      { task: 't1', condition: 'C', run: 'rc', scores: { legible: 5 } },
    ]);
  });
  it('rejects unknown tasks, labels and questions and scores outside 1 to 5', () => {
    const { ratings, problems } = importRatings(
      {
        nope: { X: { legible: 3 } },
        t1: { Q: { legible: 3 }, X: { legible: 9, mystery: 3, clean: 2.5, usable: 4 } },
      },
      key,
    );
    expect(ratings).toEqual([{ task: 't1', condition: 'A', run: 'ra', scores: { usable: 4 } }]);
    expect(problems.join(' ')).toMatch(/unknown task nope/);
    expect(problems.join(' ')).toMatch(/unknown label t1\/Q/);
    expect(problems.filter((p) => p.startsWith('bad score'))).toHaveLength(3);
  });
  it('is not fooled by prototype keys', () => {
    const { ratings } = importRatings(
      JSON.parse('{"__proto__":{"X":{"legible":3}},"constructor":{}}'),
      key,
    );
    expect(ratings).toEqual([]);
    expect(importRatings(null, key).problems).toHaveLength(1);
  });
});

describe('summarizeRatings', () => {
  it('means per condition and per task', () => {
    const s = summarizeRatings([
      { task: 't1', condition: 'A', scores: { legible: 2, usable: 4 } },
      { task: 't1', condition: 'C', scores: { legible: 5, usable: 5 } },
      { task: 't2', condition: 'A', scores: { legible: 3 } },
    ]);
    expect(s.byCondition).toEqual({ A: 3, C: 5 });
    expect(s.byTask['t1|A']).toBe(3);
    expect(s.byTask['t2|A']).toBe(3);
  });
});

describe('the sheet identity and the card order', () => {
  it('cards are in letter order, so a condition is not always on the left', () => {
    const first = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const { html, key } = buildSheet(
        items(1).map((x) => ({ ...x, task: `t${i}` })),
        { seed: 's' },
      );
      const firstLabel = /<h3>([XY])<\/h3>/.exec(html)![1]!;
      expect(firstLabel).toBe('X');
      first.add(
        (
          (key as unknown as Record<string, unknown>)[`t${i}`] as Record<
            string,
            { condition: string }
          >
        )['X']!.condition,
      );
    }
    expect(first).toEqual(new Set(['A', 'C']));
  });
  it('ratings from another sheet, or without a sheet, are refused', () => {
    const a = buildSheet(items(2), { seed: 's' });
    const b = buildSheet(items(3), { seed: 's' });
    expect(a.key._sheet).not.toBe(b.key._sheet);
    expect(a.html).toContain(`diagram-trial-ratings-${a.key._sheet}`);
    const mine = importRatings({ _sheet: a.key._sheet }, a.key);
    expect(mine.problems).toEqual([]);
    expect(importRatings({ _sheet: b.key._sheet }, a.key).problems).toEqual([
      'these ratings are from another sheet',
    ]);
    expect(importRatings({}, a.key).ratings).toEqual([]);
    expect(importRatings({ _sheet: a.key._sheet }, a.key).sheet).toBe(a.key._sheet);
  });
});
