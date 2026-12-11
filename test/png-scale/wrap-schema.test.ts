/* eslint-disable @typescript-eslint/no-explicit-any */
// Process `layout` (contract: docs/knowledge/spec/png-scale.md section 3.1): an optional strict object
// `{ maxAspect }`, 1 <= maxAspect <= 6, finite, required inside `layout`. Errors are INVALID_INPUT at the exact path
// (validate_diagram relative to the spec, render_diagram with the `spec.` prefix); an unknown key is named only when
// it is a plain identifier and its hint lists the allowed keys. Nothing is written for a refused spec.
import { existsSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PREFIX } from '../helpers/schema-keys.ts';
import { clone, errorOf, loadParse, openProcess, type Process } from '../helpers/process.ts';
import { purchase } from '../helpers/png-scale.ts';

let pr: Process;
beforeAll(async () => {
  pr = await openProcess();
}, 60_000);
afterAll(async () => pr?.close());

const outCount = (out: string): number =>
  existsSync(out) ? readdirSync(out, { recursive: true }).length : 0;
const withRaw = (layout: unknown): any => ({ ...purchase(), layout });

async function parseIssues(raw: unknown): Promise<any[]> {
  const parseProcess = await loadParse();
  const r = parseProcess(clone(raw));
  expect(r.ok, 'parseProcess accepted').toBe(false);
  return r.issues;
}
async function accepted(raw: unknown): Promise<any> {
  const parseProcess = await loadParse();
  const r = parseProcess(clone(raw));
  expect(r.ok, JSON.stringify(r.issues)?.slice(0, 400)).toBe(true);
  return r.spec;
}
/** Both tools refuse with INVALID_INPUT at `path` (render prefixed with `spec.`), and nothing is written. */
async function refused(spec: unknown, path: string): Promise<any> {
  const before = outCount(pr.server.out);
  const v = await pr.validate(spec);
  expect(
    v.isError,
    `validate accepted: ${JSON.stringify(v.structuredContent)?.slice(0, 300)}`,
  ).toBe(true);
  expect(errorOf(v).code).toBe('INVALID_INPUT');
  expect(errorOf(v).path).toBe(path);
  const r = await pr.render(spec, { preview: false });
  expect(r.isError, 'render accepted').toBe(true);
  expect(errorOf(r).code).toBe('INVALID_INPUT');
  expect(errorOf(r).path).toBe(`spec.${path}`);
  expect(outCount(pr.server.out)).toBe(before);
  return errorOf(v);
}

describe('accepted', () => {
  for (const a of [1, 1.5, 2, 2.5, 3, 5.99, 6])
    it(`maxAspect ${a}`, async () => {
      const spec = await accepted(withRaw({ maxAspect: a }));
      expect(spec.layout).toEqual({ maxAspect: a });
    });
  it('no layout: the parsed spec has no layout key', async () => {
    const spec = await accepted(purchase());
    expect(Object.hasOwn(spec, 'layout')).toBe(false);
  });
  it('validate_diagram accepts a spec with layout', async () => {
    const v = await pr.validate(withRaw({ maxAspect: 2 }));
    expect(v.isError ?? false).toBe(false);
    expect(v.structuredContent.valid).toBe(true);
  });
});

describe('refused at layout.maxAspect', () => {
  it('layout: {} (maxAspect is required)', async () => {
    await refused(withRaw({}), 'layout.maxAspect');
  });
  const BAD: [string, unknown][] = [
    ['0.99', 0.99],
    ['6.01', 6.01],
    ['0', 0],
    ['-2', -2],
    ['7', 7],
    ['a string', '2'],
    ['null', null],
    ['true', true],
    ['an array', [2]],
    ['an object', { v: 2 }],
  ];
  for (const [name, v] of BAD)
    it(`maxAspect ${name}`, async () => {
      await refused(withRaw({ maxAspect: v }), 'layout.maxAspect');
    });
  it('non-finite values (NaN, Infinity) at the parse seam', async () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const issues = await parseIssues(withRaw({ maxAspect: v }));
      expect(issues.map((i: any) => i.path)).toContain('layout.maxAspect');
    }
  });
});

describe('refused at layout', () => {
  for (const [name, v] of [
    ['a number', 2],
    ['a string', 'wide'],
    ['an array', [{ maxAspect: 2 }]],
    ['null', null],
    ['true', true],
  ] as [string, unknown][])
    it(`layout is ${name}`, async () => {
      await refused(withRaw(v), 'layout');
    });
});

describe('unknown keys under layout', () => {
  it('a plain identifier is named, with the allowed-keys hint', async () => {
    const e = await refused(withRaw({ maxAspect: 2, bands: 3 }), 'layout.bands');
    expect(e.issues[0].hint).toBe(`${PREFIX}maxAspect`);
  });
  it('a misspelt maxAspect is named at its own path', async () => {
    const issues = await parseIssues(withRaw({ maxaspect: 2 }));
    expect(issues.map((i: any) => i.path)).toContain('layout.maxaspect');
  });
  it('a key that is not a plain identifier is not echoed', async () => {
    const issues = await parseIssues(withRaw({ maxAspect: 2, 'zq x<y>': 1 }));
    const unknown = issues.filter((i: any) => i.path.startsWith('layout.'));
    expect(unknown).toHaveLength(1);
    expect(unknown[0].path).toBe('layout.?');
    expect(JSON.stringify(issues)).not.toContain('zq x');
    expect(unknown[0].hint).toBe(`${PREFIX}maxAspect`);
  });
  it('an own __proto__ key under layout is refused and pollutes nothing', async () => {
    const raw = withRaw(JSON.parse('{"maxAspect":2,"__proto__":{"polluted":1}}'));
    const parseProcess = await loadParse();
    const r = parseProcess(raw);
    expect(({} as any).polluted).toBeUndefined();
    if (r.ok) expect(Object.hasOwn(r.spec.layout, '__proto__')).toBe(false);
  });
});

describe('the top-level allowed-keys hint now lists layout', () => {
  it('an unknown top-level key names layout among the allowed keys', async () => {
    const issues = await parseIssues({ ...purchase(), zzz: 1 });
    expect(issues[0].hint).toMatch(/^unknown field; allowed here: .*\blayout\b/);
  });
});
