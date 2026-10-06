/* eslint-disable @typescript-eslint/no-explicit-any */
// analyze_infra ground truth, part B: Terraform, GitHub Actions, GitLab CI, mixed kinds, hostile
// inputs, sandbox, determinism and render.
// Written black-box from docs/knowledge/spec/analyze_infra.md + analyze_common.md: every expected
// node, edge and unresolved item below was derived BY HAND from the fixture text next to it.
import { existsSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  allOutputText,
  call,
  closeAll,
  connect,
  errorOf,
  expectCommon,
  expectNameHashIsSha256,
  expectEdges,
  expectNodes,
  expectNoDuplicateEdges,
  field,
  hasHostileChar,
  hasSandboxExec,
  lineOf,
  makeTmp,
  n,
  nodeReasons,
  normEsc,
  readIr,
  snapshotTree,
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
const common = (r: any, root: string) =>
  expectCommon(r, { analyzer: 'infra', stem: 'infra', root, base: tmp.base });

beforeAll(async () => {
  tmp = makeTmp('gti-b');
  client = await connect({ outDir: tmp.newOut(), roots: tmp.inDir });
}, 60_000);
afterAll(async () => {
  await closeAll();
  tmp?.cleanup();
});

// =====================================================================================================
// Terraform
// =====================================================================================================
//
// Files: main.tf, variables.tf, outputs.tf, modules/net/main.tf (a local module), prod.tfvars and .env
// (secret policy: skipped and counted, never read). Module dir of the root is "." (ids tf:.:<address>),
// group group:tf:. (label "."); the local module is directory modules/net (group:tf:modules/net).
//
// Declared nodes in ".":
//   provider.aws, provider.aws.west | local.prefix, local.tags | data.aws_ami.base
//   aws_vpc.main, aws_security_group.sg, aws_subnet.a (count), aws_instance.web (for_each)
//   module.net (local), module.remote (git source with credentials), module.registry, module.missingdir
//   var.region var.cidr var.env var.names var.extra var.disks var.items
//   output.vpc_id output.web_arn output.bad output.mod_out
// Declared nodes in modules/net: var.cidr, aws_subnet.inner, output.subnet_id and the module-root node
//   tf:modules/net:(module) (kind module-root, label modules/net).
// Placeholders: aws_s3_bucket.logs (resource) and var.missing_var (variable): undefined-reference;
//   module.remote -> remote-module (id is the source with credentials removed), module.registry ->
//   remote-module, module.missingdir -> unanalyzed-module.
//
// Edges (see the fixture for the text that produces each):
//   provider.aws -> var.region; local.prefix -> var.env ("${var.env}-app"); local.tags -> local.prefix
//   aws_vpc.main -> var.cidr  (NOT: "mentions aws_ghost.thing" plain string, other.value, comment)
//   aws_security_group.sg -> aws_vpc.main (the self reference aws_security_group.sg.id is dropped)
//   aws_subnet.a -> aws_vpc.main, local.tags (count.index is not a reference)
//   aws_instance.web: provider -> provider.aws.west; reference -> var.names, data.aws_ami.base,
//     aws_subnet.a, aws_vpc.main (heredoc interpolation), aws_s3_bucket.logs (unresolved, heredoc),
//     local.tags, var.extra (for expression: the iterators k, v are not references), var.items
//     (for iterator my_item.id is not a reference), var.disks (dynamic block: ebs_block_device.value.*
//     is not a reference); depends_on -> aws_security_group.sg, module.net.
//     NOT references: each.key, $${literal}, %%{ also_literal }, terraform.workspace, path.module.
//   module.net -> var.cidr (reference), tf:modules/net:(module) (module-source)
//   module.remote / module.registry / module.missingdir -> their placeholder (kind not specified)
//   output.vpc_id -> aws_vpc.main; output.web_arn -> aws_instance.web; output.bad -> var.missing_var
//     (unresolved); output.mod_out -> module.net
//   modules/net: aws_subnet.inner -> var.cidr; output.subnet_id -> aws_subnet.inner
//   The duplicate `output "vpc_id"` (body would reference var.names) and the `moved` block are not nodes
//   and contribute no edges.
// 30 edges, 33 nodes, 2 groups. Defaults/values (us-east-1, state-bucket, tfvars-leak) never appear.

const TF_MAIN = `# aws_ghost.thing is only a comment
terraform {
  backend "s3" {
    bucket = "state-bucket"
  }
  required_providers {
    aws = {
      source = "hashicorp/aws"
    }
  }
}

provider "aws" {
  region = var.region
}

provider "aws" {
  alias  = "west"
  region = "us-west-2"
}

locals {
  prefix = "\${var.env}-app"
  tags   = { Name = local.prefix }
}

data "aws_ami" "base" {
  most_recent = true
}

resource "aws_vpc" "main" {
  cidr_block  = var.cidr
  description = "mentions aws_ghost.thing in plain text"
  netmask     = other.value
}

resource "aws_security_group" "sg" {
  vpc_id      = aws_vpc.main.id
  name_prefix = aws_security_group.sg.id
}

resource "aws_subnet" "a" {
  count      = 2
  vpc_id     = aws_vpc.main.id
  cidr_block = "10.0.\${count.index}.0/24"
  tags       = local.tags
}

resource "aws_instance" "web" {
  provider   = aws.west
  for_each   = toset(var.names)
  ami        = data.aws_ami.base.id
  subnet_id  = aws_subnet.a[0].id
  depends_on = [aws_security_group.sg, module.net]
  tags       = merge(local.tags, { for k, v in var.extra : k => v })
  extra      = [for my_item in var.items : my_item.id]
  workspace  = terraform.workspace
  module_dir = path.module
  user_data  = <<-EOT
    #!/bin/bash
    echo "\${aws_vpc.main.id}" \${each.key}
    echo "$\${literal} %%{ also_literal }"
    echo "\${aws_s3_bucket.logs.arn}"
  EOT

  dynamic "ebs_block_device" {
    for_each = var.disks
    content {
      device_name = ebs_block_device.value.name
      volume_size = ebs_block_device.value.size
    }
  }
}

module "net" {
  source = "./modules/net"
  cidr   = var.cidr
}

module "remote" {
  source = "git::https://user:tok3n-leak@example.com/org/repo.git//sub?ref=v1"
}

module "registry" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "5.0.0"
}

module "missingdir" {
  source = "./modules/nowhere"
}
`;

const TF_VARIABLES = `variable "region" {
  type    = string
  default = "us-east-1"
}

variable "cidr" {
  type = string
}

variable "env" {
  type      = string
  default   = "prod"
  sensitive = true
}

variable "names" {
  type = list(string)
}

variable "extra" {
  type = map(string)
}

variable "disks" {
  type = list(object({ name = string, size = number }))
}

variable "items" {
  type = list(any)
}
`;

const TF_OUTPUTS = `output "vpc_id" {
  value = aws_vpc.main.id
}

output "web_arn" {
  value     = aws_instance.web["x"].arn
  sensitive = true
}

output "bad" {
  value = var.missing_var
}

output "mod_out" {
  value = module.net.subnet_id
}

output "vpc_id" {
  value = var.names
}

moved {
  from = aws_vpc.old
  to   = aws_vpc.main
}
`;

const TF_NET = `variable "cidr" {
  type = string
}

resource "aws_subnet" "inner" {
  cidr_block = var.cidr
}

output "subnet_id" {
  value = aws_subnet.inner.id
}
`;

const TF_FILES = {
  'main.tf': TF_MAIN,
  'variables.tf': TF_VARIABLES,
  'outputs.tf': TF_OUTPUTS,
  'modules/net/main.tf': TF_NET,
  'prod.tfvars': 'db_password = "tfvars-leak"\n',
  '.env': 'ENVLEAK=1\n',
};

const T = (a: string) => `tf:.:${a}`;
const UT = (a: string) => `unresolved:tf:.:${a}`;
const TM = (a: string) => `tf:modules/net:${a}`;
const GT = 'group:tf:.';
const GM = 'group:tf:modules/net';
const REMOTE_ID = 'unresolved:tf:.:git::https://example.com/org/repo.git//sub?ref=v1';
const REGISTRY_ID = 'unresolved:tf:.:terraform-aws-modules/vpc/aws';

const tfn = (
  kind: string,
  address: string,
  attrs: Record<string, unknown> = {},
  dir = '.',
  file = 'main.tf',
): NodeSpec =>
  n(`tf:${dir}:${address}`, kind, address, dir === '.' ? GT : GM, {
    attrs: { address, file, ...attrs },
  });

const TF_STATIC_NODES: NodeSpec[] = [
  tfn('provider', 'provider.aws', { line: lineOf(TF_MAIN, 'provider "aws" {') }),
  tfn('provider', 'provider.aws.west', { alias: 'west' }),
  tfn('local', 'local.prefix'),
  tfn('local', 'local.tags'),
  tfn('data', 'data.aws_ami.base', { type: 'aws_ami' }),
  tfn('resource', 'aws_vpc.main', {
    type: 'aws_vpc',
    line: lineOf(TF_MAIN, 'resource "aws_vpc" "main"'),
  }),
  tfn('resource', 'aws_security_group.sg', { type: 'aws_security_group' }),
  tfn('resource', 'aws_subnet.a', { type: 'aws_subnet', count: true }),
  tfn('resource', 'aws_instance.web', { type: 'aws_instance', forEach: true }),
  tfn('module', 'module.net', { source: './modules/net' }),
  tfn('module', 'module.remote', { source: 'git::https://example.com/org/repo.git//sub?ref=v1' }),
  tfn('module', 'module.registry', { source: 'terraform-aws-modules/vpc/aws' }),
  tfn('module', 'module.missingdir', { source: './modules/nowhere' }),
  tfn('variable', 'var.region', { hasDefault: true, valueType: 'string' }, '.', 'variables.tf'),
  tfn('variable', 'var.cidr', { hasDefault: false }, '.', 'variables.tf'),
  tfn('variable', 'var.env', { hasDefault: true, sensitive: true }, '.', 'variables.tf'),
  tfn('variable', 'var.names', { valueType: 'list(string)' }, '.', 'variables.tf'),
  tfn('variable', 'var.extra', {}, '.', 'variables.tf'),
  tfn(
    'variable',
    'var.disks',
    { valueType: expect.stringContaining('list(object(') },
    '.',
    'variables.tf',
  ),
  tfn('variable', 'var.items', {}, '.', 'variables.tf'),
  tfn('output', 'output.vpc_id', {}, '.', 'outputs.tf'),
  tfn('output', 'output.web_arn', { sensitive: true }, '.', 'outputs.tf'),
  tfn('output', 'output.bad', {}, '.', 'outputs.tf'),
  tfn('output', 'output.mod_out', {}, '.', 'outputs.tf'),
  tfn('variable', 'var.cidr', { hasDefault: false }, 'modules/net', 'modules/net/main.tf'),
  tfn('resource', 'aws_subnet.inner', {}, 'modules/net', 'modules/net/main.tf'),
  tfn('output', 'output.subnet_id', {}, 'modules/net', 'modules/net/main.tf'),
  n(TM('(module)'), 'module-root', 'modules/net', GM),
  u(UT('aws_s3_bucket.logs'), 'undefined-reference', 'resource', { group: GT }),
  u(UT('var.missing_var'), 'undefined-reference', 'variable', { group: GT }),
  u(REMOTE_ID, 'remote-module', 'module', { group: GT }),
  u(REGISTRY_ID, 'remote-module', 'module', { group: GT }),
];

const TF_EDGES: E[] = [
  [T('provider.aws'), T('var.region'), 'reference'],
  [T('local.prefix'), T('var.env'), 'reference'],
  [T('local.tags'), T('local.prefix'), 'reference'],
  [T('aws_vpc.main'), T('var.cidr'), 'reference'],
  [T('aws_security_group.sg'), T('aws_vpc.main'), 'reference'],
  [T('aws_subnet.a'), T('aws_vpc.main'), 'reference'],
  [T('aws_subnet.a'), T('local.tags'), 'reference'],
  [T('aws_instance.web'), T('provider.aws.west'), 'provider'],
  [T('aws_instance.web'), T('var.names'), 'reference'],
  [T('aws_instance.web'), T('data.aws_ami.base'), 'reference'],
  [T('aws_instance.web'), T('aws_subnet.a'), 'reference'],
  [T('aws_instance.web'), T('aws_vpc.main'), 'reference'],
  [T('aws_instance.web'), UT('aws_s3_bucket.logs'), 'reference'],
  [T('aws_instance.web'), T('local.tags'), 'reference'],
  [T('aws_instance.web'), T('var.extra'), 'reference'],
  [T('aws_instance.web'), T('var.items'), 'reference'],
  [T('aws_instance.web'), T('var.disks'), 'reference'],
  [T('aws_instance.web'), T('aws_security_group.sg'), 'depends_on'],
  [T('aws_instance.web'), T('module.net'), 'depends_on'],
  [T('module.net'), T('var.cidr'), 'reference'],
  [T('module.net'), TM('(module)'), 'module-source'],
  [T('module.remote'), REMOTE_ID, '*'],
  [T('module.registry'), REGISTRY_ID, '*'],
  [T('output.vpc_id'), T('aws_vpc.main'), 'reference'],
  [T('output.web_arn'), T('aws_instance.web'), 'reference'],
  [T('output.bad'), UT('var.missing_var'), 'reference'],
  [T('output.mod_out'), T('module.net'), 'reference'],
  [TM('aws_subnet.inner'), TM('var.cidr'), 'reference'],
  [TM('output.subnet_id'), TM('aws_subnet.inner'), 'reference'],
];

describe('analyze_infra: Terraform', () => {
  let root: string;
  beforeAll(() => {
    root = tmp.put('tf', TF_FILES);
  });

  it('matches the hand-derived nodes, edges, unresolved items and terraform summary', async () => {
    const r = await analyze(root);
    const f = common(r, 'tf');
    const sc = r.structuredContent;
    // module.missingdir's placeholder id is not specified: find it by its reason
    const missing = f.ir.nodes.filter((x: any) => x.reason === 'unanalyzed-module');
    expect(missing).toHaveLength(1);
    expect(missing[0].id.startsWith('unresolved:tf:.:')).toBe(true);
    expect(missing[0].kind).toBe('module');
    expectNodes(f.ir, [...TF_STATIC_NODES, u(missing[0].id, 'unanalyzed-module', 'module')]);
    expectEdges(f.ir, [...TF_EDGES, [T('module.missingdir'), missing[0].id, '*']]);
    expectNoDuplicateEdges(f.ir);
    expect(sc.counts).toEqual({ nodes: 33, edges: 30, groups: 2 });
    expect(
      [...f.ir.groups]
        .map((g: any) => [g.id, g.label])
        .sort((a: any, b: any) => a[0].localeCompare(b[0])),
    ).toEqual([
      [GT, '.'],
      [GM, 'modules/net'],
    ]);
    expect(nodeReasons(f.ir)).toEqual({
      'undefined-reference': 2,
      'remote-module': 2,
      'unanalyzed-module': 1,
    });
    expect(sc.unsupported).toEqual({
      'terraform block moved': 1,
      'duplicate terraform block': 1,
    });
    expect(sc.files.analyzed).toBe(4);
    expect(sc.files.byKind).toEqual({ terraform: 4 });
    expect(sc.files.skipped).toEqual({ ...ZERO_SKIPPED, secret: 2 }); // prod.tfvars and .env
    expect(sc.parseErrors.count).toBe(0);
    expect(field(sc, 'terraform')).toEqual({
      modules: 2,
      resources: 5,
      dataSources: 1,
      variables: 8,
      outputs: 5,
      locals: 2,
      providers: 2,
      moduleCalls: 4,
      backends: ['s3'],
    });
  });

  it('removes credentials from module sources and never reads defaults, values or tfvars', async () => {
    const r = await analyze(root);
    const text = allOutputText(r);
    for (const leak of [
      'tok3n-leak',
      'user:',
      'us-east-1',
      'us-west-2',
      'state-bucket',
      'tfvars-leak',
      'ENVLEAK',
      'aws_ghost',
      'bin/bash',
      'hashicorp/aws',
    ]) {
      expect(text, leak).not.toContain(leak);
    }
  });

  it('a heredoc interpolation is a reference but $${...} and %%{...} escapes are not', async () => {
    const r = await analyze(root);
    const { ir } = common(r, 'tf');
    const web = ir.edges.filter((e: any) => e.source === T('aws_instance.web'));
    const targets = web.map((e: any) => e.target);
    expect(targets).toContain(T('aws_vpc.main'));
    expect(targets).toContain(UT('aws_s3_bucket.logs'));
    expect(targets.some((t: string) => /literal|also_literal|each|count/.test(t))).toBe(false);
  });
});

// ---- Terraform: single file, module outside the analyzed set -----------------------------------------

describe('analyze_infra: Terraform single file', () => {
  it('a local module whose directory was not analyzed is unanalyzed-module, not module-source', async () => {
    const root = tmp.put('tf-single', {
      'main.tf': 'module "m" {\n  source = "./sub"\n}\n',
      'sub/main.tf': 'variable "x" {\n  type = string\n}\n',
    });
    const r = await analyze(`${root}/main.tf`);
    const { ir } = common(r, 'main.tf');
    expect(ir.nodes.filter((x: any) => x.reason === 'unanalyzed-module')).toHaveLength(1);
    expect(ir.edges.some((e: any) => e.kind === 'module-source' && !e.unresolved)).toBe(false);
    expect(r.structuredContent.files.byKind).toEqual({ terraform: 1 });
  });
});

// =====================================================================================================
// GitHub Actions
// =====================================================================================================
//
// .github/workflows/ci.yml  (workflow "CI"):
//   jobs lint (4 steps, 2 distinct non-local actions), build ("Build it", needs: lint (string), matrix),
//   test (needs [build, lint, ghost]; if; environment staging), call-local (needs test; uses the local
//   reusable workflow), call-missing (local workflow that is not in the set), call-remote (remote workflow).
// reusable.yml: workflow "Reusable", job inner.  deploy.yaml: events as a list, job ship.
// Edges: build->lint, test->build, test->lint, test->ghost(unresolved undefined-job) [needs];
//   call-local->test [needs]; call-local->workflow node reusable.yml [calls];
//   call-missing -> unanalyzed-workflow placeholder, call-remote -> remote-workflow placeholder (kinds
//   not specified). 14 nodes (3 workflows, 8 jobs, 3 placeholders), 3 groups, 8 edges.

const CI = '.github/workflows/ci.yml';
const RU = '.github/workflows/reusable.yml';
const DP = '.github/workflows/deploy.yaml';
const GHA_FILES = {
  [CI]: `name: CI
on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:
jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
      - run: echo "TOKEN is \${{ secrets.MY_SECRET_TOKEN }}"
      - uses: ./local-action
  build:
    name: Build it
    needs: lint
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node: [18, 20]
    steps:
      - uses: actions/checkout@v4
      - run: make
  test:
    needs: [build, lint, ghost]
    if: github.event_name == 'push'
    runs-on: ubuntu-latest
    environment: staging
    steps:
      - run: echo hello-secret-script
  call-local:
    needs: test
    uses: ./.github/workflows/reusable.yml
  call-missing:
    uses: ./.github/workflows/not-there.yml
  call-remote:
    uses: octo-org/example-repo/.github/workflows/rw.yml@v2
`,
  [RU]: `name: Reusable
on:
  workflow_call:
jobs:
  inner:
    runs-on: ubuntu-latest
    steps:
      - run: echo inner
`,
  [DP]: `on: [push, release]
jobs:
  ship:
    runs-on: [self-hosted, linux]
    steps:
      - run: echo ship
`,
};

describe('analyze_infra: GitHub Actions', () => {
  it('matches the hand-derived workflows, jobs, needs/calls edges and unresolved items', async () => {
    const root = tmp.put('gha', GHA_FILES);
    const r = await analyze(root);
    const f = common(r, 'gha');
    const sc = r.structuredContent;
    const WF = (file: string) => `ci:${file}`;
    const J = (file: string, key: string) => `ci:${file}:job:${key}`;
    const G = (file: string) => `group:ci:${file}`;
    const unanalyzed = f.ir.nodes.filter((x: any) => x.reason === 'unanalyzed-workflow');
    expect(unanalyzed).toHaveLength(1);
    const REMOTE = `unresolved:ci:${CI}:workflow:octo-org/example-repo/.github/workflows/rw.yml@v2`;
    const job = (file: string, key: string, label: string, attrs: Record<string, unknown> = {}) =>
      n(J(file, key), 'job', label, G(file), { attrs: { jobKey: key, file, ...attrs } });
    expectNodes(f.ir, [
      n(WF(CI), 'workflow', 'CI', G(CI), {
        attrs: { system: 'github-actions', file: CI, on: expect.stringContaining('pull_request') },
      }),
      n(WF(RU), 'workflow', 'Reusable', G(RU), { attrs: { system: 'github-actions' } }),
      n(WF(DP), 'workflow', undefined, G(DP), { attrs: { system: 'github-actions' } }),
      job(CI, 'lint', 'lint', {
        steps: 4,
        actions: expect.stringContaining('actions/setup-node@v4'),
      }),
      job(CI, 'build', 'Build it', { matrix: expect.anything() }),
      job(CI, 'test', 'test', { environment: 'staging', conditional: true }),
      job(CI, 'call-local', 'call-local', { uses: './.github/workflows/reusable.yml' }),
      job(CI, 'call-missing', 'call-missing'),
      job(CI, 'call-remote', 'call-remote'),
      job(RU, 'inner', 'inner'),
      job(DP, 'ship', 'ship'),
      u(`unresolved:ci:${CI}:job:ghost`, 'undefined-job'),
      u(REMOTE, 'remote-workflow'),
      u(unanalyzed[0].id, 'unanalyzed-workflow'),
    ]);
    expectEdges(f.ir, [
      [J(CI, 'build'), J(CI, 'lint'), 'needs'],
      [J(CI, 'test'), J(CI, 'build'), 'needs'],
      [J(CI, 'test'), J(CI, 'lint'), 'needs'],
      [J(CI, 'test'), `unresolved:ci:${CI}:job:ghost`, 'needs'],
      [J(CI, 'call-local'), J(CI, 'test'), 'needs'],
      [J(CI, 'call-local'), WF(RU), 'calls'],
      [J(CI, 'call-remote'), REMOTE, '*'],
      [J(CI, 'call-missing'), unanalyzed[0].id, '*'],
    ]);
    expect(sc.counts).toEqual({ nodes: 14, edges: 8, groups: 3 });
    expect(nodeReasons(f.ir)).toEqual({
      'undefined-job': 1,
      'remote-workflow': 1,
      'unanalyzed-workflow': 1,
    });
    expect(sc.files.analyzed).toBe(3);
    expect(sc.files.byKind).toEqual({ 'github-actions': 3 });
    expect(sc.files.skipped).toEqual(ZERO_SKIPPED);
    expect(field(sc, 'ciJobs')).toBe(8);
    const text = allOutputText(r);
    for (const leak of ['MY_SECRET_TOKEN', 'hello-secret-script', 'TOKEN is']) {
      expect(text, leak).not.toContain(leak);
    }
  });
});

// =====================================================================================================
// GitLab CI
// =====================================================================================================
//
// A: stages [build, test, deploy], jobs: hidden .base (template), compile (extends .base: stage inherited
// "build"), unit (test, needs [compile]), lint (test), integration (test, needs: []), package (deploy,
// needs unit + ghost + a project need, dependencies [compile]), extra-job (from ci/extra.yml, test),
// glob-job (from ci/glob/a.yml via a wildcard include, deploy).
// Edges: compile -extends-> .base; needs: unit->compile, package->unit, package->ghost(undefined-job),
//   package->remote:build-it (remote-pipeline); dependencies: package->compile;
//   stage-order (job without `needs` in stage index > 0 -> every job of the nearest earlier stage that
//   has jobs): lint->compile, extra-job->compile, glob-job->{unit, lint, integration, extra-job}
//   (integration has needs: [] so it gets none; package has needs so it gets none);
//   include: pipeline -> 4 placeholders (remote URL with credentials removed, project, template: all
//   remote-include; ci/not-there.yml: undefined-include). 15 nodes, 4 groups (file + 3 stages), 16 edges.

const GL = '.gitlab-ci.yml';
const GL_FILES = {
  [GL]: `stages:
  - build
  - test
  - deploy

include:
  - local: ci/extra.yml
  - local: /ci/glob/*.yml
  - remote: https://ci-user:ci-pw-leak@example.com/ci.yml
  - project: group/other
    file: /tpl.yml
  - template: Auto-DevOps.gitlab-ci.yml
  - local: ci/not-there.yml

default:
  image: alpine

variables:
  SECRET_VAR: gl-var-leak

.base:
  image: node:20
  stage: build

compile:
  extends: .base
  script:
    - echo compile-script-leak

unit:
  stage: test
  needs: [compile]
  script:
    - make test

lint:
  stage: test
  script:
    - make lint

integration:
  stage: test
  needs: []
  script:
    - make it

package:
  stage: deploy
  needs:
    - job: unit
    - job: ghost
    - project: group/other
      job: build-it
      ref: main
  dependencies: [compile]
  parallel:
    matrix:
      - A: [1, 2]
  environment: production
  script:
    - make package
`,
  'ci/extra.yml': `extra-job:
  stage: test
  script:
    - echo extra
`,
  'ci/glob/a.yml': `glob-job:
  stage: deploy
  script:
    - echo glob
`,
};

describe('analyze_infra: GitLab CI', () => {
  it('matches the hand-derived pipeline, stages, jobs, edges and unresolved items (declared stages)', async () => {
    const root = tmp.put('gl-a', GL_FILES);
    const r = await analyze(root);
    const f = common(r, 'gl-a');
    const sc = r.structuredContent;
    const P = `ci:${GL}`;
    const J = (name: string) => `ci:${GL}:job:${name}`;
    const GF = `group:ci:${GL}`;
    const GS = (s: string) => `group:ci:${GL}:stage:${s}`;
    // `<text>` of an include placeholder id is not specified (the implementation prefixes the include
    // type): locate each placeholder by the include's own text, and require credentials to be gone.
    const incl = (needle: string) => {
      const hit = f.ir.nodes.filter(
        (x: any) => x.id.startsWith(`unresolved:ci:${GL}:include:`) && x.id.includes(needle),
      );
      expect(hit, `include placeholder for ${needle}`).toHaveLength(1);
      return hit[0].id as string;
    };
    const iRemote = incl('example.com/ci.yml');
    const iProject = incl('group/other');
    const iTemplate = incl('Auto-DevOps.gitlab-ci.yml');
    const iMissing = incl('ci/not-there.yml');
    const job = (name: string, stage: string, file = GL, attrs: Record<string, unknown> = {}) =>
      n(J(name), 'job', name, GS(stage), { attrs: { stage, file, ...attrs } });
    expectNodes(f.ir, [
      n(P, 'pipeline', undefined, GF),
      n(J('.base'), 'template', '.base', GF),
      job('compile', 'build'),
      job('unit', 'test'),
      job('lint', 'test'),
      job('integration', 'test'),
      job('extra-job', 'test', 'ci/extra.yml'),
      job('package', 'deploy', GL, { environment: 'production', matrix: expect.anything() }),
      job('glob-job', 'deploy', 'ci/glob/a.yml'),
      u(`unresolved:ci:${GL}:job:ghost`, 'undefined-job'),
      u(`unresolved:ci:${GL}:remote:build-it`, 'remote-pipeline'),
      u(iRemote, 'remote-include', 'include'),
      u(iProject, 'remote-include', 'include'),
      u(iTemplate, 'remote-include', 'include'),
      u(iMissing, 'undefined-include', 'include'),
    ]);
    expectEdges(f.ir, [
      [J('compile'), J('.base'), 'extends'],
      [J('unit'), J('compile'), 'needs'],
      [J('package'), J('unit'), 'needs'],
      [J('package'), `unresolved:ci:${GL}:job:ghost`, 'needs'],
      [J('package'), `unresolved:ci:${GL}:remote:build-it`, 'needs'],
      [J('package'), J('compile'), 'dependencies'],
      [J('lint'), J('compile'), 'stage-order'],
      [J('extra-job'), J('compile'), 'stage-order'],
      [J('glob-job'), J('unit'), 'stage-order'],
      [J('glob-job'), J('lint'), 'stage-order'],
      [J('glob-job'), J('integration'), 'stage-order'],
      [J('glob-job'), J('extra-job'), 'stage-order'],
      [P, iRemote, 'include'],
      [P, iProject, 'include'],
      [P, iTemplate, 'include'],
      [P, iMissing, 'include'],
    ]);
    expectNoDuplicateEdges(f.ir);
    expect(sc.counts).toEqual({ nodes: 15, edges: 16, groups: 4 });
    const groups = new Map<string, any>(f.ir.groups.map((g: any) => [g.id, g]));
    expect([...groups.keys()].sort()).toEqual([GF, GS('build'), GS('deploy'), GS('test')].sort());
    for (const s of ['build', 'test', 'deploy']) {
      expect(groups.get(GS(s)).label).toBe(s);
      expect(groups.get(GS(s)).parent).toBe(GF);
      expect(groups.get(GS(s)).attrs).toMatchObject({ declared: true });
    }
    const order = (s: string) => groups.get(GS(s)).attrs.order;
    expect(order('build')).toBeLessThan(order('test'));
    expect(order('test')).toBeLessThan(order('deploy'));
    expect(nodeReasons(f.ir)).toEqual({
      'undefined-job': 1,
      'remote-pipeline': 1,
      'remote-include': 3,
      'undefined-include': 1,
    });
    // locally included files are analyzed as part of the pipeline and counted as gitlab-ci
    expect(sc.files.analyzed).toBe(3);
    expect(sc.files.byKind).toEqual({ 'gitlab-ci': 3 });
    expect(field(sc, 'ciJobs')).toBe(8);
    const text = allOutputText(r);
    for (const leak of [
      'ci-pw-leak',
      'ci-user',
      'gl-var-leak',
      'compile-script-leak',
      'SECRET_VAR',
    ]) {
      expect(text, leak).not.toContain(leak);
    }
  });

  it('uses the default stage list and orders jobs by it (stage-order edges)', async () => {
    const root = tmp.put('gl-b', {
      [GL]: `a:
  stage: .pre
  script: [x]
b:
  script: [x]
c:
  stage: deploy
  script: [x]
d:
  stage: .post
  script: [x]
`,
    });
    const r = await analyze(root);
    const f = common(r, 'gl-b');
    const J = (name: string) => `ci:${GL}:job:${name}`;
    expectNodes(f.ir, [
      n(`ci:${GL}`, 'pipeline', undefined, `group:ci:${GL}`),
      ...['a', 'b', 'c', 'd'].map((x) => n(J(x), 'job', x)),
    ]);
    expectEdges(f.ir, [
      [J('b'), J('a'), 'stage-order'],
      [J('c'), J('b'), 'stage-order'],
      [J('d'), J('c'), 'stage-order'],
    ]);
    const stage = (s: string) =>
      f.ir.groups.find((g: any) => g.id === `group:ci:${GL}:stage:${s}`)?.attrs.order;
    const orders = ['.pre', 'test', 'deploy', '.post'].map(stage);
    expect(orders.every((x: unknown) => typeof x === 'number')).toBe(true);
    expect([...orders].sort((x, y) => x - y)).toEqual(orders);
    // job b has no stage key: the default stage is "test"
    expect(f.ir.nodes.find((x: any) => x.id === J('b')).group).toBe(`group:ci:${GL}:stage:test`);
  });
});

// =====================================================================================================
// Mixed directory: classification and the `kinds` filter
// =====================================================================================================
//
// docker-compose.yml (compose), k8s.yaml (kubernetes), main.tf (terraform), .github/workflows/w.yml,
// .gitlab-ci.yml, chart/Chart.yaml + chart/templates/cm.yaml (helm, rule 2 beats the Kubernetes rule 5).
// byKind: compose 1, kubernetes 1, terraform 1, github-actions 1, gitlab-ci 1, helm 2 -> analyzed 7.

const MIXED_FILES = {
  'docker-compose.yml': 'services:\n  a:\n    image: x\n',
  'k8s.yaml': 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: cm\n',
  'main.tf': 'variable "v" {\n  type = string\n}\n',
  '.github/workflows/w.yml': 'on: push\njobs:\n  j1:\n    runs-on: x\n    steps:\n      - run: a\n',
  '.gitlab-ci.yml': 'j2:\n  script: [x]\n',
  'chart/Chart.yaml': 'apiVersion: v2\nname: hc\nversion: 1.0.0\n',
  'chart/templates/cm.yaml': 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: hc\n',
};

describe('analyze_infra: classification and kinds', () => {
  let root: string;
  beforeAll(() => {
    root = tmp.put('mixed', MIXED_FILES);
  });

  it('classifies every file by the first matching rule and builds one graph', async () => {
    const r = await analyze(root);
    const f = common(r, 'mixed');
    const sc = r.structuredContent;
    expect(sc.files.analyzed).toBe(7);
    expect(sc.files.byKind).toEqual({
      compose: 1,
      kubernetes: 1,
      terraform: 1,
      'github-actions': 1,
      'gitlab-ci': 1,
      helm: 2,
    });
    const ids = f.ir.nodes.map((x: any) => x.id);
    for (const id of [
      'compose:docker-compose.yml:service:a',
      'k8s:ns:default:ConfigMap:cm',
      'tf:.:var.v',
      'ci:.github/workflows/w.yml:job:j1',
      'ci:.gitlab-ci.yml:job:j2',
      'helm:chart',
      'k8s:chart:chart:ConfigMap:hc',
    ])
      expect(ids, id).toContain(id);
  });

  it.each([
    [['compose', 'terraform'], { compose: 1, terraform: 1 }, /^(compose|tf):|^group:(compose|tf):/],
    [['ci'], { 'github-actions': 1, 'gitlab-ci': 1 }, /^ci:|^group:ci:/],
    [['helm'], { helm: 2 }, /^helm:|^k8s:chart:|^group:helm:/],
    [['k8s'], { kubernetes: 1 }, /^k8s:ns:|^group:k8s:ns:/],
  ] as [string[], Record<string, number>, RegExp][])(
    'kinds %j analyzes only those kinds',
    async (kinds, byKind, idRe) => {
      const r = await analyze(root, { kinds });
      const f = common(r, 'mixed');
      expect(r.structuredContent.files.byKind).toEqual(byKind);
      expect(f.ir.nodes.length).toBeGreaterThan(0);
      for (const x of f.ir.nodes) expect(x.id, x.id).toMatch(idRe);
    },
  );
});

// =====================================================================================================
// Hostile inputs
// =====================================================================================================
//
// None of these may crash the server, hang, leak file contents, or stop the other files of the same
// directory from being analyzed. Parse errors carry only a code (never source text).

const OK_COMPOSE = 'services:\n  ok:\n    image: x\n';
const OK_COMPOSE_NODE = 'compose:docker-compose.yml:service:ok';

function itemsOf(sc: any): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const it of sc.parseErrors.items) m.set(it.file, [...(m.get(it.file) ?? []), it.code]);
  return m;
}

