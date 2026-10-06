// CI pipelines: GitHub Actions workflows (jobs, needs, reusable workflows) and GitLab CI (stages, needs,
// extends, local includes). Script bodies, env values and secrets are never read into the IR.
// Pure and worker-safe.
import { posix } from 'node:path';
import type { IrBuilder, Report } from '../m7a/ir.ts';
import { arr, clean, cmp, get, isObj, keys, mkId, redactUrl, str } from '../m7a/text.ts';

export interface CiFile {
  file: string;
  doc: unknown;
}

// ---------------------------------------------------------------- GitHub Actions

export function analyzeGithub(b: IrBuilder, report: Report, wfs: CiFile[]): { jobs: number } {
  let jobs = 0;
  const wfIds = new Map<string, string>();
  for (const { file } of wfs) wfIds.set(file, mkId('ci', file));

  // all workflow nodes first: a job may call a workflow that is processed later
  for (const { file, doc } of wfs) {
    const group = mkId('group', 'ci', file);
    b.group(group, { label: file });
    const on = get(doc, 'on');
    const events = typeof on === 'string' ? [on] : Array.isArray(on) ? on.map(String) : keys(on);
    b.node(wfIds.get(file)!, {
      label: str(get(doc, 'name')) ?? file,
      kind: 'workflow',
      group,
      attrs: {
        on: events.length ? events.slice(0, 10).join(',') : undefined,
        file,
        system: 'github-actions',
      },
    });
  }
  for (const { file, doc } of wfs) {
    const group = mkId('group', 'ci', file);
    b.group(group, { label: file });
    const on = get(doc, 'on');
    const events = typeof on === 'string' ? [on] : Array.isArray(on) ? on.map(String) : keys(on);
    b.node(wfIds.get(file)!, {
      label: str(get(doc, 'name')) ?? file,
      kind: 'workflow',
      group,
      attrs: {
        on: events.length ? events.slice(0, 10).join(',') : undefined,
        file,
        system: 'github-actions',
      },
    });
    const jobMap = get(doc, 'jobs');
    const ids = new Map<string, string>();
    for (const key of keys(jobMap)) {
      jobs++;
      const job = get(jobMap, key);
      const steps = arr(get(job, 'steps'));
      const actions = [
        ...new Set(
          steps
            .map((s) => str(get(s, 'uses')))
            .filter((x): x is string => x !== undefined && !x.startsWith('./')),
        ),
      ].sort(cmp);
      const env = get(job, 'environment');
      const runsOn = get(job, 'runs-on');
      const id = mkId('ci', file, 'job', key);
      ids.set(key, id);
      b.node(id, {
        label: str(get(job, 'name')) ?? key,
        kind: 'job',
        group,
        attrs: {
          jobKey: key,
          runsOn:
            typeof runsOn === 'string'
              ? runsOn
              : Array.isArray(runsOn)
                ? runsOn.map(String).join(',')
                : undefined,
          steps: steps.length,
          actions: actions.length ? actions.slice(0, 15).join(',') : undefined,
          matrix: get(get(job, 'strategy'), 'matrix') !== undefined ? true : undefined,
          environment: typeof env === 'string' ? env : str(get(env, 'name')),
          conditional: get(job, 'if') !== undefined ? true : undefined,
          uses:
            str(get(job, 'uses')) === undefined
              ? undefined
              : clean(redactUrl(str(get(job, 'uses'))!), 200),
          file,
        },
      });
    }
    for (const key of keys(jobMap)) {
      const job = get(jobMap, key);
      const from = ids.get(key)!;
      const needs = get(job, 'needs');
      const list =
        typeof needs === 'string'
          ? [needs]
          : arr(needs).filter((x): x is string => typeof x === 'string');
      for (const n of list) {
        const to = ids.get(n);
        if (to) b.edge(from, to, { kind: 'needs' });
        else {
          const pid = mkId('unresolved', 'ci', file, 'job', n);
          b.unresolvedNode(pid, {
            label: n,
            kind: 'job',
            group,
            reason: 'undefined-job',
            attrs: { file },
          });
          b.edge(from, pid, { kind: 'needs', unresolved: true, reason: 'undefined-job' });
        }
      }
      const uses = str(get(job, 'uses'));
      if (uses !== undefined) {
        if (uses.startsWith('./')) {
          const path = posix.normalize(uses.slice(2).split('@')[0]!);
          const to = wfIds.get(path);
          if (to) b.edge(from, to, { kind: 'calls' });
          else {
            const pid = mkId('unresolved', 'ci', file, 'workflow', path);
            b.unresolvedNode(pid, {
              label: path,
              kind: 'workflow',
              group,
              reason: 'unanalyzed-workflow',
              attrs: { file },
            });
            b.edge(from, pid, { kind: 'calls', unresolved: true, reason: 'unanalyzed-workflow' });
          }
        } else {
          const shown = clean(redactUrl(uses), 160);
          const pid = mkId('unresolved', 'ci', file, 'workflow', shown);
          b.unresolvedNode(pid, {
            label: shown,
            kind: 'workflow',
            group,
            reason: 'remote-workflow',
            attrs: { file },
          });
          b.edge(from, pid, { kind: 'calls', unresolved: true, reason: 'remote-workflow' });
        }
      }
    }
  }
  void report;
  return { jobs };
}

