// docs:gate (R10, R12, R15 and red flags of all guards). Plan: docs/plans/docs-guards.md.
import { rmSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BIDI,
  HIDDEN_RE,
  PAGE,
  SECRETS,
  type GateInput,
  both,
  exists,
  gateEnv,
  gateRun,
  lastLine,
  lines,
  lockBank,
  mkTree,
  outsideUnchanged,
  pageText,
  put,
  readText,
  run,
  snapshot,
  useTrees,
  writeGateInput,
  writeManifest,
} from '../helpers/docs-guards.ts';

useTrees();

const PACKET = 'docs/site/_gate/p1.md';

function env(mut?: (i: GateInput, root: string) => void) {
  const t = mkTree();
  const input = gateEnv(t.root);
  mut?.(input, t.root);
  return { t, input };
}
const gate = (mut?: (i: GateInput, root: string) => void, extra: string[] = []) => {
  const { t, input } = env(mut);
  return { t, r: gateRun(t, input, extra) };
};

describe('docs:gate pass', () => {
  it('a clean input passes, writes the packet and nothing else', () => {
    const { t, input } = env();
    const before = snapshot(t.base);
    const r = gateRun(t, input);
    expect(r.status, both(r)).toBe(0);
    expect(lastLine(r.stdout)).toBe('docs:gate ok');
    const after = snapshot(t.base);
    const added = Object.keys(after).filter(
      (k) => !(k in before) && !k.endsWith('gate-input.json'),
    );
    expect(added.filter((k) => !k.startsWith('root/docs/site/_gate'))).toEqual([]);
    expect(readText(t.root, PACKET)).toMatch(/PASS/);
    expect(readText(t.root, PACKET)).not.toMatch(/FAIL/);
  });

  it('is deterministic: the same input gives identical packet bytes and stdout', () => {
    const { t, input } = env();
    const a = gateRun(t, input);
    const p1 = readText(t.root, PACKET);
    rmSync(`${t.root}/${PACKET}`);
    const b = gateRun(t, input);
    expect(a.stdout).toBe(b.stdout);
    expect(readText(t.root, PACKET)).toBe(p1);
  });

  it('the default seed is the phase id', () => {
    const { t, input } = env();
    gateRun(t, input);
    const p1 = readText(t.root, PACKET);
    rmSync(`${t.root}/${PACKET}`);
    gateRun(t, input, ['--seed', 'p1']);
    expect(readText(t.root, PACKET)).toBe(p1);
  });

  it('a metric below target is shown, not a flag', () => {
    const { t, r } = gate((i) => {
      i.metrics = [{ id: 'M1', name: 'acc', value: 0.5, n: 30, op: '>=', target: 0.97 }];
    });
    expect(r.status, both(r)).toBe(0);
    const packet = readText(t.root, PACKET);
    expect(packet).toContain('M1');
    expect(packet).toContain('0.5');
    expect(packet).toContain('30');
  });

  it('a delta smaller than the noise floor prints "no change"', () => {
    const { t } = gate((i) => {
      i.metrics = [
        {
          id: 'M1',
          name: 'acc',
          value: 0.97,
          n: 30,
          op: '>=',
          target: 0.9,
          previous: 0.96,
          noise: 0.03,
        },
      ];
    });
    expect(readText(t.root, PACKET)).toContain('no change');
  });

  it('a delta above the noise floor is not "no change"', () => {
    const { t } = gate((i) => {
      i.metrics = [
        {
          id: 'M1',
          name: 'acc',
          value: 0.99,
          n: 30,
          op: '>=',
          target: 0.9,
          previous: 0.8,
          noise: 0.03,
        },
      ];
    });
    expect(readText(t.root, PACKET)).not.toContain('no change');
  });

  it('open LOW findings and closed HIGH findings are not flags', () => {
    const { r } = gate((i) => {
      i.findings = [
        { id: 'F1', severity: 'LOW', owner: 'mcp', title: 'a', status: 'open' },
        { id: 'F2', severity: 'HIGH', owner: 'workflow', title: 'b', status: 'closed' },
        { id: 'F3', severity: 'MEDIUM', owner: 'mcp', title: 'c', status: 'closed' },
      ];
    });
    expect(r.status).toBe(0);
  });

  it('cost just under 1.4 x estimate is not a flag', () => {
    const { r } = gate((i) => {
      i.cost = { estimate: 1000, used: 1399 };
    });
    expect(r.status).toBe(0);
  });

  it('packet has no absolute paths of the machine', () => {
    const { t } = gate();
    expect(readText(t.root, PACKET)).not.toContain(t.root);
    expect(readText(t.root, PACKET)).not.toMatch(/\/Users\/|\/home\//);
  });
});

describe('docs:gate red flags', () => {
  const flagged = (key: string, mut: (i: GateInput, root: string) => void) => {
    const { t, r } = gate(mut);
    expect(r.status, both(r)).toBe(1);
    expect(lastLine(r.stdout)).toMatch(/^docs:gate FAIL \(\d+\)$/);
    const packet = readText(t.root, PACKET);
    expect(packet).toContain(key);
    expect(packet).toMatch(/FAIL/);
    return { t, r, packet };
  };

  it('R1:claims for an unverified claim', () => {
    flagged('R1:claims', (_i, root) => {
      put(root, PAGE, pageText([['bad', '`src/x.ts:2`', '`nothere`']]));
      writeManifest(root, [PAGE]);
    });
  });

  it('R2:stale for a changed cited file', () => {
    flagged('R2:stale', (_i, root) =>
      put(root, 'src/x.ts', '// changed\nexport function foo() {}\nx\ny\nexport const baz = 1;\n'),
    );
  });

  it('R2:stale when no change but the manifest hash is wrong', () => {
    flagged('R2:stale', (_i, root) => {
      put(
        root,
        'docs/site/manifest.json',
        JSON.stringify({
          version: 1,
          pages: [{ page: PAGE, cited: [{ path: 'src/x.ts', sha256: 'e'.repeat(64) }] }],
        }),
      );
    });
  });

  it('R3:budget at exactly 1.4 x', () => {
    flagged('R3:budget', (i) => {
      i.cost = { estimate: 1000, used: 1400 };
    });
  });

  it.each(['aws key', 'private key header', 'email', 'unix home'])(
    'R5:leaks for %s in the docs',
    (kind) => {
      const { packet, r } = flagged('R5:leaks', (_i, root) =>
        put(root, 'docs/site/leak.md', `x ${SECRETS[kind]}\n`),
      );
      expect(both(r)).not.toContain(SECRETS[kind]);
      expect(packet).not.toContain(SECRETS[kind]);
    },
  );

  it.each([
    ['missing report', undefined],
    ['other last line', 'docs:isolation FAIL (2)\n'],
    ['ok not on the last line', 'docs:isolation ok\nextra\n'],
    ['empty', ''],
  ])('R6:isolation: %s', (_n, text) => {
    flagged('R6:isolation', (_i, root) => {
      if (text === undefined) rmSync(`${root}/docs/site/_trace/isolation.txt`);
      else put(root, 'docs/site/_trace/isolation.txt', text);
    });
  });

  it('R7:bank for an unlocked bank', () => {
    flagged('R7:bank', (_i, root) => rmSync(`${root}/docs/site/questions.json.sha256`));
  });

  it('R7:bank for a changed bank', () => {
    flagged('R7:bank', (_i, root) => put(root, 'docs/site/questions.json', '[{"q":"changed"}]\n'));
  });

  it('R7:bank for a missing bank file', () => {
    flagged('R7:bank', (_i, root) => rmSync(`${root}/docs/site/questions.json`));
  });

  it.each(['HIGH', 'MEDIUM'])('R10:finding:F9 for an open %s finding', (severity) => {
    flagged('R10:finding:F9', (i) => {
      i.findings.push({ id: 'F9', severity, owner: 'workflow', title: 'broken', status: 'open' });
    });
  });

  it('R12:metric:M7 for a metric with n = 0', () => {
    flagged('R12:metric:M7', (i) => {
      i.metrics.push({ id: 'M7', name: 'x', value: 0, n: 0, op: '>=', target: 0.5 });
    });
  });

  it('R15:missing:<path> for a missing diagram', () => {
    flagged('R15:missing:docs/site/img/gone.png', (i) => {
      i.diagrams.push('docs/site/img/gone.png');
    });
  });

  it('every flag is listed, not only the first', () => {
    const { t } = gate((i) => {
      i.cost = { estimate: 10, used: 100 };
      i.diagrams.push('docs/site/img/gone.png');
    });
    const packet = readText(t.root, PACKET);
    expect(packet).toContain('R3:budget');
    expect(packet).toContain('R15:missing:docs/site/img/gone.png');
  });

  it('red flags come before the metrics in the packet', () => {
    const { t } = gate((i) => {
      i.cost = { estimate: 10, used: 100 };
    });
    const packet = readText(t.root, PACKET);
    expect(packet.indexOf('R3:budget')).toBeLessThan(packet.indexOf('M1'));
  });
});

describe('docs:gate overrides', () => {
  const withOverride = (o: Array<Record<string, unknown>>) =>
    gate((i) => {
      i.cost = { estimate: 10, used: 100 };
      i.overrides = o;
    });

  it('every flag overridden with a non-empty reason is PASS (overridden), reasons listed', () => {
    const { t, r } = withOverride([
      { key: 'R3:budget', reason: 'owner accepted the overrun', by: 'owner' },
    ]);
    expect(r.status, both(r)).toBe(0);
    const packet = readText(t.root, PACKET);
    expect(packet).toContain('PASS (overridden)');
    expect(packet).toContain('owner accepted the overrun');
  });

  it.each([
    ['empty reason', [{ key: 'R3:budget', reason: '', by: 'owner' }]],
    ['blank reason', [{ key: 'R3:budget', reason: '   ', by: 'owner' }]],
    ['other key', [{ key: 'R5:leaks', reason: 'because', by: 'owner' }]],
    ['prefix of the key', [{ key: 'R3', reason: 'because', by: 'owner' }]],
    ['no overrides', []],
  ])('%s still fails', (_n, o) => {
    const { r } = withOverride(o);
    expect(r.status).toBe(1);
  });

  it('one override does not cover a second flag', () => {
    const { r } = gate((i) => {
      i.cost = { estimate: 10, used: 100 };
      i.diagrams.push('docs/site/img/gone.png');
      i.overrides = [{ key: 'R3:budget', reason: 'ok', by: 'owner' }];
    });
    expect(r.status).toBe(1);
  });

  it('an override for a key that is not flagged changes nothing', () => {
    const { t, r } = gate((i) => {
      i.overrides = [{ key: 'R3:budget', reason: 'unused', by: 'owner' }];
    });
    expect(r.status).toBe(0);
    expect(readText(t.root, PACKET)).not.toContain('PASS (overridden)');
  });
});

describe('docs:gate refusals (exit 2, nothing written)', () => {
  const refuse = (input: unknown | string, extra: string[] = []) => {
    const t = mkTree();
    gateEnv(t.root);
    writeGateInput(t.root, input);
    const before = snapshot(t.base);
    const r = run('gate', ['--phase', 'p1', '--input', 'gate-input.json', ...extra], {
      root: t.root,
    });
    expect(r.status, both(r)).toBe(2);
    expect(r.stderr).toMatch(/^R\d+ cannot run: /m);
    expect(snapshot(t.base)).toEqual(before);
    expect(exists(t.root, PACKET)).toBe(false);
    return r;
  };
  const base = (mut: (i: GateInput) => void): GateInput => {
    const t = mkTree();
    const i = gateEnv(t.root);
    mut(i);
    return i;
  };

  it('a finding without an owner (R10)', () => {
    const r = refuse(
      base((i) => i.findings.push({ id: 'F2', severity: 'LOW', title: 'x', status: 'open' })),
    );
    expect(r.stderr).toMatch(/^R10 cannot run/m);
  });

  it.each(['', 'both', 'MCP', 'other', null, 5])('a finding with owner %j (R10)', (owner) => {
    refuse(
      base((i) =>
        i.findings.push({ id: 'F2', severity: 'LOW', owner, title: 'x', status: 'open' }),
      ),
    );
  });

  it('a finding with an unknown severity or status', () => {
    refuse(
      base((i) =>
        i.findings.push({
          id: 'F2',
          severity: 'CRITICAL',
          owner: 'mcp',
          title: 'x',
          status: 'open',
        }),
      ),
    );
    refuse(
      base((i) =>
        i.findings.push({ id: 'F2', severity: 'LOW', owner: 'mcp', title: 'x', status: 'maybe' }),
      ),
    );
  });

  it.each([undefined, -1, 1.5, '30', null, NaN])('a metric with n = %j (R12)', (n) => {
    const r = refuse(
      base((i) => {
        i.metrics = [{ id: 'M1', name: 'rate', value: 0.97, n, op: '>=', target: 0.9 }];
      }),
    );
    expect(r.stderr).toMatch(/^R12 cannot run/m);
  });

  it.each([[[]], [undefined]])('empty or missing metrics is refused (R12): %j', (m) => {
    const r = refuse(
      base((i) => {
        (i as unknown as Record<string, unknown>).metrics = m;
      }),
    );
    expect(r.stderr).toMatch(/^R12 cannot run: no metrics/m);
  });

  it('--require refuses a missing metric id and accepts present ones', () => {
    const t = env();
    const missing = gateRun(t.t, t.input, ['--require', 'M1,M9']);
    expect(missing.status).toBe(2);
    expect(missing.stderr).toMatch(/^R12 cannot run: required metric missing/m);
    const t2 = env();
    expect(gateRun(t2.t, t2.input, ['--require', 'M1']).status).toBe(0);
    const t3 = env();
    expect(gateRun(t3.t, t3.input, ['--require', '']).status).toBe(2);
  });

  it('a metric without a value or id', () => {
    refuse(base((i) => (i.metrics = [{ id: 'M1', name: 'x', n: 3, op: '>=', target: 1 }])));
    refuse(base((i) => (i.metrics = [{ name: 'x', value: 1, n: 3, op: '>=', target: 1 }])));
  });

  it('invalid JSON, a non-object, an unknown version', () => {
    refuse('{not json');
    refuse('[]');
    refuse('null');
    refuse(base((i) => (i.version = 2)));
    refuse(base((i) => ((i as Record<string, unknown>).version = '1')));
  });

  it('a missing input file', () => {
    const t = mkTree();
    gateEnv(t.root);
    const before = snapshot(t.base);
    const r = run('gate', ['--phase', 'p1', '--input', 'nope.json'], { root: t.root });
    expect(r.status).toBe(2);
    expect(snapshot(t.base)).toEqual(before);
  });

  it('missing --phase or --input', () => {
    const t = mkTree();
    gateEnv(t.root);
    writeGateInput(
      t.root,
      base(() => undefined),
    );
    expect(run('gate', ['--input', 'gate-input.json'], { root: t.root }).status).toBe(2);
    expect(run('gate', ['--phase', 'p1'], { root: t.root }).status).toBe(2);
  });

  it.each(['../x', 'a/b', '-x', '', 'A b', 'x'.repeat(200)])('bad phase id %j', (phase) => {
    const t = mkTree();
    gateEnv(t.root);
    writeGateInput(
      t.root,
      base(() => undefined),
    );
    const before = snapshot(t.base);
    const r = run('gate', ['--phase', phase, '--input', 'gate-input.json'], { root: t.root });
    expect(r.status).toBe(2);
    expect(snapshot(t.base)).toEqual(before);
  });

  it.each([
    [['--out', '../escape.md']],
    [['--out', '/tmp/diagram-gate-escape.md']],
    [['--out', '--seed']],
    [['--bogus']],
    [['--seed']],
    [['--out', 'docs/site/_gate/../../../escape.md']],
  ])('bad option %j writes nothing outside the root', (extra) => {
    const t = mkTree();
    gateEnv(t.root);
    writeGateInput(
      t.root,
      base(() => undefined),
    );
    const before = snapshot(t.base);
    const r = run('gate', ['--phase', 'p1', '--input', 'gate-input.json', ...extra], {
      root: t.root,
    });
    expect(r.status).toBe(2);
    expect(outsideUnchanged(t, before)).toBe(true);
    expect(exists(t.root, PACKET)).toBe(false);
  });

  it.each([
    ['banks', (i: GateInput) => (i.banks = ['../outside.json'])],
    ['manifest', (i: GateInput) => (i.manifest = '../outside.json')],
    ['isolationReport', (i: GateInput) => (i.isolationReport = '/etc/hosts')],
    ['diagrams', (i: GateInput) => (i.diagrams = ['../outside.png'])],
    ['banks with hidden char', (i: GateInput) => (i.banks = [`docs/site/q${BIDI}.json`])],
  ])('input path escaping the root: %s', (_n, mut) => {
    const r = refuse(base(mut));
    expect(both(r)).not.toMatch(HIDDEN_RE);
  });

  it('a stale or unreadable manifest that cannot be parsed is exit 2, not a pass', () => {
    const t = mkTree();
    const input = gateEnv(t.root);
    put(t.root, 'docs/site/manifest.json', 'garbage');
    const r = gateRun(t, input);
    expect(r.status).toBe(2);
  });

  it('a symlink under docs/site makes the leak scan unable to verify (exit 2, no packet)', async () => {
    const { symlinkSync } = await import('node:fs');
    const t = mkTree();
    const input = gateEnv(t.root);
    symlinkSync('a.png', `${t.root}/docs/site/img/link.png`);
    const r = gateRun(t, input);
    expect(r.status).toBe(2);
    expect(exists(t.root, PACKET)).toBe(false);
  });

  it('prototype keys as ids and as input keys do not crash the gate', () => {
    const { t } = env();
    const input = {
      ...gateEnv(mkTree().root),
      metrics: [
        { id: '__proto__', name: 'x', value: 1, n: 3, op: '>=', target: 1 },
        { id: 'constructor', name: 'y', value: 1, n: 3, op: '>=', target: 1 },
      ],
      findings: [{ id: 'toString', severity: 'LOW', owner: 'mcp', title: 't', status: 'open' }],
    };
    const text = JSON.stringify(input).slice(0, -1) + ',"__proto__":{"findings":[{"owner":"x"}]}}';
    writeGateInput(t.root, text);
    const r = run('gate', ['--phase', 'p1', '--input', 'gate-input.json'], { root: t.root });
    expect(r.signal).toBeNull();
    expect([0, 1, 2]).toContain(r.status);
    expect(r.stderr).not.toMatch(/at .*\.ts:\d+/);
  });
});

describe('docs:gate packet size (R15)', () => {
  const many = (n: number, status: 'open' | 'closed', severity?: string) =>
    Array.from({ length: n }, (_v, k) => ({
      id: `F${k}`,
      severity: severity ?? (['HIGH', 'MEDIUM', 'LOW'] as const)[k % 3],
      owner: k % 2 === 0 ? 'mcp' : 'workflow',
      title: `finding number ${k} with a moderately long descriptive title text`,
      status,
    }));

  it('200 closed findings fit in a packet under 100 lines and 8,000 bytes', () => {
    const { t, r } = gate((i) => {
      i.findings = many(200, 'closed');
    });
    expect(r.status, both(r)).toBe(0);
    const packet = readText(t.root, PACKET);
    expect(lines(packet).length).toBeLessThan(100);
    expect(Buffer.byteLength(packet)).toBeLessThan(8000);
  });

  it('200 open HIGH/MEDIUM findings: a capped packet (FAIL) or a refusal, never an oversize packet', () => {
    const { t, r } = gate((i) => {
      i.findings = many(200, 'open', 'HIGH');
    });
    if (r.status === 2) {
      expect(exists(t.root, PACKET)).toBe(false);
    } else {
      expect(r.status).toBe(1);
      const packet = readText(t.root, PACKET);
      expect(lines(packet).length).toBeLessThan(100);
      expect(Buffer.byteLength(packet)).toBeLessThan(8000);
    }
  });

  it('findings are split into mcp and workflow lists, at most 12 lines each, others counted', () => {
    const { t } = gate((i) => {
      i.findings = many(60, 'open', 'LOW').concat(
        Array.from({ length: 30 }, (_v, k) => ({
          id: `H${k}`,
          severity: 'HIGH',
          owner: 'mcp',
          title: `high ${k}`,
          status: 'closed',
        })),
      );
    });
    const packet = readText(t.root, PACKET);
    expect(packet).toMatch(/mcp/i);
    expect(packet).toMatch(/workflow/i);
    expect(lines(packet).filter((l) => /finding number \d+/.test(l)).length).toBeLessThanOrEqual(
      24,
    );
  });

  it('a very long title is cut and the packet stays within the cap', () => {
    const { t, r } = gate((i) => {
      i.findings = [
        { id: 'F1', severity: 'LOW', owner: 'mcp', title: 'x'.repeat(100_000), status: 'open' },
      ];
    });
    if (r.status !== 2) {
      expect(Buffer.byteLength(readText(t.root, PACKET))).toBeLessThan(8000);
    }
  });

  it('hidden characters in titles are not copied raw into the packet', () => {
    const { t, r } = gate((i) => {
      i.findings = [
        { id: 'F1', severity: 'HIGH', owner: 'mcp', title: `evil${BIDI}title`, status: 'open' },
      ];
    });
    expect([1, 2]).toContain(r.status);
    if (exists(t.root, PACKET)) expect(readText(t.root, PACKET)).not.toMatch(HIDDEN_RE);
    expect(both(r)).not.toMatch(HIDDEN_RE);
  });

  it('samples at most 10 claims and 5 diagrams, chosen by the seed', () => {
    const { t } = gate((i, root) => {
      const rows = Array.from(
        { length: 40 },
        (_v, k) => [`claim ${k}`, '`src/x.ts:2`', '`foo`'] as [string, string, string],
      );
      put(root, PAGE, pageText(rows));
      writeManifest(root, [PAGE]);
      for (let k = 0; k < 12; k++) put(root, `docs/site/img/d${k}.png`, `PNGFAKE${k}\n`);
      i.diagrams = Array.from({ length: 12 }, (_v, k) => `docs/site/img/d${k}.png`);
      lockBank(root, 'docs/site/questions.json');
    });
    const packet = readText(t.root, PACKET);
    expect(lines(packet).length).toBeLessThan(100);
    expect((packet.match(/claim \d+/g) ?? []).length).toBeLessThanOrEqual(10 * 2);
    expect((packet.match(/d\d+\.png/g) ?? []).length).toBeLessThanOrEqual(5 * 2);
  });
});