describe('analyze_infra: hostile YAML', () => {
  it('malformed YAML is counted with a code, valid documents and other files are still analyzed', async () => {
    const root = tmp.put('h-yaml', {
      'docker-compose.yml': OK_COMPOSE,
      'broken.yaml':
        'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: x\ndata:\n  key: [unclosed LEAKMARKERONE\n',
      'indent.yml': 'a:\n  b: 1\n c: LEAKMARKERTWO\n',
      'multi.yaml':
        'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: partial-ok\n---\na: [LEAKMARKERTHREE\n',
    });
    const r = await analyze(root);
    const f = common(r, 'h-yaml');
    const sc = r.structuredContent;
    expect(sc.parseErrors.count).toBe(3);
    expect([...itemsOf(sc).keys()].sort()).toEqual(['broken.yaml', 'indent.yml', 'multi.yaml']);
    const ids = f.ir.nodes.map((x: any) => x.id);
    expect(ids).toContain(OK_COMPOSE_NODE);
    expect(ids).toContain('k8s:ns:default:ConfigMap:partial-ok'); // document 1 of multi.yaml
    expect(ids).not.toContain('k8s:ns:default:ConfigMap:x');
    const text = allOutputText(r);
    for (const marker of ['LEAKMARKERONE', 'LEAKMARKERTWO', 'LEAKMARKERTHREE', 'unclosed'])
      expect(text, marker).not.toContain(marker);
  });

  it('alias bombs are rejected with ALIAS_LIMIT quickly (many aliases, and nested billion-laughs)', async () => {
    const many = Array.from({ length: 150 }, (_x, i) => `  k${i}: *b`).join('\n');
    const levels = 'abcdefghi';
    const laughs = [...levels]
      .map((c, i) =>
        i === 0
          ? `${c}: &${c} [${Array(9).fill('"lol"').join(',')}]`
          : `${c}: &${c} [${Array(9)
              .fill(`*${levels[i - 1]}`)
              .join(',')}]`,
      )
      .join('\n');
    const root = tmp.put('h-alias', {
      'docker-compose.yml': OK_COMPOSE,
      'bomb.yaml': `apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: bomb\ndata:\n  base: &b {k: v}\n${many}\n`,
      'laughs.yaml': `apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: laughs\n${laughs}\n`,
    });
    const t0 = Date.now();
    const r = await analyze(root);
    expect(Date.now() - t0).toBeLessThan(25_000);
    const f = common(r, 'h-alias');
    const items = itemsOf(r.structuredContent);
    expect(items.get('bomb.yaml')).toContain('ALIAS_LIMIT');
    expect(items.get('laughs.yaml')).toContain('ALIAS_LIMIT');
    expect(f.ir.nodes.map((x: any) => x.id)).toContain(OK_COMPOSE_NODE);
    expect(r.structuredContent.truncated).not.toContain('timeout');
  });

  it('100000 nested "[" and 1000 balanced levels are parse errors (TOO_DEEP), not crashes', async () => {
    const root = tmp.put('h-deep', {
      'docker-compose.yml': OK_COMPOSE,
      'deep1.yaml': '['.repeat(100_000),
      'deep2.yaml': `${'['.repeat(1000)}${']'.repeat(1000)}\n`,
      'deep3.yaml': `${'{a: '.repeat(1000)}1${'}'.repeat(1000)}\n`,
    });
    const r = await analyze(root);
    const f = common(r, 'h-deep');
    const items = itemsOf(r.structuredContent);
    // 100000 unclosed "[": some parse-error code (the depth limit is 64, but a resource-limit code is fine)
    expect(items.get('deep1.yaml')?.[0], 'deep1.yaml').toMatch(/^[A-Z][A-Z_]+$/);
    for (const file of ['deep2.yaml', 'deep3.yaml'])
      expect(items.get(file), file).toContain('TOO_DEEP');
    expect(f.ir.nodes.map((x: any) => x.id)).toContain(OK_COMPOSE_NODE);
  }, 60_000);

  it('binary data in a .yaml and a .tf is skipped as binary; a UTF-16 (BOM) compose file is decoded', async () => {
    const bin = Buffer.concat([
      Buffer.from('abc'),
      Buffer.from([0, 1, 2, 3, 0xff, 0]),
      Buffer.from('def'),
    ]);
    const utf16 = Buffer.concat([
      Buffer.from([0xff, 0xfe]),
      Buffer.from('services:\n  wide:\n    image: x\n', 'utf16le'),
    ]);
    const root = tmp.put('h-bin', {
      'docker-compose.yml': OK_COMPOSE,
      'bin.yaml': bin,
      'bin.tf': bin,
      'compose.utf16.yml': utf16,
    });
    const r = await analyze(root);
    const f = common(r, 'h-bin');
    const sc = r.structuredContent;
    expect(sc.files.skipped.binary).toBe(2);
    expect(sc.parseErrors.count).toBe(0);
    const ids = f.ir.nodes.map((x: any) => x.id);
    expect(ids).toContain(OK_COMPOSE_NODE);
    expect(ids).toContain('compose:compose.utf16.yml:service:wide');
  });

  it('a binary file given directly as path is INVALID_INPUT', async () => {
    const root = tmp.put('h-bin1', { 'x.yaml': Buffer.from([0x41, 0, 0x42, 0]) });
    const r = await analyze(join(root, 'x.yaml'));
    expect(errorOf(r).code).toBe('INVALID_INPUT');
  });
});

