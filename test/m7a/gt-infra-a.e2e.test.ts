/* eslint-disable @typescript-eslint/no-explicit-any */
// analyze_infra ground truth, part A: docker-compose, Kubernetes and Helm.
// Written black-box from docs/knowledge/spec/analyze_infra.md + analyze_common.md: every expected
// node, edge and unresolved item below was derived BY HAND from the fixture text next to it.
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  allOutputText,
  call,
  closeAll,
  connect,
  expectCommon,
  expectEdges,
  expectNodes,
  expectNoDuplicateEdges,
  field,
  makeTmp,
  n,
  nodeReasons,
  u,
  type E,
  type NodeSpec,
  type Tmp,
} from '../helpers/m7a-gt-b.ts';

const ZERO_SKIPPED = {
  ignored: 0,
  secret: 0,
  symlink: 0,
  special: 0,
  hostileName: 0,
  binary: 0,
  tooLarge: 0,
  unreadable: 0,
  unclassified: 0,
};

let tmp: Tmp;
let client: Awaited<ReturnType<typeof connect>>;
const analyze = (root: string, extra: Record<string, unknown> = {}) =>
  call(client, 'analyze_infra', { path: root, ...extra });

beforeAll(async () => {
  tmp = makeTmp('gti-a');
  client = await connect({ outDir: tmp.newOut(), roots: tmp.inDir });
}, 60_000);
afterAll(async () => {
  await closeAll();
  tmp?.cleanup();
});

// =====================================================================================================
// docker-compose
// =====================================================================================================
//
// docker-compose.yml (file F) and compose.base.yml (file B), both classified `compose` (rule 4).
//
// Nodes of F (group G = group:compose:F, every node in it):
//   services  web api base db cache ext ext2 worker priv
//   networks  front back (declared) | default (implicit: `worker` lists `default`, nobody declares it)
//   volume    data      secret dbpass      config appcfg
//   placeholders (unresolved):
//     web.volumes  `missingvol:/x`     -> volume missingvol    (undefined-volume)
//     web.secrets  nosecret            -> secret nosecret      (undefined-secret)
//     web.configs  nocfg               -> config nocfg         (undefined-config)
//     api.depends_on ghost             -> service ghost        (undefined-service)
//     api.networks nonet               -> network nonet        (undefined-network)
//     ext2.extends {file: missing.yml} -> extends:missing.yml:lib (unanalyzed-file)
// Nodes of B: service shared, network back (declared there).
//
// Edges (source -> target [kind]); host-path mounts (`./src:/app/src`, `/abs/host:/mnt:ro`) have none:
//   web: db depends_on(service_healthy), cache depends_on(service_started), db link,
//        front network, back network, data mounts, missingvol mounts(unres), dbpass secret,
//        nosecret secret(unres), appcfg config, nocfg config(unres)                          = 11
//   api: db depends_on, ghost depends_on(unres), web volumes_from, front network,
//        nonet network(unres), base extends                                                  = 6
//   base: front network; db: back network, data mounts; cache: back network;
//   ext: compose.base.yml shared extends, front network; ext2: unres extends, front network;
//   worker: default network; priv: front network; (B) shared: back network                   = 11
//   total 28.
// Env VALUES (hunter2, key-value-1, hunter3) and the image credentials (pw-leak-77) never appear.

const CF = 'docker-compose.yml';
const CB = 'compose.base.yml';
const P = `compose:${CF}:`;
const G = `group:compose:${CF}`;
const PB = `compose:${CB}:`;
const GB = `group:compose:${CB}`;
const UP = `unresolved:compose:${CF}:`;

const COMPOSE_FILES = {
  [CF]: `services:
  web:
    image: nginx:1.25
    ports:
      - "8080:80"
    environment:
      DB_PASSWORD: hunter2
      API_KEY: key-value-1
    env_file:
      - ./web.env
    depends_on:
      db:
        condition: service_healthy
      cache:
        condition: service_started
    links:
      - db:database
    networks:
      - front
      - back
    volumes:
      - data:/var/lib/data
      - ./src:/app/src
      - /abs/host:/mnt:ro
      - missingvol:/x
    secrets:
      - dbpass
      - nosecret
    configs:
      - appcfg
      - nocfg
  api:
    image: myapi:2
    build:
      context: ./api
    depends_on: [db, ghost]
    volumes_from:
      - web
    networks: [front, nonet]
    extends:
      service: base
  base:
    image: busybox
    networks: [front]
  db:
    image: postgres:16
    environment:
      - POSTGRES_PASSWORD=hunter3
      - POSTGRES_USER=app
    networks: [back]
    volumes:
      - data:/var/lib/postgresql/data
  cache:
    image: redis:7
    deploy:
      replicas: 2
    profiles: [dev]
    networks: [back]
  ext:
    image: ext
    networks: [front]
    extends:
      file: compose.base.yml
      service: shared
  ext2:
    image: ext2
    networks: [front]
    extends:
      file: missing.yml
      service: lib
  worker:
    image: worker
    networks: [default]
  priv:
    image: user:pw-leak-77@registry.example.com/team/app:1
    networks: [front]
networks:
  front:
  back:
    driver: bridge
    external: true
volumes:
  data:
    driver: local
secrets:
  dbpass:
    file: ./dbpass.txt
configs:
  appcfg:
    file: ./app.cfg
include:
  - other.yml
`,
  [CB]: `services:
  shared:
    image: shared:1
    networks: [back]
networks:
  back: {}
`,
};

const svc = (name: string, attrs?: Record<string, unknown>): NodeSpec =>
  n(`${P}service:${name}`, 'service', name, G, { attrs: { file: CF, ...attrs } });

