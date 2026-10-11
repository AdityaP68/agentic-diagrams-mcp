// The failure record: a failed call leaves one small line (tool, error code, normalized issue patterns) in the day's
// failures.jsonl, so the server can see its own retries. No inputs, no labels, no values; bounded.
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildFailure, issuePattern } from '../../src/record.ts';
import { Sandbox } from '../../src/sandbox.ts';

const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'failures-')));
const when = new Date('2026-10-12T09:30:00+05:30');
const mk = (out: string, layout: 'daily' | 'flat' = 'daily') =>
  new Sandbox({ readRoots: [out], outDir: out, outLayout: layout, now: () => when });

describe('issuePattern', () => {
  it('replaces index numbers and keeps path, expected and nothing else', () => {
    expect(
      issuePattern({ path: 'edges[12].source', expected: 'string', got: 'undefined', hint: 'x' }),
    ).toBe('edges[].source: string');
    expect(
      issuePattern({ path: 'graph.nodes[0][3]', expected: 'Unrecognized keys: "from", "to"' }),
    ).toBe('graph.nodes[][]: Unrecognized keys: "from", "to"');
  });

  it('keeps the names of unrecognized keys but nothing else the message says', () => {
    expect(issuePattern({ path: 'edges[0]', expected: 'Unrecognized key: "color"' })).toBe(
      'edges[]: Unrecognized key: "color"',
    );
    expect(issuePattern({ path: 'a', expected: 'Unrecognized keys: "from", "to"' })).toBe(
      'a: Unrecognized keys: "from", "to"',
    );
    expect(issuePattern({ path: 'a', expected: 'Unrecognized key: "my secret label"' })).toBe(
      'a: Unrecognized key: "?"',
    );
  });

  it('never carries message text: ids named in a message and quotes inside ids cannot get through', () => {
    // the sequence spec's own message lists the participant ids, unquoted
    expect(
      issuePattern({
        path: 'messages[2].to',
        expected: 'must be one of the participant ids (AcmeBank, ProjectFalcon)',
      }),
    ).toBe('messages[].to: invalid');
    // an id with quotes in it defeats any quote stripper
    expect(
      issuePattern({
        path: 'edges[1]',
        expected: 'edge target "x" ACME merger Q3 "y" is not a node',
      }),
    ).toBe('edges[]: invalid');
    expect(issuePattern({ path: 'a', expected: 'x'.repeat(500) })).toBe('a: invalid');
    for (const t of ['string', 'number', 'object', 'array', 'undefined'])
      expect(issuePattern({ path: 'a', expected: t })).toBe(`a: ${t}`);
  });

  it('masks keys that are not schema field names, and everything below a free-form container', () => {
    expect(
      issuePattern({
        path: 'nodes[0].attrs.Project Nightingale acquisition of ACME',
        expected: 'string',
      }),
    ).toBe('nodes[].attrs.*: string');
    expect(issuePattern({ path: 'meta.secretplan.deep.deeper', expected: 'string' })).toBe(
      'meta.*: string',
    );
    expect(issuePattern({ path: 'spec.participants[3].label', expected: 'string' })).toBe(
      'spec.participants[].label: string',
    );
    expect(issuePattern({ path: '(root)', expected: 'object' })).toBe('(root): object');
    expect(issuePattern({ path: '__proto__.x', expected: 'string' })).toBe('*.x: string');
  });

  it('cuts to 80 code points and drops control, bidi and zero-width text', () => {
    const bad = [0x07, 0x202e, 0x200b, 0x2028, 0x7f].map((c) => String.fromCodePoint(c));
    for (const c of bad) expect(issuePattern({ path: 'a', expected: `x${c}y` })).toBeUndefined();
    expect(issuePattern({ path: `a${bad[0]}`, expected: 'x' })).toBeUndefined();
    expect(issuePattern({ path: 'a'.repeat(300), expected: 'x' })!.length).toBeLessThanOrEqual(80);
    expect(
      issuePattern({ path: 'a', expected: String.fromCodePoint(0x1f600).repeat(100) })!.length,
    ).toBeLessThanOrEqual(160);
  });

  it('tolerates missing and hostile fields', () => {
    for (const v of [undefined, null, 3, 'x', {}, { path: 5 }, { path: {}, expected: [] }])
      expect(() => issuePattern(v as never)).not.toThrow();
    expect(issuePattern({ path: '__proto__', expected: 'string' })).toBe('*: string');
  });
});

