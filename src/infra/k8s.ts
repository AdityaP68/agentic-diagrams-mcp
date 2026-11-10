// Kubernetes topology from parsed manifests (plain YAML or neutralized Helm templates). Names only: Secret and
// ConfigMap data, env values and annotations are never read into the IR. Pure and worker-safe.
import type { IrBuilder, Report } from '../m7a/ir.ts';
import { arr, clean, cmp, get, keys, mkId, redactUrl, str } from '../m7a/text.ts';

export interface K8sScope {
  /** Id fragment for node ids (`ns:default`, `chart:charts/web`). */
  key: string;
  /** Group node ids belong to. */
  group: string;
  /** Namespaces are ignored for matching when false (helm templates). */
  useNamespace: boolean;
}

export interface Resource {
  kind: string;
  apiVersion?: string;
  name: string;
  namespace: string;
  doc: unknown;
  file: string;
  scope: K8sScope;
  id: string;
}

const WORKLOADS = new Set([
  'Deployment',
  'StatefulSet',
  'DaemonSet',
  'Job',
  'CronJob',
  'ReplicaSet',
  'Pod',
]);
const SUPPORTED = new Set([
  ...WORKLOADS,
  'Service',
  'Ingress',
  'ConfigMap',
  'Secret',
  'PersistentVolumeClaim',
  'HorizontalPodAutoscaler',
]);
const TOKEN = /__TPL_[0-9a-f]{8}__/g;

/** Show template tokens (helm) as `{{…}}` in labels. */
export const showTokens = (s: string): string => s.replace(TOKEN, '{{…}}');
export const hasToken = (s: string): boolean => /__TPL_[0-9a-f]{8}__/.test(s);

export function isK8sDoc(doc: unknown): boolean {
  return typeof get(doc, 'apiVersion') === 'string' && typeof get(doc, 'kind') === 'string';
}

/** Flatten `kind: List` documents; documents without apiVersion/kind are not resources. */
export function extractResources(
  doc: unknown,
  file: string,
  scopeFor: (namespace: string) => K8sScope,
  report: Report,
  out: Resource[],
): void {
  const stack: unknown[] = [doc];
  let n = 0;
  while (stack.length && n++ < 10_000) {
    const d = stack.pop();
    if (!isK8sDoc(d)) continue;
    const kind = get(d, 'kind') as string;
    if (kind === 'List' || kind.endsWith('List')) {
      const items = arr(get(d, 'items'));
      for (let i = items.length - 1; i >= 0; i--) stack.push(items[i]);
      continue;
    }
    const meta = get(d, 'metadata');
    const name = str(get(meta, 'name'));
    if (name === undefined || name === '') {
      report.unsupported(`k8s ${kind} without metadata.name`);
      continue;
    }
    if (!SUPPORTED.has(kind)) {
      report.unsupported(`k8s kind ${kind}`);
      continue;
    }
    const namespace = str(get(meta, 'namespace')) ?? 'default';
    const scope = scopeFor(namespace);
    out.push({
      kind,
      apiVersion: str(get(d, 'apiVersion')),
      name,
      namespace,
      doc: d,
      file,
      scope,
      id: mkId('k8s', scope.key, kind, name),
    });
  }
}

function podTemplate(r: Resource): { spec: unknown; labels: unknown } | undefined {
  const d = r.doc;
  switch (r.kind) {
    case 'Pod':
      return { spec: get(d, 'spec'), labels: get(get(d, 'metadata'), 'labels') };
    case 'CronJob': {
      const t = get(get(get(get(d, 'spec'), 'jobTemplate'), 'spec'), 'template');
      return { spec: get(t, 'spec'), labels: get(get(t, 'metadata'), 'labels') };
    }
    case 'Deployment':
    case 'StatefulSet':
    case 'DaemonSet':
    case 'Job':
    case 'ReplicaSet': {
      const t = get(get(d, 'spec'), 'template');
      return { spec: get(t, 'spec'), labels: get(get(t, 'metadata'), 'labels') };
    }
    default:
      return undefined;
  }
}

const nameOf = (v: unknown): string | undefined => {
  const s = str(v);
  return s === undefined || s === '' ? undefined : s;
};