const COMPOSE_MAIN_NODES: NodeSpec[] = [
  svc('web', {
    image: 'nginx:1.25',
    ports: '8080:80',
    envCount: 2,
    envNames: expect.stringContaining('DB_PASSWORD'),
    envFiles: 1,
    bindMounts: 2,
  }),
  svc('api', { image: 'myapi:2', build: expect.stringContaining('api') }),
  svc('base', { image: 'busybox' }),
  svc('db', {
    image: 'postgres:16',
    envCount: 2,
    envNames: expect.stringContaining('POSTGRES_USER'),
  }),
  svc('cache', { image: 'redis:7', replicas: 2, profiles: expect.stringContaining('dev') }),
  svc('ext'),
  svc('ext2'),
  svc('worker'),
  svc('priv', { image: '(redacted)' }),
  n(`${P}network:front`, 'network', 'front', G),
  n(`${P}network:back`, 'network', 'back', G, { attrs: { external: true, driver: 'bridge' } }),
  n(`${P}network:default`, 'network', 'default', G, { attrs: { implicit: true } }),
  n(`${P}volume:data`, 'volume', 'data', G, { attrs: { driver: 'local' } }),
  n(`${P}secret:dbpass`, 'secret', 'dbpass', G),
  n(`${P}config:appcfg`, 'config', 'appcfg', G),
  u(`${UP}volume:missingvol`, 'undefined-volume'),
  u(`${UP}secret:nosecret`, 'undefined-secret'),
  u(`${UP}config:nocfg`, 'undefined-config'),
  u(`${UP}service:ghost`, 'undefined-service'),
  u(`${UP}network:nonet`, 'undefined-network'),
  u(`${UP}extends:missing.yml:lib`, 'unanalyzed-file'),
];
const COMPOSE_BASE_NODES: NodeSpec[] = [
  n(`${PB}service:shared`, 'service', 'shared', GB),
  n(`${PB}network:back`, 'network', 'back', GB),
];
const COMPOSE_MAIN_EDGES: E[] = [
  [`${P}service:web`, `${P}service:db`, 'depends_on'],
  [`${P}service:web`, `${P}service:cache`, 'depends_on'],
  [`${P}service:web`, `${P}service:db`, 'link'],
  [`${P}service:web`, `${P}network:front`, 'network'],
  [`${P}service:web`, `${P}network:back`, 'network'],
  [`${P}service:web`, `${P}volume:data`, 'mounts'],
  [`${P}service:web`, `${UP}volume:missingvol`, 'mounts'],
  [`${P}service:web`, `${P}secret:dbpass`, 'secret'],
  [`${P}service:web`, `${UP}secret:nosecret`, 'secret'],
  [`${P}service:web`, `${P}config:appcfg`, 'config'],
  [`${P}service:web`, `${UP}config:nocfg`, 'config'],
  [`${P}service:api`, `${P}service:db`, 'depends_on'],
  [`${P}service:api`, `${UP}service:ghost`, 'depends_on'],
  [`${P}service:api`, `${P}service:web`, 'volumes_from'],
  [`${P}service:api`, `${P}network:front`, 'network'],
  [`${P}service:api`, `${UP}network:nonet`, 'network'],
  [`${P}service:api`, `${P}service:base`, 'extends'],
  [`${P}service:base`, `${P}network:front`, 'network'],
  [`${P}service:db`, `${P}network:back`, 'network'],
  [`${P}service:db`, `${P}volume:data`, 'mounts'],
  [`${P}service:cache`, `${P}network:back`, 'network'],
  [`${P}service:ext`, `${PB}service:shared`, 'extends'],
  [`${P}service:ext`, `${P}network:front`, 'network'],
  [`${P}service:ext2`, `${UP}extends:missing.yml:lib`, 'extends'],
  [`${P}service:ext2`, `${P}network:front`, 'network'],
  [`${P}service:worker`, `${P}network:default`, 'network'],
  [`${P}service:priv`, `${P}network:front`, 'network'],
];
const COMPOSE_BASE_EDGES: E[] = [[`${PB}service:shared`, `${PB}network:back`, 'network']];

