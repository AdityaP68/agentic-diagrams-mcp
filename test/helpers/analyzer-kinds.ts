// The node kinds each analyzer emits, as an explicit list, and the fixtures that make every analyzer emit all of them.
// `collectKinds(tool)` runs the analyzer over stdio on its fixture and returns the node kinds actually produced, so a kind
// that is not in the list (a new kind, or one set through a variable) fails the test that compares the two.
/* eslint-disable @typescript-eslint/no-explicit-any */
// `unresolved` is left out of the lists: unresolved nodes are drawn with the unresolved fill, not a kind fill.
import { readFileSync } from 'node:fs';
import { call, buildGitFixture, closeAll, connect } from './m7a-gt-b.ts';
import { makeRepo } from './m4-fixtures.ts';

export interface KindCase {
  tool: string;
  /** Files of the fixture repo (not used for analyze_git, which builds its own repo). */
  files?: Record<string, string>;
  args?: Record<string, unknown>;
  /** The kinds the analyzer emits (sorted, without `unresolved`). */
  kinds: string[];
}

const TS = `export abstract class Base { abstract run(): void; }
export class Svc extends Base { constructor() { super(); } run() { helper(); this.other(); } other() { new Svc(); } }
export interface Port { go(): void }
export enum Mode { A, B }
export type Alias = Port | Mode;
export function helper() { return external.call(); }
import { external } from 'lodash';
`;

const PY = `from typing import Protocol
import os
class P(Protocol):
    def f(self): ...
class Q(P):
    def __init__(self): self.g()
    def g(self): pass
def h(): pass
`;

const JAVA = `package a;
import java.util.List;
public class J extends Missing implements I { public J() {} void f() { g(); } void g() {} }
interface I {}
enum E { X }
record R(int a) {}
`;

const K8S = (kind: string, name: string, extra = '') =>
  `apiVersion: v1\nkind: ${kind}\nmetadata:\n  name: ${name}\n${extra}`;

