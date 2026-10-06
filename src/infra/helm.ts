// Helm charts: Chart.yaml (dependencies), values.yaml (top-level key names only) and templates. Go-template
// syntax is not YAML, so templates are neutralized before parsing (see `neutralize`); templates that still do
// not parse become unresolved nodes. Charts are never fetched or rendered. Pure and worker-safe.
import { posix } from 'node:path';
import type { InputFile, IrBuilder, Report } from '../m7a/ir.ts';
import { parseYaml } from '../m7a/safe-yaml.ts';
import { arr, clean, get, isObj, keys, mkId, redactUrl, sha, str } from '../m7a/text.ts';
import { buildK8s, extractResources, type Resource } from './k8s.ts';

const MAX_ACTIONS = 50_000;
const CONTROL = /^(if|else|end|range|with|define|block|break|continue)\b/;
const OPENERS = new Set(['if', 'range', 'with', 'define', 'block']);

export interface Neutralized {
  text: string;
  actions: number;
  /** Standalone actions (fragment insertions such as toYaml/include) dropped as whole lines. */
  droppedFragments: number;
  /** Unterminated `{{`, or too many actions: the file is not analyzable. */
  broken: boolean;
}

/** Index just after the `}}` closing the action that starts at `start` (quote aware), or -1. */
function actionEnd(text: string, start: number): number {
  let q = 0;
  for (let i = start + 2; i < text.length - 1; i++) {
    const c = text.charCodeAt(i);
    if (q) {
      if (c === 92 && q !== 96) i++;
      else if (c === q) q = 0;
    } else if (c === 34 || c === 39 || c === 96) q = c;
    else if (c === 125 && text.charCodeAt(i + 1) === 125) return i + 2;
  }
  return -1;
}

/**
 * Safe neutralization of Go templates: comments and control directives are removed (both branches of if/else
 * are kept; `define`/`block` bodies are dropped), whole-line fragment insertions are removed, inline value
 * actions become a stable token per distinct expression (`__TPL_<8 hex>__`).
 */
export function neutralize(src: string): Neutralized {
  const MARK = '\u0001';
  let out = '';
  let i = 0;
  let actions = 0;
  let dropped = 0;
  let skip = 0; // inside a define/block body
  while (i < src.length) {
    const s = src.indexOf('{{', i);
    if (s < 0) {
      if (skip === 0) out += src.slice(i);
      break;
    }
    if (skip === 0) out += src.slice(i, s);
    const e = actionEnd(src, s);
    if (e < 0) return { text: '', actions, droppedFragments: dropped, broken: true };
    if (++actions > MAX_ACTIONS)
      return { text: '', actions, droppedFragments: dropped, broken: true };
    let inner = src.slice(s + 2, e - 2);
    inner = inner.replace(/^-\s/, '').replace(/\s-$/, '').trim();
    const lineStart = src.lastIndexOf('\n', s - 1) + 1;
    let lineEnd = src.indexOf('\n', e);
    if (lineEnd < 0) lineEnd = src.length;
    const alone = src.slice(lineStart, s).trim() === '' && src.slice(e, lineEnd).trim() === '';
    const word = CONTROL.exec(inner)?.[1];
    const isComment = inner.startsWith('/*');
    if (skip > 0) {
      if (word && OPENERS.has(word)) skip++;
      else if (word === 'end') skip--;
    } else if (word === 'define' || word === 'block') {
      skip = 1;
      out += alone ? MARK : '';
    } else if (word || isComment) out += alone ? MARK : '';
    else if (alone) {
      out += MARK;
      dropped++;
    } else out += `__TPL_${sha(inner.replace(/\s+/g, ' '), 8)}__`;
    i = e;
  }
  // lines that held only removed actions disappear entirely
  const lines = out
    .split('\n')
    .filter((l) => !(l.includes(MARK) && l.split(MARK).join('').trim() === ''));
  return {
    text: lines.join('\n').split(MARK).join(''),
    actions,
    droppedFragments: dropped,
    broken: false,
  };
}

export interface ChartInput {
  dir: string;
  chart: InputFile;
  values?: InputFile;
  templates: InputFile[];
  helpers: InputFile[];
}

export interface HelmSummary {
  charts: number;
  templates: { analyzed: number; unresolved: number; helpers: number };
  droppedFragments: number;
}

