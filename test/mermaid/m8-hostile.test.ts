// Hostile-input tests: user text must never change the STRUCTURE of the emitted Mermaid (same line count and
// statement kinds as harmless text), and the validator must reject injected statements.
import { describe, expect, it } from 'vitest';
import { exportMermaid, MERMAID_TYPES, type MermaidTypeId } from '../../src/mermaid/index.ts';
import { validateMermaid, type Family } from '../../src/mermaid/validate.ts';
import { config } from '../helpers/m8-config.ts';
import { FIXTURES } from '../helpers/m8-fixtures.ts';

import { HOSTILE, cp, isCtl, noCtl } from '../helpers/m8-hostile.ts';

const ID_KEYS = new Set(['id', 'source', 'target', 'group', 'parent', 'from', 'to', 'over']);
const TEXT_KEYS = new Set([
  'label',
  'text',
  'title',
  'comment',
  'assigned',
  'ticket',
  'tag',
  'low',
  'high',
  'topRight',
  'topLeft',
  'bottomLeft',
  'bottomRight',
  'description',
  'technology',
  'actors',
  'name',
  'type',
]);
// strict-identifier fields that cannot carry hostile text (rejected by the spec instead)
const SKIP: Partial<Record<MermaidTypeId, string[]>> = {
  'git-graph': ['name', 'branch', 'type'],
  'user-journey': ['type'],
};

function taint(v: unknown, id: string, text: string, skip: Set<string>, key = ''): unknown {
  if (typeof v === 'string') {
    if (skip.has(key)) return v;
    if (ID_KEYS.has(key)) return id + v;
    if (TEXT_KEYS.has(key)) return text + v;
    return v;
  }
  if (Array.isArray(v)) return v.map((x) => taint(x, id, text, skip, key));
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, taint(x, id, text, skip, k)]));
  return v;
}

// text-leading families have user text as the first token of a line: compare line counts only
const LEADING = new Set<Family>(['timeline', 'gantt', 'journey', 'quadrant', 'er']);
const kinds = (text: string) =>
  text
    .split('\n')
    .map((l) => /^\s*([A-Za-z_*[\]-]+)/.exec(l)?.[1] ?? '')
    .join('|');

function export_(type: MermaidTypeId, spec: unknown) {
  return exportMermaid({ type, spec, direction: FIXTURES[type].direction, config });
}

