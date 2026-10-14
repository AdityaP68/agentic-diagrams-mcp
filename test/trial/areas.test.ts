// Batches: a change runs only the trial tasks of the area it touches. The map must stay complete: every task named
// exists, every source folder is either in an area or declared shared, and the lookup is deterministic.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { affectedTasks, selectTasks } from '../../scripts/trial/lib.mjs';

const root = resolve(import.meta.dirname, '../..');
const read = (f: string) => JSON.parse(readFileSync(join(root, f), 'utf8'));
const { tasks, smoke, pilot } = read('test/trials/tasks.json') as {
  tasks: { id: string; group: string }[];
  smoke: string[];
  pilot: string[];
};
const areas = read('test/trials/areas.json');
const ids = new Set(tasks.map((t) => t.id));

describe('trial areas', () => {
  it('only name tasks that exist, and every diagram task is in an area or the smoke set', () => {
    const inAreas = new Set<string>();
    for (const a of Object.values<{ tasks: string[] }>(areas.areas))
      for (const t of a.tasks) {
        expect(ids.has(t), t).toBe(true);
        inAreas.add(t);
      }
    // the diagram tasks left out are the ones the smoke set or a named area covers; list them so a new task is placed
    const loose = tasks
      .filter((t) => t.group === 'diagram' && !inAreas.has(t.id) && !smoke.includes(t.id))
      .map((t) => t.id);
    expect(loose).toEqual(['edit-arch-split-service']);
  });

  it('places every top-level source path in an area or in shared', () => {
    const paths: string[] = [
      ...Object.values<{ paths: string[] }>(areas.areas).flatMap((a) => a.paths),
      ...areas.shared,
    ];
    const covered = (p: string) => paths.some((q) => p.startsWith(q) || q.startsWith(p));
    for (const e of readdirSync(join(root, 'src'), { withFileTypes: true }))
      expect(covered(`src/${e.name}${e.isDirectory() ? '/' : ''}`), e.name).toBe(true);
  });

  it('maps changed files to the tasks of their areas', () => {
    const r = affectedTasks(areas, ['src/types/build.ts', 'src/tools/analyze-types.ts']);
    expect(r.areas).toEqual(['class-diagrams']);
    expect(r.ids).toEqual(['dia-petclinic-jpa-classes', 'rev-flask-class-diagram']);
    expect(r.fallback).toBe(false);
  });

  it('merges areas, ignores files that cannot change a picture, and sorts', () => {
    const r = affectedTasks(areas, [
      'src/ds/render.ts',
      'src/fs/walk.ts',
      'docs/STATE.md',
      'test/x.ts',
    ]);
    expect(r.areas).toEqual(['data-structures', 'folder-trees']);
    expect(r.ids).toEqual(['dia-axios-folders', 'dia-bst-insert']);
  });

  it('falls back to smoke for shared or unlisted source', () => {
    for (const f of ['src/server.ts', 'src/brand-new/x.ts', 'plugin/skills/diagrams/SKILL.md']) {
      const r = affectedTasks(areas, [f]);
      expect(r.fallback, f).toBe(true);
    }
    expect(affectedTasks(areas, ['docs/STATE.md']).ids).toEqual([]);
  });

  it('--tasks area:<name> and changed pick the same tasks as the lookup', () => {
    const all = tasks;
    const pick = (p: string, files: string[] = []): string[] =>
      (selectTasks(all, p, pilot, smoke, areas, files) as { id: string }[]).map((t) => t.id);
    expect(pick('area:data-structures')).toEqual(['dia-bst-insert']);
    expect(pick('changed', ['src/fs/walk.ts'])).toEqual(['dia-axios-folders']);
    expect(pick('changed', ['src/sandbox.ts']).sort()).toEqual([...smoke].sort());
    expect(() => selectTasks(all, 'area:nope', pilot, smoke, areas)).toThrow(/known areas/);
  });
});