describe('analyze_infra: docker-compose', () => {
  let root: string;
  beforeAll(() => {
    root = tmp.put('compose', COMPOSE_FILES);
  });

  it('matches the hand-derived nodes, edges, groups, unresolved items and summary', async () => {
    const r = await analyze(root);
    const f = expectCommon(r, {
      analyzer: 'infra',
      stem: 'infra',
      root: 'compose',
      base: tmp.base,
    });
    const sc = r.structuredContent;
    expectNodes(f.ir, [...COMPOSE_MAIN_NODES, ...COMPOSE_BASE_NODES]);
    expectEdges(f.ir, [...COMPOSE_MAIN_EDGES, ...COMPOSE_BASE_EDGES]);
    expectNoDuplicateEdges(f.ir);
    expect(sc.counts).toEqual({ nodes: 23, edges: 28, groups: 2 });
    expect(
      [...f.ir.groups]
        .sort((a: any, b: any) => a.id.localeCompare(b.id))
        .map((g: any) => [g.id, g.label]),
    ).toEqual([
      [GB, CB],
      [G, CF],
    ]);
    expect(nodeReasons(f.ir)).toEqual({
      'undefined-volume': 1,
      'undefined-secret': 1,
      'undefined-config': 1,
      'undefined-service': 1,
      'undefined-network': 1,
      'unanalyzed-file': 1,
    });
    expect(sc.unresolved.nodes).toBe(6);
    expect(sc.files.analyzed).toBe(2);
    expect(sc.files.byKind).toEqual({ compose: 2 });
    expect(sc.files.skipped).toEqual(ZERO_SKIPPED);
    expect(sc.unsupported).toEqual({ 'compose include': 1 });
    expect(sc.parseErrors.count).toBe(0);
    expect(sc.truncated).toEqual([]);
    expect(field(sc, 'composeServices')).toBe(10);
  });

  it('depends_on carries the condition attribute (list and map forms both give edges)', async () => {
    const r = await analyze(root);
    const { ir } = expectCommon(r, {
      analyzer: 'infra',
      stem: 'infra',
      root: 'compose',
      base: tmp.base,
    });
    const dep = (a: string, b: string) =>
      ir.edges.find(
        (e: any) =>
          e.source === `${P}service:${a}` &&
          e.target === `${P}service:${b}` &&
          e.kind === 'depends_on',
      );
    expect(dep('web', 'db').attrs?.condition).toBe('service_healthy');
    expect(dep('web', 'cache').attrs?.condition).toBe('service_started');
    expect(dep('api', 'db')).toBeDefined(); // list form
  });

  it('never outputs environment values, image credentials or secret file contents', async () => {
    const r = await analyze(root);
    const text = allOutputText(r);
    for (const leak of ['hunter2', 'hunter3', 'key-value-1', 'pw-leak-77', 'POSTGRES_PASSWORD=']) {
      expect(text, leak).not.toContain(leak);
    }
    // variable NAMES are allowed
    expect(text).toContain('DB_PASSWORD');
  });

  it('analyzing the single file: extends into the not-analyzed sibling becomes unanalyzed-file', async () => {
    const r = await analyze(join(root, CF));
    const f = expectCommon(r, { analyzer: 'infra', stem: 'infra', root: CF, base: tmp.base });
    const moved = `${UP}extends:compose.base.yml:shared`;
    expectNodes(f.ir, [...COMPOSE_MAIN_NODES, u(moved, 'unanalyzed-file')]);
    expectEdges(f.ir, [
      ...COMPOSE_MAIN_EDGES.filter((e) => e[1] !== `${PB}service:shared`),
      [`${P}service:ext`, moved, 'extends'],
    ]);
    expect(r.structuredContent.files.byKind).toEqual({ compose: 1 });
    expect(nodeReasons(f.ir)['unanalyzed-file']).toBe(2);
  });

  it('kinds filter: compose only keeps the result, terraform only analyzes nothing', async () => {
    const only = await analyze(root, { kinds: ['compose'] });
    const a = expectCommon(only, {
      analyzer: 'infra',
      stem: 'infra',
      root: 'compose',
      base: tmp.base,
    });
    expect(a.ir.nodes).toHaveLength(23);
    const none = await analyze(root, { kinds: ['terraform'] });
    const b = expectCommon(none, {
      analyzer: 'infra',
      stem: 'infra',
      root: 'compose',
      base: tmp.base,
    });
    expect(b.ir.nodes).toHaveLength(0);
    expect(none.structuredContent.files.byKind?.compose ?? 0).toBe(0);
  });
});

// =====================================================================================================
// Kubernetes
// =====================================================================================================
//
// app.yaml (23 documents), list.yaml (`kind: List`), extra.yaml, notes.yaml (not Kubernetes: unclassified).
// Resource ids are k8s:ns:<ns>:<Kind>:<name>; group group:k8s:ns:default / group:k8s:ns:other.
//
// Workloads: Deployment web (template labels app=web,tier=front, 3 replicas), Deployment listed
// (from the List, labels app=listed), StatefulSet db (app=db), DaemonSet agent (app=agent),
// Job migrate (job=migrate), CronJob nightly (jobTemplate labels app=nightly).
// Services: web-svc{app=web} -> web; front-svc{app=web,tier=front} -> web; db-svc{app=db} -> db;
//   orphan-svc{app=web,tier=back} matches nothing -> unresolved selector node
//   unresolved:k8s:ns:default:selector:app=web,tier=back (kind selector, reason selector-matches-nothing);
//   ext-svc (ExternalName, no selector) has no edge; x-svc in namespace `other` selects app=web but the
//   Deployment lives in `default` (same namespace only) -> unresolved:k8s:ns:other:selector:app=web.
// Ingress web-ing: defaultBackend -> web-svc routes "(default)"; rule example.test /api -> web-svc
//   routes "example.test/api"; rule without host "/" -> web-svc routes "*/"; example.test /gone ->
//   nosuch-svc (placeholder, undefined-service); tls secretName tls-secret uses-secret.
// web: web-config uses-config (envFrom AND volume: ONE edge), web-secret uses-secret (envFrom),
//   db-secret uses-secret (env valueFrom), log-config uses-config (valueFrom), vol-secret uses-secret
//   (volume), proj-config uses-config + proj-secret uses-secret (projected), web-pvc mounts,
//   ghost-pvc mounts (undefined-pvc).
// db and migrate: db-secret uses-secret. nightly: web-pvc mounts (jobTemplate volume).
// agent: no-such-config uses-config (undefined-configmap), no-such-secret uses-secret (undefined-secret).
// HPA web-hpa scales web; ghost-hpa scales Deployment ghost (undefined-workload). listed: from-list uses-config.
// Unsupported: NetworkPolicy x1, ServiceAccount x2 (one inside the List), ConfigMap without name x1,
// a second ConfigMap web-config -> duplicate. Secret values (TOPSECRET, base64 data) never appear.

const KS = 'k8s';
const GD = 'group:k8s:ns:default';
const GO = 'group:k8s:ns:other';
const UD = 'unresolved:k8s:ns:default:';

