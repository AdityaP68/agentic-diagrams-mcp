// Writer prompts carry the diagrams skill text; pages carry no milestone codes.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lintText } from '../../scripts/docs/pagelint.ts';

const root = resolve(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(resolve(root, p), 'utf8');

describe('page writer prompt', () => {
  const prompt = read('scripts/docs/prompts/page-writer.md');
  const skill = read('plugin/skills/diagrams/SKILL.md').replace(/^\n+|\n+$/g, '');

  it('embeds the current skill text verbatim, with its hash', () => {
    const block = /<!-- skill:start -->\n([\s\S]*)\n<!-- skill:end -->/.exec(prompt);
    expect(block).not.toBeNull();
    expect(block![1]).toBe(skill);
    expect(prompt).toContain(createHash('sha256').update(skill).digest('hex'));
  });

  it('forbids Bash, milestone codes and glossary-free pages', () => {
    expect(prompt).toMatch(/Never use Bash/);
    expect(prompt).toMatch(/No milestone codes/);
    expect(prompt).toMatch(/glossary/i);
    expect(prompt).toMatch(/For maintainers/);
  });
});

describe('page lint', () => {
  it('finds milestone codes and nothing else', () => {
    for (const t of ['see m7a', 'M11 done', 'file (m5).', 'm5-svg']) {
      expect(lintText(t).length, t).toBe(1);
    }
    for (const t of [
      '| x | src/m7a/run.ts:1 |',
      'src/tools/m6.ts',
      'src/render/m5/x',
      '5m long',
      'em dash',
      'model',
      'A1 and P3',
      'm',
      'x_m5',
    ]) {
      expect(lintText(t), t).toEqual([]);
    }
  });
});
