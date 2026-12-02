// docker-compose topology: services, networks, named volumes, secrets, configs and the relations between
// them. Environment VALUES and secret contents are never read into the IR: only names and counts.
// Pure and worker-safe.
import { posix } from 'node:path';
import type { IrBuilder, Report } from '../m7a/ir.ts';
import { arr, clean, get, isObj, keys, mkId, redactUrl, str } from '../m7a/text.ts';

export interface ComposeDoc {
  file: string;
  doc: Record<string, unknown>;
}

const MAX_PORT_ITEMS = 20;
const MAX_PORT_CHARS = 500;

const isNameLike = (s: string): boolean =>
  !/^[./~$]/.test(s) && !s.includes('/') && !s.includes('\\');

export function analyzeCompose(
  b: IrBuilder,
  report: Report,
  docs: ComposeDoc[],
): { services: number } {
  let services = 0;
  const nodeIds = new Map<string, string>(); // `${file}\0service\0${name}` -> id
  const kindKey = (file: string, kind: string, name: string) => `${file}\u0000${kind}\u0000${name}`;

  // pass 1: groups and nodes
  for (const { file, doc } of docs) {
    const group = mkId('group', 'compose', file);
    b.group(group, { label: file });
    const top = (section: string, kind: string) => {
      for (const name of keys(get(doc, section))) {
        const def = get(get(doc, section), name);
        const id = mkId('compose', file, kind, name);
        b.node(id, {
          label: name,
          kind,
          group,
          attrs: {
            external:
              get(def, 'external') !== undefined && get(def, 'external') !== false
                ? true
                : undefined,
            driver: str(get(def, 'driver')),
            file,
          },
        });
        nodeIds.set(kindKey(file, kind, name), id);
      }
    };
    top('networks', 'network');
    top('volumes', 'volume');
    top('secrets', 'secret');
    top('configs', 'config');
    for (const name of keys(get(doc, 'services'))) {
      services++;
      const svc = get(get(doc, 'services'), name);
      const id = mkId('compose', file, 'service', name);
      const env = get(svc, 'environment');
      const envNames = Array.isArray(env)
        ? env.map((e) => (typeof e === 'string' ? e.split('=')[0]! : '')).filter(Boolean)
        : keys(env);
      const ports = arr(get(svc, 'ports'))
        .map((p) =>
          isObj(p)
            ? `${str(get(p, 'published')) ?? ''}:${str(get(p, 'target')) ?? ''}`
            : (str(p) ?? ''),
        )
        .filter(Boolean)
        // a comma inside one item would read as two items in the comma-joined attr: keep it one item the grammar rejects
        .map((p) => clean(p.replaceAll(',', ';'), 500));
      // whole items only: at most 20 and 500 characters joined; what is left out is counted, never cut mid-item
      let keptPorts = 0;
      let portChars = 0;
      while (keptPorts < ports.length && keptPorts < MAX_PORT_ITEMS) {
        const next = portChars + (keptPorts > 0 ? 1 : 0) + ports[keptPorts]!.length;
        if (next > MAX_PORT_CHARS) break;
        portChars = next;
        keptPorts++;
      }
      const portsLeftOut = ports.length - keptPorts;
      if (portsLeftOut > 0) b.truncated.add('ports');
      const build = get(svc, 'build');
      const buildContext = typeof build === 'string' ? build : str(get(build, 'context'));
      const image = str(get(svc, 'image'));
      const vols = arr(get(svc, 'volumes'));
      let bind = 0;
      for (const v of vols) {
        const src = isObj(v) ? str(get(v, 'source')) : str(v)?.split(':')[0];
        if (
          isObj(v)
            ? get(v, 'type') === 'bind'
            : src !== undefined && src !== '' && !isNameLike(src) && str(v)!.includes(':')
        )
          bind++;
      }
      const envFile = get(svc, 'env_file');
      b.node(id, {
        label: name,
        kind: 'service',
        group,
        attrs: {
          image:
            image === undefined
              ? undefined
              : /:[^/@]*@/.test(image)
                ? '(redacted)'
                : clean(redactUrl(image), 200),
          build: buildContext === undefined ? undefined : clean(redactUrl(buildContext), 200),
          ports: keptPorts ? ports.slice(0, keptPorts).join(',') : undefined,
          portsTruncated: portsLeftOut > 0 ? portsLeftOut : undefined,
          envCount: envNames.length,
          envNames: envNames.length ? envNames.slice(0, 20).join(',') : undefined,
          envFiles: Array.isArray(envFile) ? envFile.length : envFile !== undefined ? 1 : undefined,
          bindMounts: bind || undefined,
          replicas:
            typeof get(get(svc, 'deploy'), 'replicas') === 'number'
              ? (get(get(svc, 'deploy'), 'replicas') as number)
              : undefined,
          profiles: Array.isArray(get(svc, 'profiles'))
            ? arr(get(svc, 'profiles')).map(String).join(',')
            : undefined,
          file,
        },
      });
      nodeIds.set(kindKey(file, 'service', name), id);
    }
    if (get(doc, 'include') !== undefined)
      report.unsupported('compose include', arr(get(doc, 'include')).length || 1);
  }

  // pass 2: edges
  for (const { file, doc } of docs) {
    const group = mkId('group', 'compose', file);
    const need = (kind: string, name: string, reason: string, label = name): string => {
      const hit = nodeIds.get(kindKey(file, kind, name));
      if (hit) return hit;
      const id = mkId('unresolved', 'compose', file, kind, name);
      b.unresolvedNode(id, { label, kind, group, reason, attrs: { file } });
      return id;
    };
    const link = (
      from: string,
      kind: string,
      name: string,
      edge: string,
      reason: string,
      attrs?: Record<string, string | undefined>,
    ) => {
      const hit = nodeIds.get(kindKey(file, kind, name));
      const to = hit ?? need(kind, name, reason);
      b.edge(from, to, {
        kind: edge,
        attrs,
        unresolved: hit ? undefined : true,
        reason: hit ? undefined : reason,
      });
    };
    for (const name of keys(get(doc, 'services'))) {
      const svc = get(get(doc, 'services'), name);
      const from = nodeIds.get(kindKey(file, 'service', name));
      if (!from) continue;
      const dep = get(svc, 'depends_on');
      if (Array.isArray(dep)) {
        for (const d of dep)
          if (typeof d === 'string') link(from, 'service', d, 'depends_on', 'undefined-service');
      } else {
        for (const d of keys(dep))
          link(from, 'service', d, 'depends_on', 'undefined-service', {
            condition: str(get(get(dep, d), 'condition')),
          });
      }
      for (const l of arr(get(svc, 'links')))
        if (typeof l === 'string')
          link(from, 'service', l.split(':')[0]!, 'link', 'undefined-service');
      for (const l of arr(get(svc, 'volumes_from')))
        if (typeof l === 'string')
          link(from, 'service', l.split(':')[0]!, 'volumes_from', 'undefined-service');
      const nets = get(svc, 'networks');
      const netNames = Array.isArray(nets)
        ? nets.filter((x): x is string => typeof x === 'string')
        : keys(nets);
      for (const n of netNames) {
        if (n === 'default' && !nodeIds.has(kindKey(file, 'network', 'default'))) {
          const id = mkId('compose', file, 'network', 'default');
          b.node(id, { label: 'default', kind: 'network', group, attrs: { implicit: true, file } });
          nodeIds.set(kindKey(file, 'network', 'default'), id);
        }
        link(from, 'network', n, 'network', 'undefined-network');
      }
      for (const v of arr(get(svc, 'volumes'))) {
        let src: string | undefined;
        if (typeof v === 'string' && v.includes(':')) src = v.split(':')[0];
        else if (isObj(v) && get(v, 'type') === 'volume') src = str(get(v, 'source'));
        if (src && isNameLike(src)) link(from, 'volume', src, 'mounts', 'undefined-volume');
      }
      for (const [section, kind, edge, reason] of [
        ['secrets', 'secret', 'secret', 'undefined-secret'],
        ['configs', 'config', 'config', 'undefined-config'],
      ] as const)
        for (const s of arr(get(svc, section))) {
          const name2 = typeof s === 'string' ? s : str(get(s, 'source'));
          if (name2) link(from, kind, name2, edge, reason);
        }
      const ext = get(svc, 'extends');
      if (ext !== undefined) {
        const target = typeof ext === 'string' ? ext : str(get(ext, 'service'));
        const efile = isObj(ext) ? str(get(ext, 'file')) : undefined;
        if (target) {
          if (efile === undefined) link(from, 'service', target, 'extends', 'undefined-service');
          else {
            const path = posix.normalize(posix.join(posix.dirname(file), efile));
            const hit = nodeIds.get(kindKey(path, 'service', target));
            if (hit) b.edge(from, hit, { kind: 'extends' });
            else {
              const id = mkId('unresolved', 'compose', file, 'extends', path, target);
              b.unresolvedNode(id, {
                label: target,
                kind: 'service',
                group,
                reason: 'unanalyzed-file',
                attrs: { file },
              });
              b.edge(from, id, { kind: 'extends', unresolved: true, reason: 'unanalyzed-file' });
            }
          }
        }
      }
    }
  }
  return { services };
}