describe('analyze_infra: hostile HCL', () => {
  const nest = (c: number) => `locals {\n  deep = ${'['.repeat(c)}1${']'.repeat(c)}\n}\n`;
  it('malformed HCL gives HCL_* codes without quoting the file; other files are still analyzed', async () => {
    const root = tmp.put('h-hcl', {
      'ok.tf': 'resource "aws_ok" "good" {\n  name = "x"\n}\n',
      'str.tf': 'resource "aws_x" "a" {\n  name = "abc LEAKMARKERSTR\n}\n',
      'heredoc.tf': 'resource "aws_x" "b" {\n  d = <<EOT\nLEAKMARKERHD line\n',
      'braces.tf': 'resource "aws_x" "c" {\n  a = "LEAKMARKERBR"\n',
      'comment.tf': '/* LEAKMARKERCM never closed\nresource "aws_x" "d" {}\n',
      'labels.tf': 'resource "aws_x" {\n}\n',
      'body.tf': 'resource "aws_x" "e"\n',
      'deep.tf': `locals {\n  deep = ${'['.repeat(100_000)}${']'.repeat(100_000)}\n}\n`,
      'nest20.tf': nest(20),
      'nest100.tf': nest(100),
    });
    const r = await analyze(root);
    const f = common(r, 'h-hcl');
    const items = itemsOf(r.structuredContent);
    expect(items.get('str.tf')).toContain('HCL_UNTERMINATED_STRING');
    expect(items.get('heredoc.tf')).toContain('HCL_UNTERMINATED_HEREDOC');
    expect(items.get('braces.tf')).toContain('HCL_UNBALANCED_BRACES');
    expect(items.get('comment.tf')).toContain('HCL_UNTERMINATED_COMMENT');
    expect(items.get('labels.tf')).toContain('HCL_BAD_LABELS');
    expect(items.get('body.tf')).toContain('HCL_EXPECTED_BLOCK_BODY');
    // 100000 nested brackets: the spec names HCL_TOO_DEEP but gives no HCL depth limit, so either
    // outcome is fine as long as the call completes and reports no other code
    expect(items.get('deep.tf') ?? ['HCL_TOO_DEEP']).toContain('HCL_TOO_DEEP');
    expect(items.has('ok.tf')).toBe(false);
    expect(items.has('nest20.tf')).toBe(false);
    const ids = f.ir.nodes.map((x: any) => x.id);
    expect(ids).toContain('tf:.:aws_ok.good');
    expect(ids).toContain('tf:.:local.deep'); // nest20.tf or nest100.tf (same address: one is a duplicate)
    // 100 levels: either parsed or reported as too deep, never a crash
    expect(items.get('nest100.tf') ?? ['HCL_TOO_DEEP']).toContain('HCL_TOO_DEEP');
    const text = allOutputText(r);
    for (const marker of ['LEAKMARKERSTR', 'LEAKMARKERHD', 'LEAKMARKERBR', 'LEAKMARKERCM', 'abc '])
      expect(text, marker).not.toContain(marker);
  }, 60_000);
});