const K8S_APP = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
  labels:
    app: web
spec:
  replicas: 3
  selector:
    matchLabels:
      app: web
  template:
    metadata:
      labels:
        app: web
        tier: front
    spec:
      containers:
        - name: main
          image: nginx:1.25
          envFrom:
            - configMapRef:
                name: web-config
            - secretRef:
                name: web-secret
          env:
            - name: DB_PASS
              valueFrom:
                secretKeyRef:
                  name: db-secret
                  key: password
            - name: LEVEL
              valueFrom:
                configMapKeyRef:
                  name: log-config
                  key: level
            - name: PLAIN
              value: plainvalue-xyz
        - name: side
          image: busybox
      volumes:
        - name: cfg
          configMap:
            name: web-config
        - name: sec
          secret:
            secretName: vol-secret
        - name: proj
          projected:
            sources:
              - configMap:
                  name: proj-config
              - secret:
                  name: proj-secret
        - name: data
          persistentVolumeClaim:
            claimName: web-pvc
        - name: lost
          persistentVolumeClaim:
            claimName: ghost-pvc
---
apiVersion: v1
kind: Service
metadata:
  name: web-svc
spec:
  type: NodePort
  selector:
    app: web
  ports:
    - port: 80
      targetPort: 8080
---
apiVersion: v1
kind: Service
metadata:
  name: front-svc
spec:
  selector:
    app: web
    tier: front
  ports:
    - port: 81
      targetPort: 8081
      protocol: UDP
---
apiVersion: v1
kind: Service
metadata:
  name: orphan-svc
spec:
  selector:
    tier: back
    app: web
  ports:
    - port: 9090
      targetPort: 9090
---
apiVersion: v1
kind: Service
metadata:
  name: db-svc
spec:
  selector:
    app: db
  ports:
    - port: 5432
      targetPort: 5432
---
apiVersion: v1
kind: Service
metadata:
  name: ext-svc
spec:
  type: ExternalName
  externalName: db.example.test
---
apiVersion: v1
kind: Service
metadata:
  name: x-svc
  namespace: other
spec:
  selector:
    app: web
  ports:
    - port: 80
      targetPort: 80
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web-ing
spec:
  defaultBackend:
    service:
      name: web-svc
      port:
        number: 80
  tls:
    - hosts:
        - example.test
      secretName: tls-secret
  rules:
    - host: example.test
      http:
        paths:
          - path: /api
            pathType: Prefix
            backend:
              service:
                name: web-svc
                port:
                  number: 80
          - path: /gone
            pathType: Prefix
            backend:
              service:
                name: nosuch-svc
                port:
                  number: 80
    - http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: web-svc
                port:
                  number: 80
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: web-config
data:
  k1: v1
  k2: v2
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: log-config
data:
  level: debug
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: proj-config
data:
  p: q
---
apiVersion: v1
kind: Secret
metadata:
  name: web-secret
type: Opaque
stringData:
  token: TOPSECRET
---
apiVersion: v1
kind: Secret
metadata:
  name: db-secret
data:
  password: cGFzcw==
---
apiVersion: v1
kind: Secret
metadata:
  name: vol-secret
data:
  a: eA==
  b: eQ==
---
apiVersion: v1
kind: Secret
metadata:
  name: proj-secret
data:
  x: eA==
---
apiVersion: v1
kind: Secret
metadata:
  name: tls-secret
type: kubernetes.io/tls
data:
  tls.crt: Y2VydA==
  tls.key: a2V5
---
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: web-pvc
spec:
  accessModes: [ReadWriteOnce]
  resources:
    requests:
      storage: 1Gi
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: web-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: web
  minReplicas: 1
  maxReplicas: 5
---
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: ghost-hpa
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: ghost
  minReplicas: 1
  maxReplicas: 2
---
apiVersion: apps/v1
kind: StatefulSet
metadata:
  name: db
spec:
  replicas: 1
  serviceName: db-svc
  selector:
    matchLabels:
      app: db
  template:
    metadata:
      labels:
        app: db
    spec:
      containers:
        - name: pg
          image: postgres:16
          envFrom:
            - secretRef:
                name: db-secret
---
apiVersion: apps/v1
kind: DaemonSet
metadata:
  name: agent
spec:
  selector:
    matchLabels:
      app: agent
  template:
    metadata:
      labels:
        app: agent
    spec:
      containers:
        - name: a
          image: agent:1
          envFrom:
            - configMapRef:
                name: no-such-config
            - secretRef:
                name: no-such-secret
---
apiVersion: batch/v1
kind: Job
metadata:
  name: migrate
spec:
  template:
    metadata:
      labels:
        job: migrate
    spec:
      restartPolicy: Never
      containers:
        - name: m
          image: migrate:1
          env:
            - name: PASS
              valueFrom:
                secretKeyRef:
                  name: db-secret
                  key: password
---
apiVersion: batch/v1
kind: CronJob
metadata:
  name: nightly
spec:
  schedule: "0 3 * * *"
  jobTemplate:
    spec:
      template:
        metadata:
          labels:
            app: nightly
        spec:
          restartPolicy: Never
          containers:
            - name: c
              image: cron:1
          volumes:
            - name: d
              persistentVolumeClaim:
                claimName: web-pvc
`;

const K8S_LIST = `apiVersion: v1
kind: List
items:
  - apiVersion: v1
    kind: ConfigMap
    metadata:
      name: from-list
    data:
      a: b
  - apiVersion: v1
    kind: ServiceAccount
    metadata:
      name: sa-one
  - apiVersion: apps/v1
    kind: Deployment
    metadata:
      name: listed
    spec:
      replicas: 1
      selector:
        matchLabels:
          app: listed
      template:
        metadata:
          labels:
            app: listed
        spec:
          containers:
            - name: l
              image: l:1
          volumes:
            - name: v
              configMap:
                name: from-list
