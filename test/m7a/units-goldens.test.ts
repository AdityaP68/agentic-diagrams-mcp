// Unit tests for the M7a building blocks plus golden IRs (prefix m7a.). Analyzers are called directly; the
// stdio behavior is covered by the e2e and ground-truth suites in this directory.
import { describe, expect, it } from 'vitest';
import { analyzeBpmn } from '../../src/bpmn/index.ts';
import { decodeXml, scanXml } from '../../src/bpmn/scan.ts';
import { lexHcl, parseHcl, referenceChains, HclError } from '../../src/infra/hcl.ts';
import { neutralize } from '../../src/infra/helm.ts';
import { analyzeInfra } from '../../src/infra/index.ts';
import { GraphSchema } from '../../src/ir/schema.ts';
import { IrBuilder } from '../../src/m7a/ir.ts';
import { parseYaml } from '../../src/m7a/safe-yaml.ts';
import { clean, esc, mkId, redactUrl } from '../../src/m7a/text.ts';
import { analyzeOpenapi } from '../../src/openapi/index.ts';
import { analyzeSchema } from '../../src/schema/index.ts';
import { lex } from '../../src/schema/lex.ts';
import { expectGolden } from '../helpers/golden.ts';

const ctx = () => ({ limits: { maxNodes: 2000, maxEdges: 20000 }, endMs: Date.now() + 30_000 });
const cp = (...c: number[]) => String.fromCodePoint(...c);

describe('text sanitizers', () => {
  it('escapes hidden characters injectively and never emits them raw', () => {
    const s = `a${cp(10)}b${cp(0x202e)}c${cp(0x200b)}d${cp(0xd800)}`;
    expect(esc(s)).toBe('a\\u{a}b\\u{202e}c\\u{200b}d\\u{d800}');
    expect(clean(s, 5)).toHaveLength(5);
    expect(mkId('x', `a${cp(0)}b`)).toBe('x:a\\u{0}b');
  });
  it('shortens long ids with a hash and keeps them unique', () => {
    const a = mkId('x', 'a'.repeat(400));
    const b = mkId('x', `${'a'.repeat(399)}b`);
    expect(a.length).toBeLessThanOrEqual(200);
    expect(a).not.toBe(b);
  });
  it('removes credentials from URLs', () => {
    expect(redactUrl('git::https://user:tok@github.com/x/y')).toBe('git::https://github.com/x/y');
    expect(redactUrl('https://example.com/a@b')).toBe('https://example.com/a@b');
  });
});

describe('IrBuilder caps', () => {
  it('reports node, edge and group-depth truncation and keeps a valid graph', () => {
    const b = new IrBuilder({ maxNodes: 3, maxEdges: 1 }, 't');
    let parent: string | undefined;
    for (let i = 0; i < 40; i++) {
      b.group(`g${i}`, { parent });
      parent = `g${i}`;
    }
    for (let i = 0; i < 5; i++) b.node(`n${i}`, { group: i === 4 ? 'missing' : 'g39' });
    b.edge('n0', 'n1');
    b.edge('n1', 'n2');
    b.edge('n2', 'n9');
    const g = b.finish();
    expect(GraphSchema.safeParse(g).success).toBe(true);
    expect([...b.truncated].sort()).toEqual(['maxEdges', 'maxGroupDepth', 'maxNodes']);
  });
});

describe('SQL lexer', () => {
  it('splits statements and ignores comments, strings, dollar quotes, DELIMITER and GO', () => {
    const sql = [
      "SELECT 'a;b'; -- c; d",
      '/* x; /* nested; */ y; */ CREATE TABLE t (a int);',
      'CREATE FUNCTION f() AS $$ x; y; $$ LANGUAGE sql;',
      'DELIMITER //',
      'CREATE PROCEDURE p() BEGIN SELECT 1; SELECT 2; END//',
      'DELIMITER ;',
      'CREATE TABLE u (b int)',
      'GO',
      'CREATE TABLE v (c int)',
    ].join('\n');
    const kinds = lex(sql).statements.map((s) =>
      s
        .slice(0, 2)
        .map((t) => t.v)
        .join(' '),
    );
    expect(kinds).toEqual([
      'SELECT a;b',
      'CREATE TABLE',
      'CREATE FUNCTION',
      'CREATE PROCEDURE',
      'CREATE TABLE',
      'CREATE TABLE',
    ]);
  });
});