describe('analyze_infra: hostile names and long ids', () => {
  const cp = (x: number) => String.fromCodePoint(x);
  const cm = (name: string) => `apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: "${name}"\n`;
  it('every hostile character in a name is written as \\u{hex} in ids; no raw invisible character survives', async () => {
    const k8s = [
      cm(`bidi${cp(0x202e)}name`),
      cm(`zw${cp(0x200b)}name`),
      cm('line\\nbreak'), // YAML escape: a real newline
      cm('ls\\u2028sep'), // YAML escape: line separator
      cm('bel\\ax'), // YAML escape: BEL
    ].join('---\n');
    const root = tmp.put('h-names', {
      'k8s.yaml': k8s,
      'docker-compose.yml': `services:\n  "web${cp(0x202e)}":\n    image: x\n`,
      'main.tf': `resource "aws_t" "n${cp(0x200b)}x" {\n}\n`,
    });
    const r = await analyze(root);
    const f = common(r, 'h-names');
    const ids = f.ir.nodes.map((x: any) => normEsc(x.id));
    for (const want of [
      'k8s:ns:default:ConfigMap:bidi\\u{202e}name',
      'k8s:ns:default:ConfigMap:zw\\u{200b}name',
      'k8s:ns:default:ConfigMap:line\\u{a}break',
      'k8s:ns:default:ConfigMap:ls\\u{2028}sep',
      'k8s:ns:default:ConfigMap:bel\\u{7}x',
      'compose:docker-compose.yml:service:web\\u{202e}',
      'tf:.:aws_t.n\\u{200b}x',
    ])
      expect(ids, want).toContain(want);
    for (const x of f.ir.nodes) expect(hasHostileChar(x.id), JSON.stringify(x.id)).toBe(false);
    for (const g of f.ir.groups) expect(hasHostileChar(g.id), JSON.stringify(g.id)).toBe(false);
    for (const e of f.ir.edges)
      expect(hasHostileChar(e.source) || hasHostileChar(e.target)).toBe(false);
  });

  it('ids longer than 200 characters end in ~<8 hex> and stay distinct', async () => {
    const a = 'a'.repeat(300);
    const root = tmp.put('h-long', {
      'k8s.yaml': [cm(`${a}X`), cm(`${a}Y`)].join('---\n'),
    });
    const r = await analyze(root);
    const f = common(r, 'h-long');
    const long = f.ir.nodes.filter((x: any) => x.id.startsWith('k8s:ns:default:ConfigMap:aaaa'));
    expect(long).toHaveLength(2);
    expect(new Set(long.map((x: any) => x.id)).size).toBe(2);
    for (const x of long) {
      expect(x.id).toMatch(/~[0-9a-f]{8}$/);
      expect(x.id.length).toBeLessThanOrEqual(512);
      expect([...x.label].length).toBeLessThanOrEqual(200);
    }
  });
});

