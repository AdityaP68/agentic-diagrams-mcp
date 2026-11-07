// Audit task 8: nothing is exported that no file references (including its own), and every script that
// package.json names exists. Over-exposed but used exports are a separate, accepted matter (see the learning doc).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const walk = (dir: string, out: string[] = []): string[] => {
  for (const e of readdirSync(dir).sort()) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|mjs|cjs)$/.test(e)) out.push(p);
  }
  return out;
};

describe('exports and scripts', () => {
  it('every export of src/ is referenced somewhere beyond its own declaration', () => {
    const src = walk(join(root, 'src'));
    const all = new Map(
      [...src, ...walk(join(root, 'test')), ...walk(join(root, 'scripts'))].map((f) => [
        f,
        readFileSync(f, 'utf8'),
      ]),
    );
    const decl =
      /^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|class|interface|type|enum)\s+([A-Za-z0-9_$]+)/gm;
    const list = /^export\s+(?:type\s+)?\{([^}]*)\}\s*;?$/gm; // export { a, b as c } without 'from'
    const dead: string[] = [];
    for (const f of src) {
      const text = all.get(f)!;
      const names = [...text.matchAll(decl)].map((m) => m[1]!);
      for (const m of text.matchAll(list))
        for (const part of m[1]!.split(',')) {
          const n = part
            .trim()
            .split(/\s+as\s+/)
            .pop()!
            .replace(/^type\s+/, '');
          if (/^[A-Za-z0-9_$]+$/.test(n) && n !== 'default') names.push(n);
        }
      for (const name of names) {
        const word = new RegExp(`\\b${name.replace(/\$/g, '\\$')}\\b`, 'g');
        let uses = 0;
        for (const [g, t] of all) uses += (t.match(word) ?? []).length - (g === f ? 1 : 0);
        if (uses === 0) dead.push(`${f.slice(root.length + 1)}: ${name}`);
      }
    }
    expect(dead).toEqual([]);
  });

  it('every script file named in package.json scripts exists', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
    };
    const missing: string[] = [];
    for (const [k, v] of Object.entries(pkg.scripts))
      for (const m of v.matchAll(/scripts\/[\w/.-]+\.(?:mjs|ts|cjs)/g))
        if (!existsSync(join(root, m[0]))) missing.push(`${k}: ${m[0]}`);
    expect(missing).toEqual([]);
  });
});