describe('HCL', () => {
  it('lexes heredocs and interpolations and extracts references', () => {
    const blocks = parseHcl(
      [
        'resource "aws_x" "y" {',
        '  a = aws_vpc.main.id',
        '  b = "pre-${var.p}-${aws_q.r[0].id}-$${not_a_ref}"',
        '  c = <<-EOT',
        '    ${local.l} $${nor_this}',
        '  EOT',
        '  d = [for s in aws_list.all : s.id if s.ok]',
        '}',
      ].join('\n'),
    );
    const chains = blocks[0]!.attrs
      .flatMap((a) => referenceChains(a.tokens))
      .map((c) => c.join('.'));
    expect(chains.sort()).toEqual(
      ['aws_list.all', 'aws_q.r', 'aws_vpc.main.id', 'local.l', 'var.p'].sort(),
    );
  });
  it('fails safe on malformed input with codes', () => {
    for (const [text, code] of [
      ['a = "x', 'HCL_UNTERMINATED_STRING'],
      ['a = <<EOT\nx', 'HCL_UNTERMINATED_HEREDOC'],
      ['r "a" "b" {', 'HCL_UNBALANCED_BRACES'],
      ['/* x', 'HCL_UNTERMINATED_COMMENT'],
      ['a = "${x', 'HCL_UNTERMINATED_INTERPOLATION'],
    ] as const) {
      expect(() => parseHcl(text), text).toThrow(HclError);
      try {
        parseHcl(text);
      } catch (e) {
        expect((e as HclError).code).toBe(code);
      }
    }
    expect(() => lexHcl('"${"${"${"${"${' + '"${'.repeat(40))).toThrow(HclError);
  });
});

describe('XML pre-scan', () => {
  it('refuses DTDs and caps depth and malformed markup', () => {
    expect(scanXml('<!DOCTYPE a [<!ENTITY x "y">]><a/>')).toBe('DTD_NOT_ALLOWED');
    expect(scanXml('<a>'.repeat(65))).toBe('XML_TOO_DEEP');
    expect(scanXml('<a><b></a>')).toBeUndefined(); // balance is the validator's job
    expect(scanXml('<a>')).toBeUndefined();
    expect(scanXml('<a b="x>y"/><!-- <!DOCTYPE --><![CDATA[ <!ENTITY ]]>')).toBeUndefined();
    expect(scanXml('<a')).toBe('XML_MALFORMED');
  });
  it('decodes predefined and numeric entities in a single pass', () => {
    expect(decodeXml('a&amp;lt;&#x41;&#66;&bogus;')).toBe('a&lt;AB&bogus;');
  });
});

describe('YAML safety', () => {
  it('rejects alias bombs and deep nesting by code, without quoting the source', () => {
    let bomb = 'a: &a [x,x,x,x,x,x,x,x,x]\n';
    let prev = 'a';
    for (let i = 0; i < 9; i++) {
      bomb += `b${i}: &b${i} [${Array(9).fill(`*${prev}`).join(',')}]\n`;
      prev = `b${i}`;
    }
    const r = parseYaml(bomb);
    expect(r.errors.map((e) => e.code)).toEqual(['ALIAS_LIMIT']);
    const deep = parseYaml('['.repeat(100_000) + ']'.repeat(100_000));
    expect(deep.errors[0]?.code).toBe('TOO_DEEP');
    const secret = parseYaml('key: [unterminated SECRETWORD\n');
    expect(JSON.stringify(secret.errors)).not.toContain('SECRETWORD');
  });
});

describe('Helm neutralization', () => {
  it('drops directives and fragments, tokenizes inline expressions, keeps both branches', () => {
    const n = neutralize(
      [
        '{{- /* c */ -}}',
        '{{- if .Values.a }}',
        'name: {{ include "x" . }}',
        '{{- toYaml .Values.r | nindent 2 }}',
        '{{- else }}',
        'name: other',
        '{{- end }}',
        '{{- define "h" }}',
        'junk: [',
        '{{- end }}',
        'img: "{{ .Values.i }}:{{ .Values.i }}"',
      ].join('\n'),
    );
    expect(n.broken).toBe(false);
    expect(n.droppedFragments).toBe(1);
    const lines = n.text.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^name: __TPL_[0-9a-f]{8}__$/);
    expect(lines[1]).toBe('name: other');
    const m = /__TPL_([0-9a-f]{8})__:__TPL_([0-9a-f]{8})__/.exec(lines[2]!);
    expect(m?.[1]).toBe(m?.[2]);
    expect(neutralize('a: {{ unterminated').broken).toBe(true);
  });
});