export const KIND_CASES: KindCase[] = [
  {
    tool: 'analyze_imports',
    files: {
      'a.ts': `import { x } from './b'; import l from 'lodash'; import './s.css'; import m from './nope';\nexport const v = x;\n`,
      'b.ts': `export const x = 1;\n`,
      's.css': `a { color: red }\n`,
      'p.py': `import os\nimport sibling\n`,
      'sibling.py': `x = 1\n`,
      'J.java': `import java.util.List;\nclass J {}\n`,
    },
    kinds: ['asset', 'file', 'package'],
  },
  {
    tool: 'analyze_calls',
    files: { 'a.ts': TS, 'p.py': PY, 'J.java': JAVA },
    kinds: ['class', 'constructor', 'external', 'function', 'method'],
  },
  {
    tool: 'analyze_types',
    files: { 'a.ts': TS, 'p.py': PY, 'J.java': JAVA },
    kinds: ['abstract', 'class', 'enum', 'external', 'interface'],
  },
  {
    tool: 'analyze_schema',
    files: {
      'schema.sql': `CREATE TABLE users (id INT PRIMARY KEY);\nCREATE TABLE posts (id INT, user_id INT REFERENCES users(id));\nCREATE TABLE docs (id INT, 123 456);\n`,
    },
    kinds: ['table', 'unparsed'],
  },
  {
    tool: 'analyze_infra',
    files: {
      'docker-compose.yml': `services:\n  web:\n    image: nginx\n    depends_on: [db]\n    networks: [front]\n    volumes: [data:/d]\n    secrets: [tok]\n    configs: [cfg]\n  db:\n    image: postgres\nnetworks:\n  front: {}\nvolumes:\n  data: {}\nsecrets:\n  tok:\n    file: ./tok\nconfigs:\n  cfg:\n    file: ./cfg\n`,
      'k8s/all.yaml': [
        K8S('Deployment', 'web', 'spec:\n  selector:\n    matchLabels: { app: web }\n'),
        K8S('Service', 'web', 'spec:\n  selector: { app: web }\n'),
        K8S('Ingress', 'web'),
        K8S('ConfigMap', 'cfg', 'data: { a: b }\n'),
        K8S('Secret', 'sec'),
        K8S('CronJob', 'cj'),
        K8S('Job', 'jb'),
        K8S('StatefulSet', 'ss'),
        K8S('DaemonSet', 'ds'),
        K8S('ServiceAccount', 'sa'),
        K8S('Namespace', 'ns'),
        K8S('PersistentVolumeClaim', 'pvc'),
      ].join('---\n'),
      'chart/Chart.yaml': `apiVersion: v2\nname: chart\nversion: 0.1.0\ndependencies:\n  - name: sub\n    version: 1.0.0\n`,
      'chart/templates/dep.yaml': K8S('Deployment', 'chartdep'),
      'main.tf': `provider "aws" {}\nvariable "v" {}\nlocals { l = var.v }\ndata "aws_ami" "d" {}\nresource "aws_instance" "r" { ami = data.aws_ami.d.id }\nmodule "m" { source = "./mod" }\noutput "o" { value = aws_instance.r.id }\n`,
      '.github/workflows/ci.yml': `on: push\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps: [{ run: echo }]\n  test:\n    needs: build\n    runs-on: ubuntu-latest\n    steps: [{ run: echo }]\n  call:\n    uses: ./.github/workflows/other.yml\n`,
      '.github/workflows/other.yml': `on: workflow_call\njobs:\n  j:\n    runs-on: ubuntu-latest\n    steps: [{ run: echo }]\n`,
      '.gitlab-ci.yml': `stages: [build, test]\n.hidden:\n  script: [echo]\nbuild1:\n  stage: build\n  extends: .hidden\n  script: [echo]\ntest1:\n  stage: test\n  needs: [build1]\n  script: [echo]\n`,
    },
    kinds: [
      'chart',
      'config',
      'configmap',
      'cronjob',
      'daemonset',
      'data',
      'deployment',
      'ingress',
      'job',
      'local',
      'module',
      'network',
      'output',
      'persistentvolumeclaim',
      'pipeline',
      'provider',
      'resource',
      'secret',
      'selector',
      'service',
      'statefulset',
      'template',
      'variable',
      'volume',
      'workflow',
    ],
  },
  {
    tool: 'analyze_openapi',
    files: {
      'openapi.yaml': `openapi: 3.0.0\ninfo: { title: T, version: '1' }\npaths:\n  /users:\n    get:\n      responses:\n        '200':\n          description: ok\n          content:\n            application/json:\n              schema: { $ref: '#/components/schemas/User' }\ncomponents:\n  schemas:\n    User:\n      type: object\n      properties:\n        pet: { $ref: '#/components/schemas/Pet' }\n    Pet: { type: object }\n`,
    },
    kinds: ['operation', 'schema'],
  },
  {
    tool: 'analyze_bpmn',
    files: {
      'p.bpmn': `<?xml version="1.0"?><definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><collaboration id="c"><participant id="pa" name="A" processRef="P1"/><participant id="pb" name="B" processRef="P2"/><participant id="bb" name="Black box"/><messageFlow id="m1" sourceRef="t" targetRef="r"/></collaboration><process id="P1"><laneSet id="ls"><lane id="l1" name="L"><flowNodeRef>s</flowNodeRef></lane></laneSet><startEvent id="s"/><userTask id="u" name="U"/><serviceTask id="sv"/><scriptTask id="t" name="Run"/><exclusiveGateway id="g"/><parallelGateway id="pg"/><subProcess id="sp"><task id="in"/></subProcess><boundaryEvent id="be" attachedToRef="t"/><intermediateCatchEvent id="ic"/><endEvent id="e"/><sequenceFlow id="f1" sourceRef="s" targetRef="t"/><sequenceFlow id="f2" sourceRef="t" targetRef="e"/></process><process id="P2"><startEvent id="r"/><callActivity id="ca"/><task id="tk"/><sequenceFlow id="f3" sourceRef="r" targetRef="tk"/></process></definitions>`,
    },
    kinds: [
      'boundaryEvent',
      'callActivity',
      'endEvent',
      'exclusiveGateway',
      'intermediateCatchEvent',
      'parallelGateway',
      'participant',
      'scriptTask',
      'serviceTask',
      'startEvent',
      'subProcess',
      'task',
      'userTask',
    ],
  },
  { tool: 'analyze_git', kinds: ['branch', 'commit', 'head', 'remote-branch', 'tag'] },
];

/** The IR file of a tool result: `graphFile` for the code analyzers, `ir` for the others. */
function irOf(r: any): { nodes: { kind?: unknown }[] } {
  const sc = r.structuredContent;
  const p = sc?.graphFile?.path ?? sc?.ir?.path;
  if (typeof p !== 'string') throw new Error(`no IR file in ${JSON.stringify(sc).slice(0, 200)}`);
  return JSON.parse(readFileSync(p, 'utf8'));
}

/** The node kinds `tool` produced on its fixture (sorted, `unresolved` removed). */
export async function collectKinds(c: KindCase): Promise<string[]> {
  const kinds = new Set<string>();
  if (c.tool === 'analyze_git') {
    const fx = buildGitFixture();
    try {
      fx.git(['update-ref', 'refs/remotes/origin/main', fx.h.c5!]);
      const client = await connect({ outDir: fx.newOut(), roots: fx.base });
      const r = await call(client, c.tool, { path: fx.root, ...c.args });
      for (const n of irOf(r).nodes) if (typeof n.kind === 'string') kinds.add(n.kind);
    } finally {
      await closeAll();
      fx.cleanup();
    }
  } else {
    const fx = makeRepo(c.files ?? {}, 'kinds-');
    try {
      const client = await connect({ outDir: fx.outDir, roots: fx.base });
      const r = await call(client, c.tool, { path: fx.root, ...c.args });
      if (r.isError) throw new Error(`${c.tool}: ${JSON.stringify(r.structuredContent)}`);
      for (const n of irOf(r).nodes) if (typeof n.kind === 'string') kinds.add(n.kind);
    } finally {
      await closeAll();
      fx.cleanup();
    }
  }
  kinds.delete('unresolved');
  return [...kinds].sort();
}