describe('analyze_infra: big and too-large files', () => {
  it('a 1.9 MB YAML file is analyzed in time', async () => {
    const lines: string[] = [];
    let size = 0;
    for (let i = 0; size < 1_900_000; i++) {
      const l = `  key${i}: value-${i}-xxxxxxxxxxxxxxxxxxxx\n`;
      lines.push(l);
      size += l.length;
    }
    const root = tmp.put('h-big', {
      'big.yaml': `apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: big\ndata:\n${lines.join('')}`,
    });
    const cfg = join(tmp.base, 'cfg-big.json');
    writeFileSync(
      cfg,
      JSON.stringify({
        readRoots: [tmp.inDir],
        outDir: tmp.newOut(),
        limits: { maxFileBytes: 4 * 1024 * 1024 },
      }),
    );
    const c = await connect({ outDir: tmp.newOut(), config: cfg });
    const t0 = Date.now();
    const r = await call(c, 'analyze_infra', { path: root });
    expect(Date.now() - t0).toBeLessThan(25_000);
    const f = common(r, 'h-big');
    expect(r.structuredContent.truncated).toEqual([]);
    expect(r.structuredContent.files.skipped.tooLarge).toBe(0);
    const cmNode = f.ir.nodes.find((x: any) => x.id === 'k8s:ns:default:ConfigMap:big');
    expect(cmNode?.attrs?.dataKeys).toBe(lines.length);
  }, 90_000);

  it('files over limits.maxFileBytes are counted as tooLarge in a directory and LIMIT_EXCEEDED as a path', async () => {
    const root = tmp.put('h-large', {
      'docker-compose.yml': OK_COMPOSE,
      'huge.yaml': `apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: huge\ndata:\n${'  k: v\n'.repeat(1000)}`,
    });
    const cfg = join(tmp.base, 'cfg-small.json');
    writeFileSync(
      cfg,
      JSON.stringify({
        readRoots: [tmp.inDir],
        outDir: tmp.newOut(),
        limits: { maxFileBytes: 2048 },
      }),
    );
    const c = await connect({ outDir: tmp.newOut(), config: cfg });
    const r = await call(c, 'analyze_infra', { path: root });
    const f = common(r, 'h-large');
    expect(r.structuredContent.files.skipped.tooLarge).toBe(1);
    expect(f.ir.nodes.map((x: any) => x.id)).toEqual([OK_COMPOSE_NODE]);
    const single = await call(c, 'analyze_infra', { path: join(root, 'huge.yaml') });
    expect(errorOf(single).code).toBe('LIMIT_EXCEEDED');
  });
});

