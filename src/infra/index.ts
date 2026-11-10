// analyze_infra core: docker-compose, Kubernetes, Helm, Terraform and CI files in, one infrastructure Graph IR
// out. See docs/knowledge/spec/analyze_infra.md. Pure and worker-safe.
import { posix } from 'node:path';
import { finishResult, IrBuilder, Report } from '../m7a/ir.ts';
import type { AnalysisResult, AnalyzeContext, InputFile } from '../m7a/ir.ts';
import { parseYaml } from '../m7a/safe-yaml.ts';
import { cmp, get, isObj, keys, mkId } from '../m7a/text.ts';
import { analyzeCompose, type ComposeDoc } from './compose.ts';
import { analyzeGithub, analyzeGitlab, type CiFile } from './ci.ts';
import { analyzeHelm, type ChartInput } from './helm.ts';
import { buildK8s, extractResources, isK8sDoc, type Resource } from './k8s.ts';
import { analyzeTerraform } from './terraform.ts';

export const INFRA_KINDS = ['compose', 'k8s', 'helm', 'terraform', 'ci'] as const;
const COMPOSE_NAME = /^(docker-)?compose([.-].+)?\.ya?ml$/i;
const GITHUB_PATH = /^(.*\/)?\.github\/workflows\/[^/]+\.ya?ml$/;
const GITLAB_NAME = /^\.gitlab-ci\.ya?ml$/;

const isYaml = (p: string) => /\.ya?ml$/i.test(p);