`;

const K8S_EXTRA = `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: np
spec: {}
---
apiVersion: v1
kind: ServiceAccount
metadata:
  name: sa-two
---
apiVersion: v1
kind: ConfigMap
data:
  x: y
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: web-config
data:
  dup: z
`;

const k = (kind: string, name: string, ns = 'default') => `k8s:ns:${ns}:${kind}:${name}`;
const kn = (
  kind: string,
  name: string,
  attrs: Record<string, unknown> = {},
  ns = 'default',
): NodeSpec =>
  n(k(kind, name, ns), kind.toLowerCase(), name, ns === 'default' ? GD : GO, {
    attrs: { k8sKind: kind, namespace: ns, ...attrs },
  });

const K8S_NODES: NodeSpec[] = [
  kn('Deployment', 'web', {
    replicas: 3,
    images: expect.stringContaining('busybox'),
    file: 'app.yaml',
  }),
  kn('Deployment', 'listed', { replicas: 1, file: 'list.yaml' }),
  kn('StatefulSet', 'db', { replicas: 1 }),
  kn('DaemonSet', 'agent'),
  kn('Job', 'migrate'),
  kn('CronJob', 'nightly', { schedule: '0 3 * * *' }),
  kn('Service', 'web-svc', {
    serviceType: 'NodePort',
    ports: expect.stringContaining('80->8080/TCP'),
  }),
  kn('Service', 'front-svc', {
    serviceType: 'ClusterIP',
    ports: expect.stringContaining('81->8081/UDP'),
  }),
  kn('Service', 'orphan-svc'),
  kn('Service', 'db-svc', { serviceType: 'ClusterIP' }),
  kn('Service', 'ext-svc', { serviceType: 'ExternalName' }),
  kn('Ingress', 'web-ing', { hosts: expect.stringContaining('example.test') }),
  kn('ConfigMap', 'web-config', { dataKeys: 2 }),
  kn('ConfigMap', 'log-config', { dataKeys: 1 }),
  kn('ConfigMap', 'proj-config'),
  kn('ConfigMap', 'from-list'),
  kn('Secret', 'web-secret'),
  kn('Secret', 'db-secret'),
  kn('Secret', 'vol-secret', { dataKeys: 2 }),
  kn('Secret', 'proj-secret'),
  kn('Secret', 'tls-secret', { secretType: 'kubernetes.io/tls', dataKeys: 2 }),
  kn('PersistentVolumeClaim', 'web-pvc'),
  kn('HorizontalPodAutoscaler', 'web-hpa'),
  kn('HorizontalPodAutoscaler', 'ghost-hpa'),
  kn('Service', 'x-svc', {}, 'other'),
  u(`${UD}PersistentVolumeClaim:ghost-pvc`, 'undefined-pvc', undefined, { group: GD }),
  u(`${UD}Service:nosuch-svc`, 'undefined-service', undefined, { group: GD }),
  u(`${UD}Deployment:ghost`, 'undefined-workload', undefined, { group: GD }),
  u(`${UD}ConfigMap:no-such-config`, 'undefined-configmap', undefined, { group: GD }),
  u(`${UD}Secret:no-such-secret`, 'undefined-secret', undefined, { group: GD }),
  u(`${UD}selector:app=web,tier=back`, 'selector-matches-nothing', 'selector', {
    label: 'selector app=web,tier=back',
    group: GD,
  }),
  u('unresolved:k8s:ns:other:selector:app=web', 'selector-matches-nothing', 'selector', {
    label: 'selector app=web',
    group: GO,
  }),
];

const dflt = (kind: string, name: string) => k(kind, name);
const K8S_EDGES: E[] = [
  // web
  [dflt('Deployment', 'web'), dflt('ConfigMap', 'web-config'), 'uses-config'],
  [dflt('Deployment', 'web'), dflt('Secret', 'web-secret'), 'uses-secret'],
  [dflt('Deployment', 'web'), dflt('Secret', 'db-secret'), 'uses-secret'],
  [dflt('Deployment', 'web'), dflt('ConfigMap', 'log-config'), 'uses-config'],
  [dflt('Deployment', 'web'), dflt('Secret', 'vol-secret'), 'uses-secret'],
  [dflt('Deployment', 'web'), dflt('ConfigMap', 'proj-config'), 'uses-config'],
  [dflt('Deployment', 'web'), dflt('Secret', 'proj-secret'), 'uses-secret'],
  [dflt('Deployment', 'web'), dflt('PersistentVolumeClaim', 'web-pvc'), 'mounts'],
  [dflt('Deployment', 'web'), `${UD}PersistentVolumeClaim:ghost-pvc`, 'mounts'],
  // services
  [dflt('Service', 'web-svc'), dflt('Deployment', 'web'), 'selects'],
  [dflt('Service', 'front-svc'), dflt('Deployment', 'web'), 'selects'],
  [dflt('Service', 'orphan-svc'), `${UD}selector:app=web,tier=back`, 'selects'],
  [dflt('Service', 'db-svc'), dflt('StatefulSet', 'db'), 'selects'],
  [k('Service', 'x-svc', 'other'), 'unresolved:k8s:ns:other:selector:app=web', 'selects'],
  // ingress
  [dflt('Ingress', 'web-ing'), dflt('Service', 'web-svc'), 'routes'],
  [dflt('Ingress', 'web-ing'), `${UD}Service:nosuch-svc`, 'routes'],
  [dflt('Ingress', 'web-ing'), dflt('Secret', 'tls-secret'), 'uses-secret'],
  // hpa
  [dflt('HorizontalPodAutoscaler', 'web-hpa'), dflt('Deployment', 'web'), 'scales'],
  [dflt('HorizontalPodAutoscaler', 'ghost-hpa'), `${UD}Deployment:ghost`, 'scales'],
  // other workloads
  [dflt('StatefulSet', 'db'), dflt('Secret', 'db-secret'), 'uses-secret'],
  [dflt('Job', 'migrate'), dflt('Secret', 'db-secret'), 'uses-secret'],
  [dflt('CronJob', 'nightly'), dflt('PersistentVolumeClaim', 'web-pvc'), 'mounts'],
  [dflt('DaemonSet', 'agent'), `${UD}ConfigMap:no-such-config`, 'uses-config'],
  [dflt('DaemonSet', 'agent'), `${UD}Secret:no-such-secret`, 'uses-secret'],
  [dflt('Deployment', 'listed'), dflt('ConfigMap', 'from-list'), 'uses-config'],
];

describe('analyze_infra: Kubernetes', () => {
  let root: string;
  beforeAll(() => {
    root = tmp.put(KS, {
      'app.yaml': K8S_APP,
      'list.yaml': K8S_LIST,
      'extra.yaml': K8S_EXTRA,
      'notes.yaml': 'foo: bar\n',
    });
  });

  it('matches the hand-derived nodes, edges, namespaces, unresolved items and counts', async () => {
    const r = await analyze(root);
    const f = expectCommon(r, { analyzer: 'infra', stem: 'infra', root: KS, base: tmp.base });
    const sc = r.structuredContent;
    expectNodes(f.ir, K8S_NODES);
    expectEdges(f.ir, K8S_EDGES);
    expectNoDuplicateEdges(f.ir, ['routes']);
    // routes are deduplicated per label, not per (source, target, kind)
    const routes = f.ir.edges
      .filter((e: any) => e.kind === 'routes' && e.target === dflt('Service', 'web-svc'))
      .map((e: any) => e.label)
      .sort();
    expect(routes).toEqual(['(default)', '*/', 'example.test/api']);
    const gone = f.ir.edges.find((e: any) => e.target === `${UD}Service:nosuch-svc`);
    expect(gone.label).toBe('example.test/gone');
    expect(sc.counts).toEqual({ nodes: 32, edges: 27, groups: 2 });
    expect(
      [...f.ir.groups]
        .map((g: any) => [g.id, g.label])
        .sort((a: any, b: any) => a[0].localeCompare(b[0])),
    ).toEqual([
      [GD, 'namespace default'],
      [GO, 'namespace other'],
    ]);
    expect(nodeReasons(f.ir)).toEqual({
      'undefined-pvc': 1,
      'undefined-service': 1,
      'undefined-workload': 1,
      'undefined-configmap': 1,
      'undefined-secret': 1,
      'selector-matches-nothing': 2,
    });
    // the unresolved selector edges are unresolved too
    for (const e of f.ir.edges.filter((x: any) => String(x.target).includes(':selector:')))
      expect(e.unresolved).toBe(true);
    expect(sc.unsupported).toEqual({
      'k8s kind NetworkPolicy': 1,
      'k8s kind ServiceAccount': 2,
      'k8s ConfigMap without metadata.name': 1,
      'duplicate k8s resource': 1,
    });
    expect(sc.files.analyzed).toBe(3);
    expect(sc.files.byKind).toEqual({ kubernetes: 3 });
    expect(sc.files.skipped).toEqual({ ...ZERO_SKIPPED, unclassified: 1 });
    expect(sc.parseErrors.count).toBe(0);
    // 25 resource nodes; the spec does not say whether the duplicate ConfigMap is counted too
    expect([25, 26]).toContain(field(sc, 'k8sResources'));
  });

  it('never outputs Secret/ConfigMap contents or plain env values', async () => {
    const r = await analyze(root);
    const text = allOutputText(r);
    for (const leak of ['TOPSECRET', 'cGFzcw==', 'eA==', 'Y2VydA==', 'plainvalue-xyz', 'debug']) {
      expect(text, leak).not.toContain(leak);
    }
  });

  it('a Service whose selector pairs are all contained in the template labels selects, partial matches do not', async () => {
    const r = await analyze(root);
    const { ir } = expectCommon(r, { analyzer: 'infra', stem: 'infra', root: KS, base: tmp.base });
    const sel = ir.edges
      .filter((e: any) => e.kind === 'selects')
      .map((e: any) => `${e.source}>${e.target}`);
    expect(sel).toContain(`${dflt('Service', 'web-svc')}>${dflt('Deployment', 'web')}`);
    expect(sel).not.toContain(`${dflt('Service', 'orphan-svc')}>${dflt('Deployment', 'web')}`);
    expect(sel).not.toContain(`${k('Service', 'x-svc', 'other')}>${dflt('Deployment', 'web')}`);
  });
});

// =====================================================================================================
// Helm
// =====================================================================================================
//
// The analyzed root is the chart `demo` (dir "."), with a subchart `charts/sub` (dir "charts/sub").
// Chart node helm:. (group group:helm:.), helm:charts/sub (group group:helm:charts/sub).
// Chart.yaml dependencies:
//   sub     repository file://./charts/sub (local chart in the set)  -> edge depends-on helm:charts/sub, version 0.2.0
//   common  https://deploy:p4ssw0rd-leak@charts.example.com/stable  -> placeholder unresolved:helm:.:dep:common,
//           reason remote-dependency, attr repository without credentials
//   ghostdep (alias gd) no repository, no local chart              -> placeholder unresolved:helm:.:dep:gd,
//           reason missing-dependency
// values.yaml top-level keys: replicaCount, image, secretToken (valueKeys 3); the value s3cr3t never appears.
// Templates (root chart):
//   deployment.yaml  Deployment named {{ include "demo.fullname" . }} (token T1 in id), volume ConfigMap demo-config
//   service.yaml     Service named {{ include "demo.fullname" . }}, selector app=demo  -> selects the Deployment
//   ingress.yaml     Ingress demo-ing, backend service {{   include   "demo.fullname"   . }} (same token T1:
//                    whitespace-normalized expressions compare equal) -> routes "demo.test/"
//   configmap.yaml   ConfigMap demo-config (if/else/range directives removed, both branches kept: 4 keys)
//   extra.yaml       ConfigMap extra; the define body (should-not-appear) is dropped
//   multi.yaml       document 1 ConfigMap multi-ok parses, document 2 does not -> multi-ok emitted AND
//                    unresolved template node (template-not-parsable)
//   broken.yaml      unterminated {{ -> unresolved template node (template-not-parsable)
//   empty.yaml       only an if/end pair: actions but no resource -> template-no-resources
//   _helpers.tpl     helper: only counted
//   ci/values-test.yaml  inside the chart but not Chart/values/templates -> unclassified
// Subchart: ConfigMap sub-config.

const HELM_FILES: Record<string, string> = {
  'Chart.yaml': `apiVersion: v2