// =====================================================================================================
// Sandbox, determinism, render
// =====================================================================================================
//
// sb/: docker-compose.yml (service app on network front), k8s.yaml (ConfigMap sb-cm), main.tf
// (resource aws_a.b), .env (secret, never read), link.yaml -> k8s.yaml (symlink, not followed),
// escape -> <outside> (symlink to a directory outside the read root that holds a ConfigMap
// OUTSIDE_MARKER_CM). Expected: byKind {compose 1, kubernetes 1, terraform 1}; skipped secret 1,
// symlink 2; nodes: service app + network front (compose), ConfigMap sb-cm (k8s), aws_a.b (tf).

describe('analyze_infra: sandbox, determinism and render', () => {
  let sb: string;
  let before: string[];
  const skipOut = (abs: string) => /\/out-\d+$/.test(abs);

  beforeAll(() => {
    sb = tmp.put('sb', {
      'docker-compose.yml':
        'services:\n  app:\n    image: x\n    networks: [front]\nnetworks:\n  front: {}\n',
      'k8s.yaml': 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: sb-cm\n',
      'main.tf': 'resource "aws_a" "b" {\n}\n',
      '.env': 'SECRET_ENV_MARKER=1\n',
    });
    writeFileSync(
      join(tmp.outside, 'outside.yaml'),
      'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: OUTSIDE_MARKER_CM\n',
    );
    symlinkSync('k8s.yaml', join(sb, 'link.yaml'));
    symlinkSync(tmp.outside, join(sb, 'escape'));
    before = snapshotTree(tmp.base, skipOut);
  });

  const expectSb = (r: any) => {
    const f = common(r, 'sb');
    const sc = r.structuredContent;
    expect(f.ir.nodes.map((x: any) => x.id).sort()).toEqual(
      [
        'compose:docker-compose.yml:service:app',
        'compose:docker-compose.yml:network:front',
        'k8s:ns:default:ConfigMap:sb-cm',
        'tf:.:aws_a.b',
      ].sort(),
    );
    expectEdges(f.ir, [
      [
        'compose:docker-compose.yml:service:app',
        'compose:docker-compose.yml:network:front',
        'network',
      ],
    ]);
    expect(sc.files.byKind).toEqual({ compose: 1, kubernetes: 1, terraform: 1 });
    expect(sc.files.skipped).toEqual({ ...ZERO_SKIPPED, secret: 1, symlink: 2 });
    const text = allOutputText(r);
    for (const leak of ['SECRET_ENV_MARKER', 'OUTSIDE_MARKER_CM', 'outside.yaml'])
      expect(text, leak).not.toContain(leak);
    return f;
  };

  it('does not follow symlinks, never reads .env, and counts what it skipped', async () => {
    expectSb(await analyze(sb));
  });

  it('refuses paths outside the roots, with .., through an escaping symlink, or to a secret file', async () => {
    const cases: [string, string][] = [
      [tmp.outside, 'PATH_DENIED'],
      [`${sb}/../../outside`, 'PATH_DENIED'],
      [join(sb, 'escape'), 'PATH_DENIED'],
      [join(sb, 'escape', 'outside.yaml'), 'PATH_DENIED'],
      [join(sb, 'escape', 'missing.yaml'), 'PATH_DENIED'],
      [join(sb, '.env'), 'PATH_DENIED'],
      [join(tmp.outside, 'missing'), 'PATH_DENIED'],
      [join(sb, 'nothing.yaml'), 'NOT_FOUND'],
    ];
    for (const [p, code] of cases) {
      const r = await analyze(p);
      const e = errorOf(r);
      expect(e.code, p).toBe(code);
      const text = JSON.stringify(r);
      expect(text).not.toContain('SECRET_ENV_MARKER');
      expect(text).not.toContain('OUTSIDE_MARKER_CM');
      // an outside path must not make the server reveal the configured root
      if (p === tmp.outside || p.startsWith(`${tmp.outside}/`))
        expect(text).not.toContain(tmp.inDir);
    }
  });

  it('is deterministic: 3 calls and a fresh server with another output dir give identical IR bytes and names', async () => {
    const runs = [] as ReturnType<typeof readIr>[];
    for (let i = 0; i < 3; i++) runs.push(readIr(await analyze(sb)));
    const out2 = tmp.newOut();
    const c2 = await connect({ outDir: out2, roots: tmp.inDir });
    const fresh = readIr(await call(c2, 'analyze_infra', { path: sb }));
    for (const x of [...runs.slice(1), fresh]) {
      expect(x.buf.equals(runs[0]!.buf)).toBe(true);
      expect(basename(x.path)).toBe(basename(runs[0]!.path));
    }
    expect(dirname(fresh.path)).toBe(out2);
    expect(readdirSync(out2)).toEqual([basename(runs[0]!.path)]);
  });

  it('the IR validates as a Graph IR (validate_diagram) and the name option prefixes the file', async () => {
    const r = await analyze(sb, { name: 'my-infra' });
    const f = expectCommon(r, {
      analyzer: 'infra',
      stem: 'infra',
      root: 'sb',
      base: tmp.base,
      name: 'my-infra',
    });
    const v = await call(client, 'validate_diagram', { kind: 'graph', source: f.ir });
    expect(v.isError).toBeFalsy();
    expect(v.structuredContent.valid).toBe(true);
    expect(v.structuredContent.nodes).toBe(4);
  });

  it('the file name carries the first 12 hex of the sha256 of the file content', async () => {
    expectNameHashIsSha256(readIr(await analyze(sb)));
  });

  it('render "svg" adds render.files; the default writes the IR only', async () => {
    const out = tmp.newOut();
    const c = await connect({ outDir: out, roots: tmp.inDir });
    const plain = await call(c, 'analyze_infra', { path: sb });
    expect(plain.structuredContent.render).toBeUndefined();
    expect(readdirSync(out)).toHaveLength(1);
    const r = await call(c, 'analyze_infra', { path: sb, render: 'svg' });
    expectCommon(r, { analyzer: 'infra', stem: 'infra', root: 'sb', base: tmp.base });
    const files = r.structuredContent.render.files as { kind: string; path: string }[];
    const svg = files.find((x) => x.kind === 'svg');
    expect(svg, JSON.stringify(r.structuredContent.render)).toBeDefined();
    expect(dirname(svg?.path ?? '')).toBe(out);
    expect(readFileSync(svg?.path ?? '', 'utf8')).toContain('<svg');
    for (const x of files) expect(existsSync(x.path)).toBe(true);
  });

  it('left the analyzed tree and everything outside the output directories untouched', () => {
    expect(snapshotTree(tmp.base, skipOut)).toEqual(before);
  });

  it.skipIf(!hasSandboxExec)(
    'works under macOS sandbox-exec with all network access denied (same bytes)',
    async () => {
      const normal = readIr(await analyze(sb));
      const c = await connect({ outDir: tmp.newOut(), roots: tmp.inDir, sandbox: true });
      const r = await call(c, 'analyze_infra', { path: sb });
      expectSb(r);
      expect(readIr(r).buf.equals(normal.buf)).toBe(true);
    },
    90_000,
  );
});
