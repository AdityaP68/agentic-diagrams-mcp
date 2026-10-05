// Regression tests for findings of the M6 review (each one failed before the fix).
import { describe, expect, it } from 'vitest';
import { drawDiagram, validateCustomDiagram } from '../../src/diagrams/index.ts';
import { checkInvariants, renderPng } from '../helpers/m6.ts';

const cp = (...c: number[]) => String.fromCodePoint(...c);

describe('review findings', () => {
  it('labels containing "NaN" or "Infinity" are ordinary text, not a coordinate failure', async () => {
    const specs: [string, unknown][] = [
      [
        'sequence',
        {
          participants: [{ id: 'NaN' }, { id: 'b', label: 'Infinity War' }],
          messages: [{ from: 'NaN', to: 'b', text: 'NaN' }],
        },
      ],
      ['pyramid', { title: 'NaNoWriMo plan', levels: [{ label: 'x' }] }],
      [
        'railroad',
        {
          rules: [
            {
              name: 'number',
              body: {
                type: 'choice',
                items: [
                  { type: 'terminal', text: 'Infinity' },
                  { type: 'terminal', text: 'NaN' },
                ],
              },
            },
          ],
        },
      ],
    ];
    for (const [kind, spec] of specs) {
      expect(validateCustomDiagram(kind, spec).valid).toBe(true);
      const d = drawDiagram(kind, spec, 'light');
      checkInvariants(d);
      expect(d.svg).toMatch(/NaN|Infinity/);
      await renderPng(d.svg);
    }
  });

  it('invisible and bidi code points beyond the first list are rejected', () => {
    for (const c of [0x61c, 0x180e, 0x2060, 0x2064, 0xe0001, 0xe007f]) {
      const r = validateCustomDiagram('pyramid', { levels: [{ label: `a${cp(c)}b` }] });
      expect(r.valid, c.toString(16)).toBe(false);
    }
    expect(
      validateCustomDiagram('pyramid', { levels: [{ label: `a${cp(0x1f600)}b` }] }).valid,
    ).toBe(true);
  });

  it('rejected characters never come back raw in error payloads, and slicing keeps surrogate pairs whole', () => {
    const evil = `x${cp(0x202e)}evil`;
    const task = (id: string) => ({ id, label: 'l', start: '2025-01-01' });
    const r = validateCustomDiagram('gantt', {
      sections: [{ name: 's', tasks: [task(evil), task(evil)] }],
    });
    expect(r.valid).toBe(false);
    const text = JSON.stringify(!r.valid && r.issues);
    expect(text).not.toContain(cp(0x202e));
    expect(text).toContain('\\u{202e}');
    const long = 'a'.repeat(79) + cp(0x1f600) + 'tail'.repeat(10) + cp(0);
    const r2 = validateCustomDiagram('pyramid', { levels: [{ label: long }] });
    expect(r2.valid).toBe(false);
    for (const i of !r2.valid ? r2.issues : []) {
      const got = String(i.got);
      expect(Buffer.from(got, 'utf8').toString('utf8')).toBe(got); // no lone surrogate
    }
  });

  it('a whitespace-only timeline text shows the label; whitespace-only message text draws no empty line', () => {
    const d = drawDiagram('timeline', { events: [{ label: '2024', text: '   ' }] }, 'light');
    expect(d.texts.map((t) => t.text)).toEqual(['2024', '2024']);
    const s = drawDiagram(
      'sequence',
      { participants: [{ id: 'a' }, { id: 'b' }], messages: [{ from: 'a', to: 'b', text: '  ' }] },
      'light',
    );
    expect(s.texts.every((t) => t.text.length > 0)).toBe(true);
  });

  it('a self-message must end before the next lifeline (the recorded box is the real limit)', () => {
    const long = 'word '.repeat(40).trim();
    const d = drawDiagram(
      'sequence',
      {
        participants: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
        messages: [
          { from: 'a', to: 'a', text: long },
          { from: 'a', to: 'c', text: 'x' },
        ],
      },
      'light',
    );
    checkInvariants(d);
    const lifelineB = /<line x1="([\d.]+)"[^>]*stroke-dasharray="5 4"/g;
    const xs = [...d.svg.matchAll(lifelineB)].map((m) => Number(m[1]));
    const text = d.texts.find((t) => t.within && t.text.startsWith('word'))!;
    const dx = Number(/translate\(([-\d.]+) /.exec(d.svg)?.[1] ?? 0); // texts are recorded after the origin shift
    expect(text.rect.x + text.rect.w).toBeLessThan(xs[1]! + dx + 0.01);
  });

  it('railroad boxes have unique ids even when terminals repeat', () => {
    const t = { type: 'terminal', text: 'a' };
    const d = drawDiagram(
      'railroad',
      { rules: [{ name: 'r', body: { type: 'sequence', items: [t, t, t] } }] },
      'light',
    );
    const ids = d.boxes.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
