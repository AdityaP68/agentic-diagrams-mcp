// Cap pre-check of the draw block on raw input. It throws DiagramError, so it lives outside the Graph IR folder
// (src/ir imports nothing else of ours); the schema's own caps are in src/ir/draw.ts.
import { DiagramError } from '../errors.ts';
import { isObj, MAX_DRAW_ITEMS, MAX_DRAW_TEXT_BYTES, utf8Bytes, type Counter } from '../ir/draw.ts';

/** Same error as `assertWithin` in the sandbox. */
function assertWithin(what: string, n: number, max: number): void {
  if (n > max)
    throw new DiagramError('LIMIT_EXCEEDED', `${what} ${n} exceeds limit ${max}`, {
      expected: `<= ${max}`,
      got: n,
      hint: 'collapse, filter or focus the graph first (transform_graph)',
    });
}

function text(c: Counter, v: unknown): void {
  if (typeof v !== 'string') return;
  c.bytes += utf8Bytes(v);
  check(c);
}
function check(c: Counter): void {
  assertWithin('draw items', c.items, MAX_DRAW_ITEMS);
  assertWithin('draw text bytes', c.bytes, MAX_DRAW_TEXT_BYTES);
}

/**
 * Cap pre-check on the raw (untrusted, count-capped) input, before the schema runs: stops at the first cap crossed
 * with LIMIT_EXCEEDED. Counts only string values of the six text fields; anything malformed is left to zod.
 */
export function assertDrawBudget(raw: unknown): void {
  if (!isObj(raw)) return;
  const c: Counter = { items: 0, bytes: 0 };
  const g = raw.draw;
  if (isObj(g)) {
    c.items++;
    text(c, g.title);
    text(c, g.takeaway);
    check(c);
    if (Array.isArray(g.notes))
      for (const note of g.notes) {
        c.items++;
        if (isObj(note)) text(c, note.text);
        check(c);
      }
  }
  if (Array.isArray(raw.nodes))
    for (const n of raw.nodes) {
      if (!isObj(n) || !isObj(n.draw)) continue;
      c.items++;
      text(c, n.draw.subtitle);
      text(c, n.draw.description);
      text(c, n.draw.badge);
      check(c);
    }
  if (Array.isArray(raw.edges))
    for (const e of raw.edges) {
      if (!isObj(e) || !isObj(e.draw)) continue;
      c.items++;
      check(c);
    }
}