const SQL = `
CREATE TABLE app.users (id bigserial PRIMARY KEY, email varchar(255) NOT NULL UNIQUE, note text DEFAULT 'x; --y');
CREATE TABLE app.orders (id serial, user_id bigint REFERENCES app.users (id) ON DELETE CASCADE, parent_id int,
  CONSTRAINT orders_pkey PRIMARY KEY (id), FOREIGN KEY (parent_id) REFERENCES app.orders (id));
CREATE INDEX idx_o ON app.orders (user_id);
ALTER TABLE app.orders ADD CONSTRAINT fk_x FOREIGN KEY (id) REFERENCES app.missing (id);
CREATE VIEW v AS SELECT 1;
`;
const OAS = `
openapi: 3.0.3
paths:
  /pets:
    get:
      tags: [pets]
      responses:
        '200': {description: ok, content: {a/b: {schema: {$ref: '#/components/schemas/Pet'}}}}
        '404': {description: no, content: {a/b: {schema: {$ref: 'https://x.example/e.yaml#/E'}}}}
components:
  schemas:
    Pet: {type: object, properties: {friend: {$ref: '#/components/schemas/Pet'}}}
`;
const BPMN = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"><collaboration id="C"><participant id="P1" name="Shop" processRef="PR"/><participant id="P2" name="Bank"/><messageFlow id="M" sourceRef="T" targetRef="P2"/></collaboration><process id="PR"><laneSet id="LS"><lane id="L1" name="Sales"><flowNodeRef>S</flowNodeRef><flowNodeRef>T</flowNodeRef></lane></laneSet><startEvent id="S"/><task id="T" name="Pay"/><endEvent id="E"/><sequenceFlow id="F1" sourceRef="S" targetRef="T"/><sequenceFlow id="F2" sourceRef="T" targetRef="E"/><sequenceFlow id="F3" sourceRef="T" targetRef="Ghost"/></process></definitions>`;

describe('golden IRs (m7a.)', () => {
  const pretty = (g: unknown) => `${JSON.stringify(g, null, 1)}\n`;
  it('schema', () => {
    const r = analyzeSchema([{ path: 'db.sql', text: SQL }], {}, ctx());
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
    expectGolden(
      'm7a.schema.er.txt',
      pretty({ graph: r.graph, extra: r.extra, unsupported: r.unsupported }),
    );
    const d = analyzeSchema([{ path: 'db.sql', text: SQL }], { view: 'dependency' }, ctx());
    expectGolden('m7a.schema.dependency.txt', pretty(d.graph));
  });
  it('openapi', () => {
    const r = analyzeOpenapi([{ path: 'api.yaml', text: OAS }], {}, ctx());
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
    expectGolden('m7a.openapi.txt', pretty({ graph: r.graph, extra: r.extra }));
  });
  it('bpmn', () => {
    const r = analyzeBpmn([{ path: 'p.bpmn', text: BPMN }], {}, ctx());
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
    expectGolden('m7a.bpmn.txt', pretty({ graph: r.graph, extra: r.extra }));
  });
  it('infra', () => {
    const files = [
      {
        path: 'docker-compose.yml',
        text: 'services:\n  web:\n    image: x\n    depends_on: [db, cache]\n  db:\n    image: y\n',
      },
      {
        path: 'k8s/app.yaml',
        text: 'apiVersion: v1\nkind: Service\nmetadata: {name: s}\nspec: {selector: {app: a}}\n---\napiVersion: apps/v1\nkind: Deployment\nmetadata: {name: d}\nspec: {template: {metadata: {labels: {app: a}}}}\n',
      },
      {
        path: 'main.tf',
        text: 'variable "v" {}\nresource "aws_a" "b" { x = var.v\n y = aws_c.d.id }\n',
      },
      {
        path: '.github/workflows/ci.yml',
        text: 'on: push\njobs:\n  a: {steps: []}\n  b: {needs: a}\n',
      },
    ];
    const r = analyzeInfra(files, {}, ctx());
    expect(GraphSchema.safeParse(r.graph).success).toBe(true);
    expectGolden('m7a.infra.txt', pretty({ graph: r.graph, files: r.files, extra: r.extra }));
  });
});

describe('determinism of the analyzers', () => {
  it('gives identical graphs for identical input', () => {
    const run = () =>
      JSON.stringify(analyzeSchema([{ path: 'db.sql', text: SQL }], {}, ctx()).graph);
    expect(run()).toBe(run());
  });
});
