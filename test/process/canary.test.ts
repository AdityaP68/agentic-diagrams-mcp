// No id, label, question, SLA, `after` or other spec value reaches checks, warnings or stats (spec sections 3 and 6):
// the CANARY spec holds `zqx` in every id and text field and fires the live rules, through both tools, every audience,
// both themes.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AUDIENCES,
  THEMES,
  allStrings,
  canary,
  finding,
  itemsOf,
  okContent,
  openProcess,
  oracle,
  plain,
  sortedFindings,
  wellFormedChecks,
  type Process,
} from '../helpers/process.ts';

let pr: Process;
beforeAll(async () => {
  pr = await openProcess();
}, 60_000);
afterAll(async () => pr?.close());

const CANARY_WORD = /zqx/i;
const noCanary = (v: unknown, what: string) => {
  for (const s of allStrings(v)) expect(s, what).not.toMatch(CANARY_WORD);
};

const expected = (audience: string) =>
  sortedFindings([
    finding('process-has-start-end', 'nodes'),
    finding('process-gateway-labelled', 'nodes[1].question'),
    finding('process-gateway-labelled', 'flows[1].label'),
    finding('process-gateway-labelled', 'flows[2].label'),
    finding('process-parallel-joined', 'nodes[2]'),
    finding('process-step-verb-object', 'nodes[3].label'),
    finding('process-timer-catching', 'nodes[5]'),
    ...(audience === 'ops' ? [finding('process-wait-has-sla', 'nodes[4].sla')] : []),
    // zqxlong is a task of two words or more: no verb-object item; it has no sla but is not a user task
  ]);

describe('CANARY through validate_diagram', () => {
  for (const audience of AUDIENCES)
    it(`${audience}: the rules fire and no spec text is in the result`, async () => {
      const spec = canary(audience);
      expect(sortedFindings(oracle(spec))).toEqual(expected(audience));
      const sc = okContent(await pr.validate(spec));
      expect(plain(sc.checks.items)).toEqual(expected(audience));
      expect(wellFormedChecks(sc.checks, 100)).toEqual([]);
      expect(JSON.stringify(sc)).not.toMatch(CANARY_WORD);
      noCanary(sc, 'validate result');
      expect(sc.valid).toBe(false);
    });
});

describe('CANARY through render_diagram', () => {
  for (const theme of THEMES)
    for (const audience of AUDIENCES)
      it(`${audience} ${theme}: checks, warnings, stats and file names are free of spec text`, async () => {
        const r = await pr.render(canary(audience), { preview: false, theme });
        const sc = okContent(r);
        noCanary(sc.checks, 'checks');
        noCanary(sc.stats, 'stats');
        for (const w of sc.warnings ?? []) expect(w).not.toMatch(CANARY_WORD);
        expect(JSON.stringify(sc.checks)).not.toMatch(CANARY_WORD);
        expect(JSON.stringify(sc.stats)).not.toMatch(CANARY_WORD);
        for (const f of sc.files) expect(f.path.split('/').pop()).not.toMatch(CANARY_WORD);
        expect(wellFormedChecks(sc.checks, 10, true)).toEqual([]);
        // two errors sort first: has-start-end and timer-catching
        expect(sc.checks.counts.error).toBe(2);
        expect(sc.warnings).toContain('2 check error(s): see checks');
        expect(sc.stats.truncatedLabels).toBeGreaterThan(0);
        expect(sc.checks.total).toBeGreaterThanOrEqual(expected(audience).length + 1);
      });

  it('the clipped WWW label is reported by index', async () => {
    const sc = okContent(await pr.render(canary('business'), { preview: false }));
    expect(itemsOf(sc.checks, 'canvas-text-clipped').map((i) => i.path)).toContain(
      'nodes[8].label',
    );
  });

  it('an INVALID_INPUT for a wrong reference does not echo other spec text', async () => {
    const spec = canary();
    spec.nodes[0].lane = 'nowhere';
    const r = await pr.render(spec, { preview: false });
    expect(r.isError).toBe(true);
    const e = r.structuredContent?.error;
    expect(e?.path).toBe('spec.nodes[0].lane');
    expect(JSON.stringify(e)).not.toMatch(CANARY_WORD);
  });
});