describe('hostile text never changes the structure', () => {
  for (const type of MERMAID_TYPES) {
    it(type, () => {
      const skip = new Set(SKIP[type] ?? []);
      const base = FIXTURES[type].spec;
      const benign = export_(type, taint(base, 'zz', 'zz ', skip));
      for (const h of HOSTILE) {
        const r = export_(type, taint(base, noCtl(h), h, skip));
        expect(r.validate.ok, `${type}: ${JSON.stringify(h)}`).toBe(true);
        expect(r.text.split('\n').length, JSON.stringify(h)).toBe(benign.text.split('\n').length);
        if (!LEADING.has(r.family))
          expect(kinds(r.text), JSON.stringify(h)).toBe(kinds(benign.text));
        for (const line of r.text.split('\n')) {
          const t = line.trim();
          expect(t).not.toMatch(
            /^(click|%%|---|style|link|href|call|callback|linkStyle|accTitle|accDescr)\b/,
          );
          expect(t).not.toMatch(/^%%/);
        }
        expect(r.text).not.toMatch(/javascript:|<script|<br|%%/i);
        for (const ch of r.text.replace(/\n/g, '')) expect(isCtl(ch)).toBe(false);
        expect(r.text).not.toContain(cp(0x202e));
      }
    });
  }

  it('a 2000-character text is capped at 200 characters and reported', () => {
    for (const type of ['flowchart', 'sequence', 'timeline'] as const) {
      const r = export_(
        type,
        taint(FIXTURES[type].spec, 'zz', 'x'.repeat(1900), new Set(['name'])),
      );
      expect(r.truncated).toContain('labels');
      expect(r.warnings.join('|')).toMatch(/truncated to 200/);
      expect(Math.max(...r.text.split('\n').map((l) => l.length))).toBeLessThan(500);
    }
  });

  it('IR kind and edge kind strings are never emitted', () => {
    const kind = 'EVIL_KIND_"]%%';
    const g = {
      version: 1,
      nodes: [
        { id: 'a', kind },
        { id: 'b', kind },
      ],
      edges: [{ source: 'a', target: 'b', kind }],
    };
    for (const type of [
      'flowchart',
      'state-machine',
      'class-diagram',
      'c4-context',
      'mind-map',
    ] as const) {
      const r = export_(type, g);
      expect(r.text).not.toContain('EVIL');
    }
  });

  it('hostile class member names, types and parameters stay inside one line', () => {
    const attrs: Record<string, string> = {};
    HOSTILE.forEach((h, i) => {
      attrs[`field:${h.slice(0, 30)}${i}`] = h;
      attrs[`method:+${h.slice(0, 30)}${i}(${h.slice(0, 30)})`] = h;
    });
    const r = export_('class-diagram', { version: 1, nodes: [{ id: 'A', attrs }], edges: [] });
    expect(r.validate.ok).toBe(true);
    const memberLines = r.text.split('\n').filter((l) => l.startsWith('    n0 : '));
    expect(memberLines.length).toBe(50);
    expect(r.truncated).toContain('members');
  });

  it('hostile ER attribute identifiers are sanitized to identifiers', () => {
    const attributes = HOSTILE.map((h) => ({ type: h, name: `${h}n`, comment: h }));
    const r = export_('er-diagram', {
      entities: [{ id: 'e', attributes }],
      relationships: [],
    });
    expect(r.validate.ok).toBe(true);
    expect(r.warnings.join('|')).toMatch(/sanitized/);
    expect(r.text.split('\n')).toHaveLength(HOSTILE.length + 4);
  });

  it('hostile line-leading words are guarded', () => {
    const r = export_('timeline', {
      events: ['title', 'section', 'End', 'click', '- dash', '%% x', 'x-axis'].map((label) => ({
        label,
        text: 't',
      })),
    });
    expect(r.validate.ok).toBe(true);
    expect(r.text.split('\n').filter((l) => /^ {4}'/.test(l))).toHaveLength(6);
    expect(r.warnings.join('|')).toMatch(/apostrophe/);
  });
});

describe('the validator rejects injected or broken source', () => {
  const FAMILY: Record<MermaidTypeId, Family> = {
    flowchart: 'flowchart',
    'state-machine': 'state',
    'class-diagram': 'class',
    'er-diagram': 'er',
    'c4-context': 'c4Context',
    'c4-container': 'c4Container',
    'c4-component': 'c4Component',
    sequence: 'sequence',
    gantt: 'gantt',
    timeline: 'timeline',
    roadmap: 'gantt',
    kanban: 'kanban',
    'quadrant-chart': 'quadrant',
    'user-journey': 'journey',
    'mind-map': 'mindmap',
    'git-graph': 'gitgraph',
  };
  const good = (t: MermaidTypeId) => export_(t, FIXTURES[t].spec).text;
  const mutations: [string, (s: string) => string][] = [
    ['click directive', (s) => `${s}    click n0 "javascript:alert(1)"\n`],
    ['init directive', (s) => `${s}    %%{init: {"securityLevel":"loose"}}%%\n`],
    ['comment', (s) => `${s}    %% hi\n`],
    ['frontmatter', (s) => `${s}---\n`],
    ['html', (s) => `${s}    <script>x</script>\n`],
    ['wrong header', (s) => `graph TD\n${s.slice(s.indexOf('\n') + 1)}`],
    ['no trailing newline', (s) => s.slice(0, -1)],
    ['blank line', (s) => s.replace('\n', '\n\n')],
    ['tab', (s) => s.replace('\n    ', '\n\t')],
    ['trailing space', (s) => s.replace('\n', ' \n')],
    ['crlf', (s) => s.replace('\n', '\r\n')],
    ['unknown statement', (s) => `${s}    evil statement here\n`],
    ['zero-width char', (s) => `${s.slice(0, -1)}${cp(0x200b)}\n`],
  ];
  for (const type of MERMAID_TYPES) {
    it(`${type}: accepts the golden, rejects every mutation`, () => {
      const text = good(type);
      expect(validateMermaid(FAMILY[type], text).ok).toBe(true);
      for (const [name, mutate] of mutations)
        expect(validateMermaid(FAMILY[type], mutate(text)).ok, `${type}: ${name}`).toBe(false);
    });
  }

  it('catches unbalanced blocks, unknown references and duplicate ids', () => {
    const flow = good('flowchart');
    expect(validateMermaid('flowchart', flow.replace('    end\n', '')).ok).toBe(false);
    expect(validateMermaid('flowchart', flow.replace('n3 ==>', 'n99 ==>')).ok).toBe(false);
    expect(validateMermaid('flowchart', flow.replace('n1{', 'n0{')).ok).toBe(false);
    expect(
      validateMermaid('flowchart', flow.replace('    subgraph', '    end\n    subgraph')).ok,
    ).toBe(false);
    const state = good('state-machine');
    expect(validateMermaid('state', state.replace('    }\n', '')).ok).toBe(false);
    const seq = good('sequence');
    expect(validateMermaid('sequence', seq.replace('p2-->>p1', 'p9-->>p1')).ok).toBe(false);
    const git = good('git-graph');
    expect(validateMermaid('gitgraph', git.replace('checkout develop', 'checkout nope')).ok).toBe(
      false,
    );
    expect(validateMermaid('gitgraph', git.replace('id: "hotfix"', 'id: "hotfix2"')).ok).toBe(
      false,
    );
    const gantt = good('gantt');
    expect(validateMermaid('gantt', gantt.replace('2025-01-17', '2025-02-30')).ok).toBe(false);
    expect(validateMermaid('gantt', gantt.replace('2025-01-17', '2025-01-01')).ok).toBe(false);
    const mm = good('mind-map');
    expect(validateMermaid('mindmap', mm.replace('      n2', '          n2')).ok).toBe(false);
  });

  it('adversarial long lines are rejected quickly (no regex blow-up)', () => {
    const evil = [`${'a '.repeat(20_000)}!`, `${'#1;'.repeat(20_000)}x`, `${'(a'.repeat(20_000)}`];
    for (const family of Object.values(FAMILY)) {
      for (const e of evil) {
        const t0 = Date.now();
        const header = family === 'flowchart' ? 'flowchart TB' : 'x';
        expect(validateMermaid(family, `${header}\n    ${e}\n    n0["${e}"]\n`).ok).toBe(false);
        expect(Date.now() - t0).toBeLessThan(1_000);
      }
    }
  });
});