// ---------------------------------------------------------------- GitLab CI

const RESERVED = new Set([
  'stages',
  'variables',
  'default',
  'include',
  'workflow',
  'image',
  'services',
  'cache',
  'before_script',
  'after_script',
  'spec',
]);

function globToRegExp(p: string): RegExp {
  const part = (x: string) =>
    x
      .split('*')
      .map((y) => y.replace(/[.+^${}()|[\]\\?]/g, '\\$&'))
      .join('[^/]*');
  return new RegExp(`^${p.split('**').map(part).join('.*')}$`);
}

export function analyzeGitlab(
  b: IrBuilder,
  report: Report,
  roots: CiFile[],
  all: Map<string, unknown>,
  consumed: Set<string>,
): { jobs: number } {
  let jobs = 0;
  for (const root of roots) {
    const file = root.file;
    const group = mkId('group', 'ci', file);
    b.group(group, { label: file });
    const pid = mkId('ci', file);
    b.node(pid, { label: file, kind: 'pipeline', group, attrs: { file, system: 'gitlab-ci' } });

    // merge local includes (depth-limited, cycle-safe)
    const merged: Record<string, unknown> = {};
    const sources = new Map<string, string>(); // job -> defining file
    let stages: unknown;
    const seen = new Set<string>();
    const visit = (f: string, doc: unknown, depth: number) => {
      if (!isObj(doc)) return;
      for (const k of keys(doc)) {
        if (k === 'stages') stages ??= get(doc, k);
        else if (!RESERVED.has(k)) {
          merged[k] = get(doc, k);
          sources.set(k, f);
        }
      }
      const inc = get(doc, 'include');
      const items = Array.isArray(inc) ? inc : inc === undefined ? [] : [inc];
      for (const it of items) {
        const local = typeof it === 'string' ? it : isObj(it) ? str(get(it, 'local')) : undefined;
        if (local === undefined || /^https?:\/\//.test(local)) {
          const shown = clean(
            redactUrl(
              typeof it === 'string'
                ? it
                : isObj(it)
                  ? (keys(it)[0] ?? 'include') + ':' + (str(get(it, keys(it)[0] ?? '')) ?? '')
                  : 'include',
            ),
            160,
          );
          const iid = mkId('unresolved', 'ci', file, 'include', shown);
          b.unresolvedNode(iid, {
            label: shown,
            kind: 'include',
            group,
            reason: 'remote-include',
            attrs: { file },
          });
          b.edge(pid, iid, { kind: 'include', unresolved: true, reason: 'remote-include' });
          continue;
        }
        const rel = posix.normalize(local.replace(/^\//, ''));
        const matches = rel.includes('*')
          ? rel.length <= 200 && rel.split('*').length <= 6
            ? [...all.keys()].filter((k) => globToRegExp(rel).test(k)).sort(cmp)
            : []
          : all.has(rel)
            ? [rel]
            : [];
        if (matches.length === 0) {
          const iid = mkId('unresolved', 'ci', file, 'include', rel);
          b.unresolvedNode(iid, {
            label: clean(rel, 160),
            kind: 'include',
            group,
            reason: 'undefined-include',
            attrs: { file },
          });
          b.edge(pid, iid, { kind: 'include', unresolved: true, reason: 'undefined-include' });
          continue;
        }
        for (const m of matches) {
          consumed.add(m);
          if (seen.has(m) || depth >= 10) continue;
          seen.add(m);
          visit(m, all.get(m), depth + 1);
        }
      }
    };
    seen.add(file);
    visit(file, root.doc, 0);

    const declared = Array.isArray(stages)
      ? stages.filter((x): x is string => typeof x === 'string')
      : ['.pre', 'build', 'test', 'deploy', '.post'];
    const stageIndex = new Map<string, number>(declared.map((s, i) => [s, i]));
    const stageGroups = new Map<string, string>();
    const stageGroup = (s: string): string => {
      let g = stageGroups.get(s);
      if (!g) {
        g = mkId('group', 'ci', file, 'stage', s);
        if (!stageIndex.has(s)) stageIndex.set(s, stageIndex.size);
        b.group(g, {
          label: s,
          parent: group,
          attrs: { order: stageIndex.get(s), declared: declared.includes(s) },
        });
        stageGroups.set(s, g);
      }
      return g;
    };
    for (const s of declared) stageGroup(s);

    const names = keys(merged).filter((k) => isObj(merged[k]));
    for (const k of keys(merged)) if (!isObj(merged[k])) report.unsupported('gitlab non-job key');
    const stageOf = (name: string, depth = 0): string | undefined => {
      const j = merged[name];
      const own = str(get(j, 'stage'));
      if (own !== undefined || depth > 10) return own;
      const ext = get(j, 'extends');
      for (const e of typeof ext === 'string' ? [ext] : arr(ext)) {
        if (typeof e === 'string' && isObj(merged[e])) {
          const s = stageOf(e, depth + 1);
          if (s !== undefined) return s;
        }
      }
      return undefined;
    };
    const ids = new Map<string, string>();
    const byStage = new Map<number, string[]>();
    const jobStage = new Map<string, number>();
    for (const name of names) {
      const hidden = name.startsWith('.');
      jobs++;
      const j = merged[name];
      const id = mkId('ci', file, 'job', name);
      ids.set(name, id);
      const stage = hidden ? undefined : (stageOf(name) ?? 'test');
      const g = stage === undefined ? group : stageGroup(stage);
      const image = get(j, 'image');
      b.node(id, {
        label: name,
        kind: hidden ? 'template' : 'job',
        group: g,
        attrs: {
          stage,
          image: typeof image === 'string' ? image : str(get(image, 'name')),
          matrix: get(get(j, 'parallel'), 'matrix') !== undefined ? true : undefined,
          trigger: get(j, 'trigger') !== undefined ? true : undefined,
          environment:
            typeof get(j, 'environment') === 'string'
              ? (get(j, 'environment') as string)
              : str(get(get(j, 'environment'), 'name')),
          file: sources.get(name),
        },
      });
      if (stage !== undefined) {
        const idx = stageIndex.get(stage)!;
        jobStage.set(name, idx);
        const l = byStage.get(idx) ?? [];
        l.push(name);
        byStage.set(idx, l);
      }
    }
    const missing = (name: string, kind: string, reason: string): string => {
      const mid = mkId('unresolved', 'ci', file, kind, name);
      b.unresolvedNode(mid, { label: name, kind: 'job', group, reason, attrs: { file } });
      return mid;
    };
    const stageKeys = [...byStage.keys()].sort((a, c) => a - c);
    for (const name of names) {
      const j = merged[name];
      const from = ids.get(name)!;
      const link = (target: string, kind: string) => {
        const to = ids.get(target);
        if (to) b.edge(from, to, { kind });
        else
          b.edge(from, missing(target, 'job', 'undefined-job'), {
            kind,
            unresolved: true,
            reason: 'undefined-job',
          });
      };
      const ext = get(j, 'extends');
      for (const e of typeof ext === 'string' ? [ext] : arr(ext))
        if (typeof e === 'string') link(e, 'extends');
      for (const d of arr(get(j, 'dependencies')))
        if (typeof d === 'string') link(d, 'dependencies');
      const needs = get(j, 'needs');
      const hasNeeds = needs !== undefined;
      for (const n of arr(needs)) {
        if (typeof n === 'string') link(n, 'needs');
        else if (isObj(n)) {
          const nj = str(get(n, 'job'));
          if (nj === undefined) continue;
          if (get(n, 'project') !== undefined || get(n, 'pipeline') !== undefined)
            b.edge(from, missing(nj, 'remote', 'remote-pipeline'), {
              kind: 'needs',
              unresolved: true,
              reason: 'remote-pipeline',
            });
          else link(nj, 'needs');
        }
      }
      // implicit ordering: a job without `needs` waits for every job of the previous populated stage
      const idx = jobStage.get(name);
      if (!hasNeeds && idx !== undefined) {
        const prev = [...stageKeys].reverse().find((k) => k < idx);
        if (prev !== undefined)
          for (const pn of byStage.get(prev)!) b.edge(from, ids.get(pn)!, { kind: 'stage-order' });
      }
    }
  }
  return { jobs };
}
