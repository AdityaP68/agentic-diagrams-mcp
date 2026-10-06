// Hostile import strings. Invisible and control characters are built from code points (the write hook rewrites
// escapes in literals).
import { afterAll, describe, expect, it } from 'vitest';
import { GraphSchema } from '../../src/ir/schema.ts';
import { makeRepo, type Fixture } from '../helpers/m4-fixtures.ts';
import { analyze } from '../helpers/m4-run.ts';

const fixtures: Fixture[] = [];
afterAll(() => fixtures.forEach((f) => f.cleanup()));
const repo = (files: Record<string, string>) => {
  const f = makeRepo(files, 'm4host-');
  fixtures.push(f);
  return f;
};
const cp = (...c: number[]) => String.fromCodePoint(...c);

function hasBad(s: string): boolean {
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    if (
      c < 0x20 ||
      (c >= 0x7f && c <= 0x9f) ||
      c === 0x2028 ||
      c === 0x2029 ||
      (c >= 0x200b && c <= 0x200f) ||
      (c >= 0x202a && c <= 0x202e) ||
      (c >= 0x2066 && c <= 0x2069) ||
      c === 0xfeff
    )
      return true;
  }
  return false;
}

describe('hostile specifiers', () => {
  it('are sanitized in every id, label and reason, and bounded', async () => {
    const fx = repo({
      'h.ts': [
        `import 'a${cp(0x202e)}b${cp(7)}c';`,
        `import '${'x'.repeat(5000)}';`,
        `import './${cp(1)}ctl';`,
        `require('${cp(0x2028)}x');`,
        `import '${cp(0x200b)}zero';`,
        "import '${evil}';",
        "import '<img src=x onerror=alert(1)>';",
        'import "../../../../etc/passwd";',
        'import "/etc/shadow";',
        'import "node:fs?x#y";',
        '',
      ].join('\n'),
      'p.py': `import os\nimport a${cp(0x202e)}b\nfrom ..${cp(1)} import x\n`,
    });
    const { graph, result } = await analyze(fx);
    for (const n of graph.nodes) {
      expect(n.id.length).toBeLessThanOrEqual(512);
      for (const s of [n.id, n.label ?? '', n.group ?? '', n.reason ?? ''])
        expect(hasBad(s), JSON.stringify(s)).toBe(false);
    }
    for (const e of graph.edges) expect(hasBad(e.reason ?? '')).toBe(false);
    expect(graph.nodes.some((n) => n.id.includes('\\u{202e}'))).toBe(true);
    expect(result.summary.unresolved.byReason.some((r) => r.code === 'specifier-too-long')).toBe(
      true,
    );
    GraphSchema.parse(graph);
  });

  it('render to a valid PNG with both engines (resvg is the XML check)', async () => {
    const fx = repo({
      'h.ts': `import 'a${cp(0x202e)}b<c>&"d';\nimport '\\\\N';\nimport './a&b';\n`,
      'a&b.ts': "import './h';\n",
    });
    for (const engine of ['graphviz', 'elk'] as const) {
      const { result } = await analyze(fx, {
        render: {
          engine,
          format: 'both',
          theme: 'light',
          rankdir: 'TB',
          highlightCycles: true,
          hideExternals: false,
          preview: true,
        },
      });
      expect(result.render?.status).toBe('rendered');
      expect(result.render?.result?.files.map((f) => f.kind).sort()).toEqual([
        'png',
        'source',
        'svg',
      ]);
      expect(result.render?.highlighted.edges).toBe(2);
    }
  });
});