name: demo
version: 0.1.0
appVersion: "1.2.3"
type: application
dependencies:
  - name: sub
    version: 0.2.0
    repository: file://./charts/sub
  - name: common
    version: 1.0.0
    repository: https://deploy:p4ssw0rd-leak@charts.example.com/stable
  - name: ghostdep
    version: 3.0.0
    alias: gd
`,
  'values.yaml': `replicaCount: 2
image:
  repository: nginx
  tag: s3cr3t
secretToken: s3cr3t
`,
  'templates/_helpers.tpl': `{{- define "demo.name" -}}
demo
{{- end -}}
`,
  'templates/deployment.yaml': `{{- if .Values.enabled }}
apiVersion: apps/v1
kind: Deployment
metadata:
  name: {{ include "demo.fullname" . }}
  labels:
    {{- include "demo.labels" . | nindent 4 }}
spec:
  replicas: {{ .Values.replicaCount }}
  selector:
    matchLabels:
      app: demo
  template:
    metadata:
      labels:
        app: demo
    spec:
      containers:
        - name: app
          image: "{{ .Values.image.repository }}:{{ .Values.image.tag }}"
          {{- with .Values.resources }}
          resources:
            {{- toYaml . | nindent 12 }}
          {{- end }}
      volumes:
        - name: cfg
          configMap:
            name: demo-config
{{- else }}
# disabled
{{- end }}
`,
  'templates/service.yaml': `apiVersion: v1