describe('buildFailure', () => {
  const base = { tool: 'render_graph', error: 'INVALID_INPUT', ms: 3.7, time: when };
  it('has a fixed small shape and no inputs, labels or values', () => {
    const line = buildFailure({
      ...base,
      issues: [
        { path: 'edges[0].source', expected: 'string', got: 'SECRET-LABEL', hint: 'SECRET-HINT' },
      ],
      fixups: ['edge-from-to'],
      client: { name: 'claude-code', version: '2.1' },
    });
    expect(line).toMatchObject({
      v: 1,
      time: '2026-10-12T09:30:00+05:30',
      tool: 'render_graph',
      error: 'INVALID_INPUT',
      ms: 4,
      issues: ['edges[].source: string'],
      fixups: ['edge-from-to'],
      client: { name: 'claude-code', version: '2.1' },
    });
    expect(JSON.stringify(line)).not.toContain('SECRET');
  });

  it('keeps at most 5 distinct issue patterns, in first-seen order', () => {
    const issues = Array.from({ length: 40 }, (_, i) => ({
      path: `edges[${i}].k${i % 7}`,
      expected: 'string',
    }));
    const line = buildFailure({ ...base, issues });
    expect(line.issues).toEqual([
      'edges[].k0: string',
      'edges[].k1: string',
      'edges[].k2: string',
      'edges[].k3: string',
      'edges[].k4: string',
    ]);
  });

  it('is bounded in bytes whatever it is given, and omits empty parts', () => {
    const big = buildFailure({
      ...base,
      tool: 't'.repeat(500),
      issues: Array.from({ length: 100 }, () => ({
        path: 'p'.repeat(400),
        expected: 'e'.repeat(400),
      })),
      fixups: Array.from({ length: 100 }, (_, i) => `fix-${i}`),
    });
    expect(Buffer.byteLength(JSON.stringify(big))).toBeLessThanOrEqual(1_000);
    const plain = buildFailure({ ...base });
    expect(plain).not.toHaveProperty('issues');
    expect(plain).not.toHaveProperty('fixups');
  });

  it('drops an error code that is not a plain code', () => {
    expect(buildFailure({ ...base, error: 'bad code\n' })).not.toHaveProperty('error');
    expect(buildFailure({ ...base, error: undefined })).not.toHaveProperty('error');
  });
});

describe('Sandbox.appendFailure', () => {
  it('writes failures.jsonl in the day folder, one line per call', () => {
    const out = tmp();
    const sb = mk(out);
    sb.appendFailure('{"a":1}');
    sb.appendFailure('{"a":2}');
    const day = readdirSync(out);
    expect(day).toHaveLength(1);
    expect(readFileSync(join(out, day[0]!, 'failures.jsonl'), 'utf8')).toBe('{"a":1}\n{"a":2}\n');
    expect(existsSync(join(out, day[0]!, 'index.jsonl'))).toBe(false);
  });

  it('writes nothing in the flat layout', () => {
    const out = tmp();
    mk(out, 'flat').appendFailure('{"a":1}');
    expect(readdirSync(out)).toEqual([]);
  });

  it('stops at 1 MB per day instead of growing without bound', () => {
    const out = tmp();
    const sb = mk(out);
    const line = JSON.stringify({ pad: 'x'.repeat(9_000) });
    for (let i = 0; i < 200; i++) sb.appendFailure(line);
    const day = readdirSync(out)[0]!;
    const size = readFileSync(join(out, day, 'failures.jsonl')).length;
    expect(size).toBeLessThanOrEqual(1_000_000 + line.length + 1);
    expect(size).toBeGreaterThan(900_000);
  });
});