export function buildK8s(b: IrBuilder, report: Report, resources: Resource[]): void {
  const byId = new Map<string, Resource>();
  const list: Resource[] = [];
  for (const r of resources) {
    if (byId.has(r.id)) {
      report.unsupported('duplicate k8s resource');
      continue;
    }
    byId.set(r.id, r);
    list.push(r);
  }

  for (const r of list) {
    const d = r.doc;
    const spec = get(d, 'spec');
    const tpl = podTemplate(r);
    const images: string[] = [];
    for (const field of ['containers', 'initContainers'])
      for (const c of arr(get(tpl?.spec, field))) {
        const img = str(get(c, 'image'));
        if (img !== undefined) images.push(/:[^/@]*@/.test(img) ? '(redacted)' : redactUrl(img));
      }
    const templated = hasToken(r.name) || hasToken(r.namespace);
    const attrs: Record<string, string | number | boolean | undefined> = {
      k8sKind: r.kind,
      apiVersion: r.apiVersion,
      namespace: r.scope.useNamespace ? r.namespace : undefined,
      file: r.file,
      templated: templated || undefined,
    };
    if (tpl) {
      const rep = get(spec, 'replicas');
      attrs.replicas = typeof rep === 'number' ? rep : undefined;
      if (images.length) attrs.images = images.slice(0, 10).join(',');
    }
    if (r.kind === 'CronJob') attrs.schedule = str(get(spec, 'schedule'));
    if (r.kind === 'Service') {
      attrs.serviceType = str(get(spec, 'type')) ?? 'ClusterIP';
      const ports = arr(get(spec, 'ports'))
        .map(
          (p) =>
            `${str(get(p, 'port')) ?? '?'}->${str(get(p, 'targetPort')) ?? str(get(p, 'port')) ?? '?'}/${str(get(p, 'protocol')) ?? 'TCP'}`,
        )
        .slice(0, 10);
      if (ports.length) attrs.ports = ports.join(',');
    }
    if (r.kind === 'Ingress') {
      const hosts = arr(get(spec, 'rules'))
        .map((x) => str(get(x, 'host')))
        .filter((x): x is string => x !== undefined);
      if (hosts.length) attrs.hosts = [...new Set(hosts)].slice(0, 10).join(',');
    }
    if (r.kind === 'Secret') {
      attrs.secretType = str(get(d, 'type'));
      attrs.dataKeys = keys(get(d, 'data')).length + keys(get(d, 'stringData')).length;
    }
    if (r.kind === 'ConfigMap')
      attrs.dataKeys = keys(get(d, 'data')).length + keys(get(d, 'binaryData')).length;
    b.node(r.id, {
      label: showTokens(r.name),
      kind: r.kind.toLowerCase(),
      group: r.scope.group,
      attrs,
      // a name that only exists at render time cannot be matched to anything: say so instead of guessing
      ...(hasToken(r.name) ? { unresolved: true, reason: 'templated-name' } : {}),
    });
  }

  const find = (from: Resource, kind: string, name: string): Resource | undefined =>
    byId.get(mkId('k8s', from.scope.key, kind, name));
  const ph = (from: Resource, kind: string, name: string, reason: string): string => {
    const id = mkId('unresolved', 'k8s', from.scope.key, kind, name);
    b.unresolvedNode(id, {
      label: showTokens(name),
      kind: kind.toLowerCase(),
      reason,
      group: from.scope.group,
      attrs: { k8sKind: kind },
    });
    return id;
  };
  const ref = (
    from: Resource,
    kind: string,
    name: string | undefined,
    edge: string,
    reason: string,
    label?: string,
  ) => {
    if (name === undefined) return;
    const t = find(from, kind, name);
    if (t) b.edge(from.id, t.id, { kind: edge, label });
    else
      b.edge(from.id, ph(from, kind, name, reason), {
        kind: edge,
        label,
        unresolved: true,
        reason,
      });
  };

  // workload -> config / secret / pvc references
  for (const r of list) {
    const tpl = podTemplate(r);
    if (!tpl) continue;
    for (const v of arr(get(tpl.spec, 'volumes'))) {
      ref(
        r,
        'ConfigMap',
        nameOf(get(get(v, 'configMap'), 'name')),
        'uses-config',
        'undefined-configmap',
      );
      ref(
        r,
        'Secret',
        nameOf(get(get(v, 'secret'), 'secretName')),
        'uses-secret',
        'undefined-secret',
      );
      ref(
        r,
        'PersistentVolumeClaim',
        nameOf(get(get(v, 'persistentVolumeClaim'), 'claimName')),
        'mounts',
        'undefined-pvc',
      );
      for (const s of arr(get(get(v, 'projected'), 'sources'))) {
        ref(
          r,
          'ConfigMap',
          nameOf(get(get(s, 'configMap'), 'name')),
          'uses-config',
          'undefined-configmap',
        );
        ref(r, 'Secret', nameOf(get(get(s, 'secret'), 'name')), 'uses-secret', 'undefined-secret');
      }
    }
    for (const field of ['containers', 'initContainers'])
      for (const c of arr(get(tpl.spec, field))) {
        for (const ef of arr(get(c, 'envFrom'))) {
          ref(
            r,
            'ConfigMap',
            nameOf(get(get(ef, 'configMapRef'), 'name')),
            'uses-config',
            'undefined-configmap',
          );
          ref(
            r,
            'Secret',
            nameOf(get(get(ef, 'secretRef'), 'name')),
            'uses-secret',
            'undefined-secret',
          );
        }
        for (const e of arr(get(c, 'env'))) {
          const vf = get(e, 'valueFrom');
          ref(
            r,
            'ConfigMap',
            nameOf(get(get(vf, 'configMapKeyRef'), 'name')),
            'uses-config',
            'undefined-configmap',
          );
          ref(
            r,
            'Secret',
            nameOf(get(get(vf, 'secretKeyRef'), 'name')),
            'uses-secret',
            'undefined-secret',
          );
        }
      }
  }

  // Service -> workloads by label selector
  const workloads = list.filter((r) => WORKLOADS.has(r.kind));
  for (const s of list) {
    if (s.kind !== 'Service') continue;
    const sel = get(get(s.doc, 'spec'), 'selector');
    const pairs = keys(sel)
      .map((k) => [k, str(get(sel, k))] as const)
      .filter((p): p is readonly [string, string] => p[1] !== undefined);
    if (pairs.length === 0) continue;
    let matched = 0;
    for (const w of workloads) {
      if (w.scope.key !== s.scope.key || (s.scope.useNamespace && w.namespace !== s.namespace))
        continue;
      const labels = podTemplate(w)?.labels;
      if (pairs.every(([k, v]) => str(get(labels, k)) === v)) {
        b.edge(s.id, w.id, { kind: 'selects' });
        matched++;
      }
    }
    if (matched === 0) {
      const text = pairs
        .map(([k, v]) => `${k}=${v}`)
        .sort(cmp)
        .join(',');
      const id = mkId('unresolved', 'k8s', s.scope.key, 'selector', text);
      b.unresolvedNode(id, {
        label: `selector ${clean(showTokens(text), 120)}`,
        kind: 'selector',
        reason: 'selector-matches-nothing',
        group: s.scope.group,
      });
      b.edge(s.id, id, { kind: 'selects', unresolved: true, reason: 'selector-matches-nothing' });
    }
  }

  // Ingress -> Services, TLS secrets
  for (const i of list) {
    if (i.kind !== 'Ingress') continue;
    const spec = get(i.doc, 'spec');
    const backendName = (be: unknown): string | undefined =>
      nameOf(get(get(be, 'service'), 'name')) ?? nameOf(get(be, 'serviceName'));
    const db = backendName(get(spec, 'defaultBackend'));
    ref(i, 'Service', db, 'routes', 'undefined-service', '(default)');
    for (const rule of arr(get(spec, 'rules'))) {
      const host = str(get(rule, 'host')) ?? '*';
      for (const p of arr(get(get(rule, 'http'), 'paths'))) {
        const path = str(get(p, 'path')) ?? '/';
        const name = backendName(get(p, 'backend'));
        const label = `${showTokens(host)}${showTokens(path)}`;
        if (name === undefined) continue;
        const t = find(i, 'Service', name);
        const target = t ? t.id : ph(i, 'Service', name, 'undefined-service');
        b.edge(i.id, target, {
          kind: 'routes',
          label,
          dedupe: false,
          unresolved: !t || undefined,
          reason: t ? undefined : 'undefined-service',
        });
      }
    }
    for (const tls of arr(get(spec, 'tls')))
      ref(i, 'Secret', nameOf(get(tls, 'secretName')), 'uses-secret', 'undefined-secret');
  }

  // HPA -> scale target
  for (const h of list) {
    if (h.kind !== 'HorizontalPodAutoscaler') continue;
    const t = get(get(h.doc, 'spec'), 'scaleTargetRef');
    const k = nameOf(get(t, 'kind'));
    const n = nameOf(get(t, 'name'));
    if (k !== undefined && n !== undefined) ref(h, k, n, 'scales', 'undefined-workload');
  }
}