kind: Service
metadata:
  name: {{ include "demo.fullname" . }}
spec:
  selector:
    app: demo
  ports:
    - port: 80
`,
  'templates/ingress.yaml': `apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: demo-ing
spec:
  rules:
    - host: demo.test
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: {{   include   "demo.fullname"   . }}
                port:
                  number: 80
`,
  'templates/configmap.yaml': `apiVersion: v1
kind: ConfigMap
metadata:
  name: demo-config
data:
  {{- if .Values.flag }}
  modeA: a
  {{- else }}
  modeB: b
  {{- end }}
  {{- range .Values.items }}
  item: x
  {{- end }}
  fixed: "1"
`,
  'templates/extra.yaml': `{{- define "extra.lib" }}
apiVersion: v1
kind: ConfigMap
metadata:
  name: should-not-appear
{{- end }}
apiVersion: v1
kind: ConfigMap
metadata:
  name: extra
`,
  'templates/multi.yaml': `apiVersion: v1
kind: ConfigMap
metadata:
  name: multi-ok
---
apiVersion: v1
kind: ConfigMap
metadata:
  name: multi-bad
data:
  k: [unclosed
`,
  'templates/broken.yaml': `apiVersion: v1
kind: ConfigMap
metadata:
  name: {{ unterminated
`,
  'templates/empty.yaml': `{{- if .Values.never }}
{{- end }}
`,
  'ci/values-test.yaml': 'a: b\n',
  'charts/sub/Chart.yaml': 'apiVersion: v2\nname: sub\nversion: 0.2.0\n',
  'charts/sub/values.yaml': 'enabled: true\n',
  'charts/sub/templates/cm.yaml': `apiVersion: v1
kind: ConfigMap
metadata:
  name: sub-config
`,
};

describe('analyze_infra: Helm', () => {
  let root: string;
  beforeAll(() => {
    root = tmp.put('helm', HELM_FILES);
  });

  it('matches the hand-derived chart, resources, templates and unresolved items', async () => {
    const r = await analyze(root);
    const f = expectCommon(r, { analyzer: 'infra', stem: 'infra', root: 'helm', base: tmp.base });
    const sc = r.structuredContent;
    const dep = f.ir.nodes.find((x: any) =>
      /^k8s:chart:\.:Deployment:__TPL_[0-9a-f]{8}__$/.test(x.id),
    );
    expect(dep, 'Deployment with a templated name').toBeDefined();
    const tok = /__TPL_[0-9a-f]{8}__/.exec(dep.id)?.[0] as string;
    const GH = 'group:helm:.';
    const GS = 'group:helm:charts/sub';
    const RS = (kind: string, name: string) => `k8s:chart:.:${kind}:${name}`;
    const ELLIPSIS = `{{${String.fromCodePoint(0x2026)}}}`;
    expectNodes(f.ir, [
      n('helm:.', 'chart', 'demo', GH, {
        attrs: {
          version: '0.1.0',
          appVersion: '1.2.3',
          chartType: 'application',
          valueKeys: 3,
          values: expect.stringContaining('replicaCount'),
          file: 'Chart.yaml',
        },
      }),
      n('helm:charts/sub', 'chart', 'sub', GS, {
        attrs: { version: '0.2.0', valueKeys: 1, values: expect.stringContaining('enabled') },
      }),
      u('unresolved:helm:.:dep:common', 'remote-dependency', 'chart', {
        attrs: { version: '1.0.0', repository: 'https://charts.example.com/stable' },
      }),
      u('unresolved:helm:.:dep:gd', 'missing-dependency', 'chart'),
      // a templated name cannot be known without rendering the chart: unresolved, never silently resolved
      u(RS('Deployment', tok), 'templated-name', 'deployment', {
        label: ELLIPSIS,
        group: GH,
        attrs: { templated: true },
      }),
      u(RS('Service', tok), 'templated-name', 'service', {
        label: ELLIPSIS,
        group: GH,
        attrs: { templated: true },
      }),
      n(RS('Ingress', 'demo-ing'), 'ingress', 'demo-ing', GH),
      n(RS('ConfigMap', 'demo-config'), 'configmap', 'demo-config', GH, { attrs: { dataKeys: 4 } }),
      n(RS('ConfigMap', 'extra'), 'configmap', 'extra', GH),
      n(RS('ConfigMap', 'multi-ok'), 'configmap', 'multi-ok', GH),
      n('k8s:chart:charts/sub:ConfigMap:sub-config', 'configmap', 'sub-config', GS),
      u('helm:.:template:templates/broken.yaml', 'template-not-parsable', 'template', {
        label: 'broken.yaml',
        group: GH,
      }),
      u('helm:.:template:templates/multi.yaml', 'template-not-parsable', 'template', {
        label: 'multi.yaml',
        group: GH,
      }),
      u('helm:.:template:templates/empty.yaml', 'template-no-resources', 'template', {
        label: 'empty.yaml',
        group: GH,
      }),
    ]);
    expectEdges(f.ir, [
      ['helm:.', 'helm:charts/sub', 'depends-on'],
      ['helm:.', 'unresolved:helm:.:dep:common', 'depends-on'],
      ['helm:.', 'unresolved:helm:.:dep:gd', 'depends-on'],
      [RS('Service', tok), RS('Deployment', tok), 'selects'],
      [RS('Ingress', 'demo-ing'), RS('Service', tok), 'routes'],
      [RS('Deployment', tok), RS('ConfigMap', 'demo-config'), 'uses-config'],
    ]);
    const subEdge = f.ir.edges.find((e: any) => e.target === 'helm:charts/sub');
    expect(subEdge.attrs?.version).toBe('0.2.0');
    const routes = f.ir.edges.find((e: any) => e.kind === 'routes');
    expect(routes.label).toBe('demo.test/');
    expect(sc.counts).toEqual({ nodes: 14, edges: 6, groups: 2 });
    expect(nodeReasons(f.ir)).toEqual({
      'remote-dependency': 1,
      'missing-dependency': 1,
      'template-not-parsable': 2,
      'template-no-resources': 1,
      'templated-name': 2,
    });
    expect(sc.files.analyzed).toBe(14);
    expect(sc.files.byKind).toEqual({ helm: 14 });
    expect(sc.files.skipped).toEqual({ ...ZERO_SKIPPED, unclassified: 1 });
    const helm = field(sc, 'helm');
    expect(helm.templates.helpers).toBe(1);
    expect(helm.templates.unresolved).toBe(3);
    expect(helm.droppedFragments).toBeGreaterThanOrEqual(2); // two standalone toYaml/include lines
  });

  it('never outputs values.yaml values or credentials from the repository URL', async () => {
    const r = await analyze(root);
    const text = allOutputText(r);
    for (const leak of ['s3cr3t', 'p4ssw0rd-leak', 'deploy:', 'should-not-appear', 'nginx']) {
      expect(text, leak).not.toContain(leak);
    }
    expect(text).toContain('secretToken'); // key names are allowed
  });

  it('a chart with only standalone template fragments counts each dropped line exactly', async () => {
    const solo = tmp.put('helm-solo', {
      'Chart.yaml': 'apiVersion: v2\nname: solo\nversion: 1.0.0\n',
      'values.yaml': 'r: 1\n',
      'templates/one.yaml': `apiVersion: v1
kind: ConfigMap
metadata:
  name: solo
  labels:
    {{- include "x.labels" . | nindent 4 }}
data:
  {{ toYaml .Values.r }}
  key: v
`,
    });
    const r = await analyze(solo);
    const f = expectCommon(r, {
      analyzer: 'infra',
      stem: 'infra',
      root: 'helm-solo',
      base: tmp.base,
    });
    expectNodes(f.ir, [
      n('helm:.', 'chart', 'solo', 'group:helm:.'),
      n('k8s:chart:.:ConfigMap:solo', 'configmap', 'solo', 'group:helm:.'),
    ]);
    expectEdges(f.ir, []);
    expect(field(r.structuredContent, 'helm').droppedFragments).toBe(2);
    expect(r.structuredContent.unresolved.nodes).toBe(0);
  });
});
