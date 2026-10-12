// The task list is well formed, its fixtures exist, and for every task whose truth needs no repository a diagram drawn
// from the truth itself scores perfectly: the truth format and the artifact parser agree.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseDiagramFiles, scoreArtifacts } from '../../scripts/trial/artifacts.mjs';
import { computeTruth } from '../../scripts/trial/truth.mjs';

const root = resolve(import.meta.dirname, '../..');
interface Task {
  id: string;
  group: string;
  mode: string;
  repo: string;
  prompt: string;
  artifact?: string;
  truth?: { fn: string };
}
const { tasks, repos } = JSON.parse(readFileSync(join(root, 'test/trials/tasks.json'), 'utf8')) as {
  tasks: Task[];
  repos: Record<string, unknown>;
};
const trialDir = join(root, 'test/trials');
const workspace = join(trialDir, 'workspace');

describe('the task list', () => {
  it('ids are unique, repos exist, every task has a known group', () => {
    expect(new Set(tasks.map((t) => t.id)).size).toBe(tasks.length);
    for (const t of tasks) {
      expect(repos[t.repo], t.id).toBeDefined();
      expect(['diagram', 'analyzer', 'control', 'questions'], t.id).toContain(t.group);
    }
  });
  it('diagram tasks are the largest group and cover code, described and edit tasks', () => {
    const by = (g: string) => tasks.filter((t) => t.group === g).length;
    expect(by('diagram')).toBeGreaterThanOrEqual(20);
    expect(by('diagram')).toBeGreaterThan(by('analyzer') + by('control') + by('questions') - 6);
    expect(tasks.some((t) => t.id.startsWith('edit-'))).toBe(true);
    expect(
      tasks.filter((t) => t.group === 'diagram' && t.repo === 'workspace').length,
    ).toBeGreaterThanOrEqual(8);
  });
  it('every file a workspace prompt names exists', () => {
    for (const t of tasks.filter((x) => x.repo === 'workspace'))
      for (const f of t.prompt.match(/\b[\w-]+\.(?:md|mmd|json)\b/g) ?? [])
        expect(existsSync(join(workspace, f)), `${t.id}: ${f}`).toBe(true);
  });
});

/** A flowchart that draws exactly the edges of the truth, labels in quotes. */
const draw = (items: string[]) =>
  `flowchart LR\n${items
    .map((i) => i.split('->'))
    .map(([a, b], n) => `  a${n}["${a}"] --> b${n}["${b}"]`)
    .join('\n')}`;

describe('a diagram drawn from the truth scores 1', () => {
  const standalone = tasks.filter(
    (t) => t.group === 'diagram' && t.artifact !== 'text' && t.repo === 'workspace' && t.truth,
  );
  it('there are standalone tasks to check', () => {
    expect(standalone.length).toBeGreaterThanOrEqual(8);
  });
  for (const t of standalone)
    it(t.id, () => {
      const truth = computeTruth(t, trialDir) as string[];
      const parsed = parseDiagramFiles([{ path: 'x.mmd', text: draw(truth) }]);
      const s = scoreArtifacts(truth, parsed);
      expect(s).toMatchObject({ edgePrecision: 1, edgeRecall: 1, nodeCoverage: 1 });
    });

  it('and the same diagram with one arrow reversed does not', () => {
    const t = tasks.find((x) => x.id === 'dia-org-chart')!;
    const truth = computeTruth(t, trialDir) as string[];
    const flipped = truth.map((i, n) => (n === 0 ? i.split('->').reverse().join('->') : i));
    const s = scoreArtifacts(truth, parseDiagramFiles([{ path: 'x.mmd', text: draw(flipped) }]));
    expect(s.edgeRecall).toBeLessThan(1);
    expect(s.edgePrecision).toBeLessThan(1);
  });
});

describe('the edit fixtures', () => {
  it('the starting diagrams differ from the truth, so doing nothing scores below 1', () => {
    const flow = readFileSync(join(workspace, 'flow-existing.mmd'), 'utf8');
    const t1 = computeTruth(
      tasks.find((x) => x.id === 'edit-flow-add-step')!,
      trialDir,
    ) as string[];
    expect(
      scoreArtifacts(t1, parseDiagramFiles([{ path: 'f.mmd', text: flow }])).edgeF1,
    ).toBeLessThan(1);
    const arch = readFileSync(join(workspace, 'arch-existing.json'), 'utf8');
    const t2 = computeTruth(
      tasks.find((x) => x.id === 'edit-arch-split-service')!,
      trialDir,
    ) as string[];
    expect(
      scoreArtifacts(t2, parseDiagramFiles([{ path: 'a.json', text: arch }])).edgeF1,
    ).toBeLessThan(1);
  });
});
