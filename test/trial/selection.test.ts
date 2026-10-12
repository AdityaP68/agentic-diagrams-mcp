// Which tasks a run takes and in which order the conditions run: deterministic, a permutation, different per task and
// repetition, so prompt caching cannot favour one condition systematically.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { selectTasks, shuffled } from '../../scripts/trial/lib.mjs';

const root = resolve(import.meta.dirname, '../..');
const { tasks, pilot } = JSON.parse(readFileSync(join(root, 'test/trials/tasks.json'), 'utf8')) as {
  tasks: { id: string; group: string; mode: string }[];
  pilot: string[];
};

describe('shuffled', () => {
  it('is a deterministic permutation', () => {
    const a = shuffled(['A', 'B', 'C'], 'seed/t/1');
    expect([...a].sort()).toEqual(['A', 'B', 'C']);
    expect(shuffled(['A', 'B', 'C'], 'seed/t/1')).toEqual(a);
  });
  it('does not mutate its input and varies with the seed', () => {
    const input = ['A', 'B', 'C', 'D'];
    shuffled(input, 'x');
    expect(input).toEqual(['A', 'B', 'C', 'D']);
    const firsts = new Set(Array.from({ length: 60 }, (_, i) => shuffled(input, `s/${i}`)[0]));
    expect(firsts.size).toBeGreaterThan(1);
  });
  it('puts each condition first about equally often over many tasks and repetitions', () => {
    const count = new Map<string, number>();
    for (let i = 0; i < 600; i++) {
      const first = shuffled(['A', 'C'], `20261012/task-${i % 40}/${Math.floor(i / 40)}`)[0]!;
      count.set(first, (count.get(first) ?? 0) + 1);
    }
    for (const n of count.values()) expect(n).toBeGreaterThan(240);
  });
  it('handles empty and single lists', () => {
    expect(shuffled([], 's')).toEqual([]);
    expect(shuffled(['A'], 's')).toEqual(['A']);
  });
});

describe('selectTasks', () => {
  it('every task has a group, and diagram mode tasks are the diagram group', () => {
    for (const t of tasks)
      expect(['diagram', 'analyzer', 'control', 'questions']).toContain(t.group);
    for (const t of tasks.filter((x) => x.mode === 'diagram')) expect(t.group).toBe('diagram');
  });
  it('default is diagram, analyzer and control; the plain questions stay out; all is everything', () => {
    const d = selectTasks(tasks, 'default', pilot);
    expect(d.every((t: { group: string }) => t.group !== 'questions')).toBe(true);
    expect(d.length).toBeGreaterThan(0);
    expect(selectTasks(tasks, 'all', pilot)).toHaveLength(tasks.length);
  });
  it('a group name, a list of ids and the pilot', () => {
    expect(
      selectTasks(tasks, 'diagram', pilot).every((t: { group: string }) => t.group === 'diagram'),
    ).toBe(true);
    expect(
      selectTasks(tasks, `${tasks[0]!.id},${tasks[1]!.id}`, pilot).map((t: { id: string }) => t.id),
    ).toEqual([tasks[0]!.id, tasks[1]!.id]);
    expect(selectTasks(tasks, 'pilot', pilot).map((t: { id: string }) => t.id)).toEqual(pilot);
    expect(selectTasks(tasks, 'nope', pilot)).toEqual([]);
  });
  it('the diagram group is the largest group of the default run', () => {
    const d = selectTasks(tasks, 'default', pilot) as { group: string }[];
    const n = (g: string) => d.filter((t) => t.group === g).length;
    expect(n('diagram')).toBeGreaterThan(n('analyzer'));
    expect(n('diagram')).toBeGreaterThan(n('control'));
  });
});