export function analyzeHelm(
  b: IrBuilder,
  report: Report,
  charts: ChartInput[],
  endMs: number,
  truncated: Set<string>,
): HelmSummary {
  const sum: HelmSummary = {
    charts: 0,
    templates: { analyzed: 0, unresolved: 0, helpers: 0 },
    droppedFragments: 0,
  };
  const chartDirs = new Map<string, string>(); // dir -> node id
  const defs = new Map<string, unknown>();
  for (const c of charts) {
    const r = parseYaml(c.chart.text);
    for (const e of r.errors) report.parseError(c.chart.path, e.code, e.line);
    const doc = r.docs[0]?.value;
    if (!isObj(doc)) {
      if (r.errors.length === 0) report.parseError(c.chart.path, 'HELM_BAD_CHART');
      continue;
    }
    defs.set(c.dir, doc);
    chartDirs.set(c.dir, mkId('helm', c.dir));
  }
  const resources: Resource[] = [];
  // phase 1 creates every chart node (dependencies may point at charts later in the list); phase 2 the rest
  for (const phase of [1, 2])
    for (const c of charts) {
      const doc = defs.get(c.dir);
      if (doc === undefined) continue;
      if (Date.now() > endMs) {
        truncated.add('timeout');
        break;
      }
      if (phase === 2) {
        analyzeChart(c, doc);
        continue;
      }
      sum.charts++;
      const group = mkId('group', 'helm', c.dir);
      const name = str(get(doc, 'name')) ?? c.dir;
      b.group(group, { label: name });
      let valueKeys: string[] = [];
      if (c.values) {
        const v = parseYaml(c.values.text);
        for (const e of v.errors) report.parseError(c.values.path, e.code, e.line);
        valueKeys = keys(v.docs[0]?.value);
      }
      sum.templates.helpers += c.helpers.length;
      const id = chartDirs.get(c.dir)!;
      b.node(id, {
        label: name,
        kind: 'chart',
        group,
        attrs: {
          version: str(get(doc, 'version')),
          appVersion: str(get(doc, 'appVersion')),
          chartType: str(get(doc, 'type')),
          valueKeys: c.values ? valueKeys.length : undefined,
          values: valueKeys.length ? valueKeys.slice(0, 30).join(',') : undefined,
          templates: c.templates.length,
          file: c.chart.path,
        },
      });
    }

  function analyzeChart(c: ChartInput, doc: unknown) {
    const id = chartDirs.get(c.dir)!;
    const group = mkId('group', 'helm', c.dir);
    // dependencies
    for (const d of arr(get(doc, 'dependencies'))) {
      const dn = str(get(d, 'name'));
      if (dn === undefined) continue;
      const repo = str(get(d, 'repository'));
      const alias = str(get(d, 'alias')) ?? dn;
      const cands = [posix.join(c.dir, 'charts', dn)];
      if (repo?.startsWith('file://'))
        cands.unshift(posix.normalize(posix.join(c.dir, repo.slice(7))));
      const hit = cands.map((x) => posix.normalize(x)).find((x) => chartDirs.has(x));
      if (hit)
        b.edge(id, chartDirs.get(hit)!, {
          kind: 'depends-on',
          attrs: { version: str(get(d, 'version')) },
        });
      else {
        const remote = repo !== undefined && !repo.startsWith('file://') && repo !== '';
        const reason = remote ? 'remote-dependency' : 'missing-dependency';
        const pid = mkId('unresolved', 'helm', c.dir, 'dep', alias);
        b.unresolvedNode(pid, {
          label: dn,
          kind: 'chart',
          group,
          reason,
          attrs: {
            version: str(get(d, 'version')),
            repository: repo === undefined ? undefined : clean(redactUrl(repo), 200),
          },
        });
        b.edge(id, pid, { kind: 'depends-on', unresolved: true, reason });
      }
    }
    // templates
    for (const t of c.templates) {
      if (Date.now() > endMs) {
        truncated.add('timeout');
        break;
      }
      const n = neutralize(t.text);
      sum.droppedFragments += n.droppedFragments;
      const bad = (reason: string) => {
        sum.templates.unresolved++;
        b.unresolvedNode(mkId('helm', c.dir, 'template', t.path), {
          label: posix.basename(t.path),
          kind: 'template',
          group,
          reason,
          attrs: { file: t.path },
        });
      };
      if (n.broken) {
        report.parseError(t.path, 'HELM_TEMPLATE_BROKEN');
        bad('template-not-parsable');
        continue;
      }
      const r = parseYaml(n.text);
      for (const e of r.errors) report.parseError(t.path, e.code, e.line);
      if (r.truncated) truncated.add('maxDocs');
      const before = resources.length;
      for (const d of r.docs)
        extractResources(
          d.value,
          t.path,
          () => ({ key: `chart:${c.dir}`, group, useNamespace: false }),
          report,
          resources,
        );
      if (r.errors.length) bad('template-not-parsable');
      else if (
        resources.length === before &&
        n.actions > 0 &&
        r.docs.every((d) => d.value === null || d.value === undefined)
      )
        bad('template-no-resources');
      else sum.templates.analyzed++;
    }
  }
  buildK8s(b, report, resources);
  return sum;
}