export function analyzeInfra(
  files: InputFile[],
  options: Record<string, unknown>,
  ctx: AnalyzeContext,
): AnalysisResult {
  const wanted = new Set<string>(
    Array.isArray(options.kinds) && options.kinds.length
      ? (options.kinds as string[])
      : INFRA_KINDS,
  );
  const report = new Report();
  const b = new IrBuilder(ctx.limits, 'infra');
  const truncated = new Set<string>();
  const byKind = new Map<string, number>();
  const count = (k: string) => byKind.set(k, (byKind.get(k) ?? 0) + 1);
  const classified = new Set<string>();

  const sorted = [...files].sort((a, c) => cmp(a.path, c.path));
  const chartDirs = sorted
    .filter((f) => posix.basename(f.path) === 'Chart.yaml')
    .map((f) => posix.dirname(f.path));
  const chartOf = (p: string): string | undefined => {
    let best: string | undefined;
    for (const d of chartDirs)
      if ((d === '.' || p.startsWith(`${d}/`)) && (best === undefined || d.length > best.length))
        best = d;
    return best;
  };
  const charts = new Map<string, ChartInput>();
  const tfFiles: InputFile[] = [];
  const composeDocs: ComposeDoc[] = [];
  const github: CiFile[] = [];
  const gitlab: CiFile[] = [];
  const resources: Resource[] = [];
  const parsedYaml = new Map<string, unknown>();
  const consumed = new Set<string>();
  const k8sGroups = new Set<string>();
  /** YAML files shaped like a GitHub workflow (`on` and `jobs`) that sit outside a .github/workflows path. */
  let strayWorkflows = 0;

  // first pass: charts and parsing of plain YAML (parsed once, reused for GitLab includes)
  for (const f of sorted) {
    if (Date.now() > ctx.endMs) {
      truncated.add('timeout');
      break;
    }
    const p = f.path;
    if (p.endsWith('.tf')) {
      if (wanted.has('terraform')) {
        tfFiles.push(f);
        classified.add(p);
        count('terraform');
      }
      continue;
    }
    const chart = chartOf(p);
    if (chart !== undefined && (isYaml(p) || p.endsWith('.tpl'))) {
      if (!wanted.has('helm')) continue;
      const entry = charts.get(chart) ?? {
        dir: chart,
        chart: undefined as unknown as InputFile,
        templates: [],
        helpers: [],
      };
      charts.set(chart, entry);
      const rel = chart === '.' ? p : p.slice(chart.length + 1);
      if (rel === 'Chart.yaml') entry.chart = f;
      else if (rel === 'values.yaml') entry.values = f;
      else if (rel.startsWith('templates/') && p.endsWith('.tpl')) entry.helpers.push(f);
      else if (rel.startsWith('templates/') && isYaml(p)) entry.templates.push(f);
      else continue;
      classified.add(p);
      count('helm');
      continue;
    }
    if (!isYaml(p)) continue;
    const r = parseYaml(f.text);
    for (const e of r.errors) report.parseError(p, e.code, e.line);
    if (r.truncated) truncated.add('maxDocs');
    parsedYaml.set(p, r.docs[0]?.value);
    const base = posix.basename(p);
    if (GITHUB_PATH.test(p)) {
      if (wanted.has('ci') && isObj(r.docs[0]?.value)) {
        github.push({ file: p, doc: r.docs[0]!.value });
        classified.add(p);
        count('github-actions');
      }
    } else if (GITLAB_NAME.test(base)) {
      if (wanted.has('ci') && isObj(r.docs[0]?.value)) {
        gitlab.push({ file: p, doc: r.docs[0]!.value });
        classified.add(p);
        count('gitlab-ci');
      }
    } else if (COMPOSE_NAME.test(base) && isObj(get(r.docs[0]?.value, 'services'))) {
      if (wanted.has('compose')) {
        composeDocs.push({ file: p, doc: r.docs[0]!.value as Record<string, unknown> });
        classified.add(p);
        count('compose');
      }
    } else if (
      wanted.has('ci') &&
      isObj(r.docs[0]?.value) &&
      get(r.docs[0]!.value, 'on') !== undefined &&
      isObj(get(r.docs[0]!.value, 'jobs')) &&
      !r.docs.some((d) => isK8sDoc(d.value))
    ) {
      strayWorkflows++;
    } else if (r.docs.some((d) => isK8sDoc(d.value))) {
      if (!wanted.has('k8s')) continue;
      classified.add(p);
      count('kubernetes');
      for (const d of r.docs)
        extractResources(
          d.value,
          p,
          (ns) => {
            const gid = mkId('group', 'k8s', 'ns', ns);
            if (!k8sGroups.has(gid)) {
              k8sGroups.add(gid);
              b.group(gid, { label: `namespace ${ns}` });
            }
            return { key: `ns:${ns}`, group: gid, useNamespace: true };
          },
          report,
          resources,
        );
    }
  }

  // compose
  const compose = analyzeCompose(b, report, composeDocs);
  // kubernetes
  buildK8s(b, report, resources);
  // helm
  const complete = [...charts.values()].filter((c) => c.chart !== undefined);
  const helm = analyzeHelm(b, report, complete, ctx.endMs, truncated);
  // CI
  const gh = analyzeGithub(b, report, github);
  const gl = analyzeGitlab(
    b,
    report,
    gitlab,
    new Map([...parsedYaml].filter(([, v]) => isObj(v))),
    consumed,
  );
  // terraform
  const tf = analyzeTerraform(b, report, tfFiles, ctx.endMs, truncated);

  // GitLab includes are analyzed as part of their pipeline
  for (const c of consumed) {
    if (!classified.has(c)) count('gitlab-ci');
    classified.add(c);
  }
  for (const c of charts.values())
    if (c.chart === undefined)
      for (const t of [...c.templates, ...c.helpers]) classified.delete(t.path);
  const unclassified = sorted.filter((f) => !classified.has(f.path)).length;

  // CI losses are never silent: fixed text only, no paths and no file content
  const warnings: string[] = [];
  const emptyWorkflows = github.filter((w) => keys(get(w.doc, 'jobs')).length === 0).length;
  if (strayWorkflows > 0)
    warnings.push(
      `${strayWorkflows} YAML file(s) look like GitHub Actions workflows but were not analyzed: workflows are only recognised under a .github/workflows folder below the analyzed path (analyze the repository root).`,
    );
  if (emptyWorkflows > 0)
    warnings.push(
      `${emptyWorkflows} GitHub Actions workflow file(s) define no jobs, so they produced no job nodes.`,
    );

  return finishResult(
    b,
    report,
    {
      analyzed: classified.size,
      unclassified,
      byKind: Object.fromEntries([...byKind].sort((a, c) => cmp(a[0], c[0]))),
    },
    {
      composeServices: compose.services,
      k8sResources: resources.length,
      helm,
      ciJobs: gh.jobs + gl.jobs,
      ...(warnings.length ? { warnings } : {}),
      terraform: tf,
    },
    { composeServices: compose.services, k8sResources: resources.length },
    truncated,
  );
}
