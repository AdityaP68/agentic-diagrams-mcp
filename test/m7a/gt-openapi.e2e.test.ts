// analyze_openapi over real stdio, written black-box from docs/knowledge/spec/analyze_openapi.md and
// analyze_common.md. Every expectation is derived by hand from the fixture text.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  callTool,
  closeAll,
  closeServer,
  expectAbsent,
  expectCommonInvariants,
  expectEdgesExact,
  expectFailSafe,
  expectGroupsExact,
  expectNodesExact,
  expectOk,
  expectServerValidates,
  expectValidIr,
  haveSandboxExec,
  HOSTILE_RE,
  makeEnv,
  nodeById,
  parseErrorCodes,
  readIr,
  registerCommonTests,
  serverStderr,
  startServer,
  type EdgeTriple,
  type Env,
  type J,
} from '../helpers/m7a-gt-a.ts';

// =====================================================================================================
// Fixture 1: api.yaml (OpenAPI 3.0.3). Hand derivation.
//
// Paths (8 real ones; `x-internal` is an extension key and is skipped entirely, with its tag `hidden`):
//   /pets (GET listPets [pets,public], POST createPet [pets] deprecated)   path-level parameter Scope
//   /pets/search (GET searchPets [search])      two media types -> the same edge once
//   /pets/{id} (GET getPet [pets], DELETE deletePet; has a callback -> unsupported.callbacks 1)
//   /store/orders (GET listOrders [orders])     200 is a remote ref ./responses.yaml#/Orders
//   /store/orders/{oid}/items (GET listItems)   parameter ref to a missing component
//   /{tenant}/status (GET tenantStatus)         starts with a parameter -> spec group
//   / (GET root)                                -> spec group
//   /health (GET health [ops])
// 10 operations; methods {DELETE 1, GET 8, POST 1}; tags (operations only) ops, orders, pets, public, search.
//
// Schemas (11): Pet NewPet Owner Tag PetFilter Error Fake Wrapper Ghost Remote Other
//   Pet.properties = id, owner, tags, alt, kind = 5; Owner 2; Tag 1; PetFilter 2; Error 2; Wrapper 1;
//   Ghost 1; Remote 1; Other 1; NewPet and Fake have no `properties` map at the top.
//   Never searched: Pet.example, Pet.x-note, Pet.properties.kind.{enum,default,const}, a media type `example`
//   and `examples` (some point at schemas that exist, some at missing ones: either would show up as edges
//   or as missing-ref placeholders).
//
// Edges (22, deduplicated per source,target,kind,label):
//   parameters: GET /pets -> PetFilter (Filter -> FilterReal chain), GET /pets -> Tag, POST /pets -> Tag
//               (path-level Scope), items -> unresolved NoSuchParam (missing-ref)
//   request:    POST /pets -> NewPet (requestBodies/NewPet)
//   response:   GET /pets -> Pet 200 (responses/PetList: array items), GET /pets -> Error default,
//               POST /pets -> Pet 201, search -> Pet 200 (once), getPet -> Pet 200, getPet -> Error 404
//               (NotFoundAlias -> NotFound chain), listOrders -> unresolved ./responses.yaml#/Orders
//               (remote-ref), tenantStatus -> Owner 200
//   ref:        Pet->Owner, Pet->Tag (twice written: once), NewPet->Pet (allOf), Owner->Pet (cycle),
//               Tag->Tag (self), Wrapper->Pet (via #/components/schemas/Pet/properties/id),
//               Ghost -> unresolved Nope (missing-ref), Remote -> unresolved https://example.com/owner.yaml#/Owner
//               (remote-ref, credentials removed), Other -> unresolved ./owner.yaml#/X (remote-ref)
// Placeholders (5): remoteRefs 3, missingRefs 2.
// Unresolved: nodes 5, edges 5; byReason remote-ref 3, missing-ref 2 (each placeholder counts once, not node plus edge).
// callbacks/webhooks are not followed: unsupported {callbacks: 1, webhooks: 1}.
// =====================================================================================================
const API = `openapi: 3.0.3
info:
  title: Pets
  version: "1"
tags:
  - name: pets
paths:
  /pets:
    parameters:
      - $ref: '#/components/parameters/Scope'
    get:
      operationId: listPets
      tags: [pets, public]
      parameters:
        - $ref: '#/components/parameters/Filter'
      responses:
        '200':
          $ref: '#/components/responses/PetList'
        default:
          description: unexpected
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Error'
    post:
      operationId: createPet
      tags: [pets]
      deprecated: true
      requestBody:
        $ref: '#/components/requestBodies/NewPet'
      responses:
        '201':
          description: created
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pet'
              example:
                $ref: '#/components/schemas/Fake'
              examples:
                one:
                  value:
                    $ref: '#/nope/Examples'
  /pets/search:
    get:
      operationId: searchPets
      tags: [search]
      parameters:
        - name: q
          in: query
          schema:
            type: string
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/Pet'
            application/xml:
              schema:
                $ref: '#/components/schemas/Pet'
  /pets/{id}:
    get:
      operationId: getPet
      tags: [pets]
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Pet'
        '404':
          $ref: '#/components/responses/NotFoundAlias'
    delete:
      operationId: deletePet
      responses:
        '204':
          description: gone
      callbacks:
        onDelete:
          '{$request.body#/url}':
            post:
              responses:
                '200':
                  description: ok
                  content:
                    application/json:
                      schema:
                        $ref: '#/components/schemas/Fake'
  /store/orders:
    get:
      operationId: listOrders
      tags: [orders]
      responses:
        '200':
          $ref: './responses.yaml#/Orders'
  /store/orders/{oid}/items:
    get:
      operationId: listItems
      parameters:
        - $ref: '#/components/parameters/NoSuchParam'
      responses:
        '200':
          description: ok
  /{tenant}/status:
    get:
      operationId: tenantStatus
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Owner'
  '/':
    get:
      operationId: root
      responses:
        '200':
          description: ok
  /health:
    get:
      operationId: health
      tags: [ops]
      responses:
        '200':
          description: ok
  x-internal:
    get:
      tags: [hidden]
      responses:
        '200':
          description: hidden
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Fake'
webhooks:
  newPet:
    post:
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Fake'
components:
  parameters:
    Scope:
      name: scope
      in: query
      schema:
        $ref: '#/components/schemas/Tag'
    Filter:
      $ref: '#/components/parameters/FilterReal'
    FilterReal:
      name: filter
      in: query
      schema:
        $ref: '#/components/schemas/PetFilter'
  responses:
    PetList:
      description: ok
      content:
        application/json:
          schema:
            type: array
            items:
              $ref: '#/components/schemas/Pet'
    NotFound:
      description: not found
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/Error'
    NotFoundAlias:
      $ref: '#/components/responses/NotFound'
  requestBodies:
    NewPet:
      content:
        application/json:
          schema:
            $ref: '#/components/schemas/NewPet'
  schemas:
    Pet:
      type: object
      example:
        $ref: '#/components/schemas/Fake'
      x-note:
        $ref: '#/components/schemas/NoSuchExt'
      properties:
        id:
          type: string
        owner:
          $ref: '#/components/schemas/Owner'
        tags:
          type: array
          items:
            $ref: '#/components/schemas/Tag'
        alt:
          $ref: '#/components/schemas/Tag'
        kind:
          type: string
          enum: [{$ref: '#/components/schemas/Fake'}]
          default:
            $ref: '#/components/schemas/NoSuchDefault'
          const:
            $ref: '#/components/schemas/NoSuchConst'
    NewPet:
      allOf:
        - $ref: '#/components/schemas/Pet'
        - type: object
          properties:
            name:
              type: string
    Owner:
      type: object
      properties:
        name:
          type: string
        pets:
          type: array
          items:
            $ref: '#/components/schemas/Pet'
    Tag:
      type: object
      properties:
        parent:
          $ref: '#/components/schemas/Tag'
    PetFilter:
      type: object
      properties:
        a:
          type: string
        b:
          type: string
    Error:
      type: object
      properties:
        code:
          type: integer
        message:
          type: string
    Fake:
      type: string
    Wrapper:
      type: object
      properties:
        pid:
          $ref: '#/components/schemas/Pet/properties/id'
    Ghost:
      type: object
      properties:
        x:
          $ref: '#/components/schemas/Nope'
    Remote:
      type: object
      properties:
        o:
          $ref: 'https://SECRETUSER:SECRETPASS@example.com/owner.yaml#/Owner'
    Other:
      type: object
      properties:
        o:
          $ref: './owner.yaml#/X'
`;

const F = 'api.yaml';
const SPEC_G = `group:spec:${F}`;
const SCH_G = `group:schemas:${F}`;
const op = (m: string, p: string) => `op:${F}:${m}:${p}`;
const sch = (n: string) => `schema:${F}:${n}`;
const unres = (r: string) => `unresolved:ref:${F}:${r}`;
const U_ORDERS = unres('./responses.yaml#/Orders');
const U_PARAM = unres('#/components/parameters/NoSuchParam');
const U_NOPE = unres('#/components/schemas/Nope');
const U_OWNER = unres('https://example.com/owner.yaml#/Owner');
const U_X = unres('./owner.yaml#/X');

const API_EDGES: EdgeTriple[] = [
  [op('GET', '/pets'), sch('PetFilter'), 'parameter'],
  [op('GET', '/pets'), sch('Tag'), 'parameter'],
  [op('POST', '/pets'), sch('Tag'), 'parameter'],
  [op('GET', '/store/orders/{oid}/items'), U_PARAM, 'parameter'],
  [op('POST', '/pets'), sch('NewPet'), 'request'],
  [op('GET', '/pets'), sch('Pet'), 'response'],
  [op('GET', '/pets'), sch('Error'), 'response'],
  [op('POST', '/pets'), sch('Pet'), 'response'],
  [op('GET', '/pets/search'), sch('Pet'), 'response'],
  [op('GET', '/pets/{id}'), sch('Pet'), 'response'],
  [op('GET', '/pets/{id}'), sch('Error'), 'response'],
  [op('GET', '/store/orders'), U_ORDERS, 'response'],
  [op('GET', '/{tenant}/status'), sch('Owner'), 'response'],
  [sch('Pet'), sch('Owner'), 'ref'],
  [sch('Pet'), sch('Tag'), 'ref'],
  [sch('NewPet'), sch('Pet'), 'ref'],
  [sch('Owner'), sch('Pet'), 'ref'],
  [sch('Tag'), sch('Tag'), 'ref'],
  [sch('Wrapper'), sch('Pet'), 'ref'],
  [sch('Ghost'), U_NOPE, 'ref'],
  [sch('Remote'), U_OWNER, 'ref'],
  [sch('Other'), U_X, 'ref'],
];

const OPS: Record<string, { label: string; group: string; tag?: string }> = {
  [op('GET', '/pets')]: { label: 'GET /pets', group: 'pets' },
  [op('POST', '/pets')]: { label: 'POST /pets', group: 'pets' },
  [op('GET', '/pets/search')]: { label: 'GET /pets/search', group: 'pets' },
  [op('GET', '/pets/{id}')]: { label: 'GET /pets/{id}', group: 'pets' },
  [op('DELETE', '/pets/{id}')]: { label: 'DELETE /pets/{id}', group: 'pets' },
  [op('GET', '/store/orders')]: { label: 'GET /store/orders', group: 'store' },
  [op('GET', '/store/orders/{oid}/items')]: {
    label: 'GET /store/orders/{oid}/items',
    group: 'store',
  },
  [op('GET', '/{tenant}/status')]: { label: 'GET /{tenant}/status', group: 'spec' },
  [op('GET', '/')]: { label: 'GET /', group: 'spec' },
  [op('GET', '/health')]: { label: 'GET /health', group: 'health' },
};
const SCHEMA_NAMES = [
  'Pet',
  'NewPet',
  'Owner',
  'Tag',
  'PetFilter',
  'Error',
  'Fake',
  'Wrapper',
  'Ghost',
  'Remote',
  'Other',
];

function apiNodes(groupOf: (id: string) => string): Record<string, J> {
  const nodes: Record<string, J> = {};
  for (const [id, o] of Object.entries(OPS))
    nodes[id] = { kind: 'operation', label: o.label, group: groupOf(id) };
  for (const n of SCHEMA_NAMES) nodes[sch(n)] = { kind: 'schema', label: n, group: SCH_G };
  const ph = (id: string, text: string, reason: string) => {
    nodes[id] = { kind: 'ref', label: text, group: SPEC_G, unresolved: true, reason };
  };
  ph(U_ORDERS, './responses.yaml#/Orders', 'remote-ref');
  ph(U_PARAM, '#/components/parameters/NoSuchParam', 'missing-ref');
  ph(U_NOPE, '#/components/schemas/Nope', 'missing-ref');
  ph(U_OWNER, 'https://example.com/owner.yaml#/Owner', 'remote-ref');
  ph(U_X, './owner.yaml#/X', 'remote-ref');
  return nodes;
}
const prefixGroup = (seg: string) => `group:prefix:${F}:${seg}`;
const prefixOf = (id: string) => {
  const g = OPS[id]!.group;
  return g === 'spec' ? SPEC_G : prefixGroup(`/${g}`);
};

// ---- Fixture 2: svc/legacy.yaml (Swagger 2) and svc/v3.json (OpenAPI 3.1 JSON) -----------------------------
// legacy: GET /users listUsers[users] (param ref PageParam: no schema; 200 array of User; default -> responses/Err -> Error),
//   POST /users createUser (parameters/NewUserBody in:body -> NewUser; 201 -> User), GET /users/{id} (200 -> User),
//   PUT /users/{id} (inline in:body -> NewUser). definitions User(2 props) NewUser(1) Address(1) Error(1); User -> Address.
// v3.json: GET /items listItems 200 -> Item, POST /items request -> Item; Item -> `Weird/Name` (~1), `Percent Name`
//   (%20), `Tilde~Name` (~0): JSON pointer decoding is percent-decoding then ~1 then ~0.
const LEGACY = `swagger: "2.0"
info:
  title: L
  version: "1"
basePath: /v1
paths:
  /users:
    get:
      operationId: listUsers
      tags: [users]
      parameters:
        - $ref: '#/parameters/PageParam'
      responses:
        '200':
          description: ok
          schema:
            type: array
            items:
              $ref: '#/definitions/User'
        default:
          $ref: '#/responses/Err'
    post:
      operationId: createUser
      parameters:
        - $ref: '#/parameters/NewUserBody'
      responses:
        '201':
          description: created
          schema:
            $ref: '#/definitions/User'
  /users/{id}:
    parameters:
      - name: id
        in: path
        type: string
        required: true
    get:
      responses:
        '200':
          description: ok
          schema:
            $ref: '#/definitions/User'
    put:
      parameters:
        - name: body
          in: body
          schema:
            $ref: '#/definitions/NewUser'
      responses:
        '200':
          description: ok
parameters:
  PageParam:
    name: page
    in: query
    type: integer
  NewUserBody:
    name: body
    in: body
    required: true
    schema:
      $ref: '#/definitions/NewUser'
responses:
  Err:
    description: err
    schema:
      $ref: '#/definitions/Error'
definitions:
  User:
    type: object
    properties:
      id:
        type: string
      address:
        $ref: '#/definitions/Address'
  NewUser:
    type: object
    properties:
      name:
        type: string
  Address:
    type: object
    properties:
      street:
        type: string
  Error:
    type: object
    properties:
      message:
        type: string
`;
const V3 = JSON.stringify({
  openapi: '3.1.0',
  info: { title: 'J', version: '1' },
  paths: {
    '/items': {
      get: {
        operationId: 'listItems',
        responses: {
          '200': {
            description: 'ok',
            content: {
              'application/json': {
                schema: { type: 'array', items: { $ref: '#/components/schemas/Item' } },
              },
            },
          },
        },
      },
      post: {
        requestBody: {
          content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } },
        },
        responses: { '201': { description: 'c' } },
      },
    },
  },
  components: {
    schemas: {
      Item: {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          w: { $ref: '#/components/schemas/Weird~1Name' },
          p: { $ref: '#/components/schemas/Percent%20Name' },
          t: { $ref: '#/components/schemas/Tilde~0Name' },
        },
      },
      'Weird/Name': { type: 'string' },
      'Percent Name': { type: 'string' },
      'Tilde~Name': { type: 'string' },
    },
  },
});

const lines = (...l: string[]) => `${l.join('\n')}\n`;
const minimal = (extraPaths = '') =>
  `openapi: 3.0.0\ninfo: {title: t, version: "1"}\npaths:\n${extraPaths}`;

describe('analyze_openapi ground truth', () => {
  let env: Env;
  let client: Client;
  let n = 0;
  const dirWith = (files: Record<string, string | Buffer>) => env.mk(`o${n++}`, files);
  const analyze = (path: string, extra: Record<string, unknown> = {}, timeout?: number) =>
    callTool(client, 'analyze_openapi', { path, ...extra }, timeout);
  const analyzeOk = async (files: Record<string, string | Buffer>, extra = {}) => {
    const dir = dirWith(files);
    const sc = expectOk(await analyze(dir, extra));
    const f = readIr(sc);
    expectValidIr(f.ir);
    expectCommonInvariants(sc, f.ir, { analyzedPath: dir, absPaths: [env.base] });
    return { sc, ...f, dir };
  };

  beforeAll(async () => {
    env = makeEnv('m7a-openapi');
    client = await startServer({ outDir: env.newOutDir(), roots: [env.repoDir] });
  }, 60_000);
  afterAll(async () => {
    await closeAll();
    env?.cleanup();
  });

  describe('OpenAPI 3 YAML hand fixture, groupBy prefix depth 1', () => {
    let sc: J;
    let ir: J;
    let text: string;
    beforeAll(async () => {
      const r = await analyzeOk({ [F]: API });
      sc = r.sc;
      ir = r.ir;
      text = r.text;
    });

    it('has exactly the hand-derived nodes (operations, schemas, placeholders)', () => {
      expectNodesExact(ir, apiNodes(prefixOf));
      expect(sc.counts).toEqual({ nodes: 26, edges: 22, groups: 5 });
    });

    it('has exactly the hand-derived groups', () => {
      expectGroupsExact(ir, {
        [SPEC_G]: { label: F },
        [SCH_G]: { label: 'schemas', parent: SPEC_G },
        [prefixGroup('/pets')]: { label: '/pets', parent: SPEC_G },
        [prefixGroup('/store')]: { label: '/store', parent: SPEC_G },
        [prefixGroup('/health')]: { label: '/health', parent: SPEC_G },
      });
    });

    it('has exactly the hand-derived edges (precision 1.0, recall 1.0)', () => {
      expectEdgesExact(ir, API_EDGES);
    });

    it('labels response edges with the status code or default; unresolved edges carry the placeholder reason', () => {
      const lab = (s: string, t: string) =>
        ir.edges
          .filter((e: J) => e.source === s && e.target === t && e.kind === 'response')
          .map((e: J) => e.label);
      expect(lab(op('GET', '/pets'), sch('Pet'))).toEqual(['200']);
      expect(lab(op('GET', '/pets'), sch('Error'))).toEqual(['default']);
      expect(lab(op('POST', '/pets'), sch('Pet'))).toEqual(['201']);
      expect(lab(op('GET', '/pets/search'), sch('Pet'))).toEqual(['200']);
      expect(lab(op('GET', '/pets/{id}'), sch('Error'))).toEqual(['404']);
      expect(lab(op('GET', '/store/orders'), U_ORDERS)).toEqual(['200']);
      const unresolvedEdges = ir.edges.filter((e: J) => e.unresolved);
      expect(unresolvedEdges.map((e: J) => `${e.target}|${e.reason}`).sort()).toEqual(
        [
          `${U_ORDERS}|remote-ref`,
          `${U_PARAM}|missing-ref`,
          `${U_NOPE}|missing-ref`,
          `${U_OWNER}|remote-ref`,
          `${U_X}|remote-ref`,
        ].sort(),
      );
    });

    it('reports operation and schema node attrs', () => {
      expect(nodeById(ir, op('GET', '/pets')).attrs).toEqual({
        method: 'GET',
        path: '/pets',
        operationId: 'listPets',
        tags: expect.stringMatching(/^pets,\s?public$/),
        responses: 2,
        spec: F,
      });
      expect(nodeById(ir, op('POST', '/pets')).attrs).toEqual({
        method: 'POST',
        path: '/pets',
        operationId: 'createPet',
        tags: 'pets',
        deprecated: true,
        responses: 1,
        spec: F,
      });
      expect(nodeById(ir, op('DELETE', '/pets/{id}')).attrs).toEqual({
        method: 'DELETE',
        path: '/pets/{id}',
        operationId: 'deletePet',
        responses: 1,
        spec: F,
      });
      expect(nodeById(ir, op('GET', '/pets/{id}')).attrs.responses).toBe(2);
      expect(nodeById(ir, op('GET', '/')).attrs).toMatchObject({
        path: '/',
        method: 'GET',
        operationId: 'root',
      });
      expect(nodeById(ir, sch('Pet')).attrs).toEqual({ type: 'object', properties: 5, spec: F });
      expect(nodeById(ir, sch('Owner')).attrs).toEqual({ type: 'object', properties: 2, spec: F });
      expect(nodeById(ir, sch('Tag')).attrs).toEqual({ type: 'object', properties: 1, spec: F });
      expect(nodeById(ir, sch('Fake')).attrs).toEqual({ type: 'string', spec: F });
      expect(nodeById(ir, sch('NewPet')).attrs).toEqual({ spec: F });
      expect(nodeById(ir, U_OWNER).attrs).toEqual({ spec: F });
    });

    it('reports the specified summary fields', () => {
      expect(sc.groupBy).toBe('prefix');
      expect(sc.specs).toEqual([{ file: F, format: 'openapi', version: '3.0.3' }]);
      expect(sc.paths).toBe(8);
      expect(sc.operations).toBe(10);
      expect(sc.schemas).toBe(11);
      expect(sc.methods).toEqual({ DELETE: 1, GET: 8, POST: 1 });
      expect(Object.keys(sc.methods)).toEqual(['DELETE', 'GET', 'POST']);
      expect(sc.tags).toEqual(['ops', 'orders', 'pets', 'public', 'search']);
      expect(sc.remoteRefs).toBe(3);
      expect(sc.missingRefs).toBe(2);
      expect(sc.unsupported).toEqual({ callbacks: 1, webhooks: 1 });
      expect(sc.unresolved).toEqual({
        nodes: 5,
        edges: 5,
        byReason: { 'remote-ref': 3, 'missing-ref': 2 },
      });
      expect(sc.parseErrors).toEqual({ count: 0, items: [] });
      expect(sc.truncated).toEqual([]);
      expect(sc.files.analyzed).toBe(1);
    });

    it('never searches example/examples/default/enum/const/x-* subtrees, skips x- paths, ignores webhooks and callbacks', () => {
      expectAbsent({ ir: text, result: JSON.stringify(sc) }, [
        'NoSuchExt',
        'NoSuchDefault',
        'NoSuchConst',
        '#/nope/Examples',
        'hidden',
        'x-internal',
        'newPet',
        'onDelete',
      ]);
      // schema Fake exists and is only referenced from ignored places
      expect(ir.edges.some((e: J) => e.target === sch('Fake'))).toBe(false);
      expect(ir.nodes.some((nd: J) => nd.id.includes('x-internal'))).toBe(false);
    });

    it('removes credentials from remote refs: placeholder id, label and every output', () => {
      expect(nodeById(ir, U_OWNER).label).toBe('https://example.com/owner.yaml#/Owner');
      expectAbsent({ ir: text, result: JSON.stringify(sc) }, ['SECRETUSER', 'SECRETPASS']);
    });

    it('produces an IR the server itself validates', async () => {
      await expectServerValidates(client, ir);
    });
  });

  it('groupDepth 2 creates nested prefix groups only for leading segments without {', async () => {
    const { sc, ir } = await analyzeOk({ [F]: API }, { groupDepth: 2 });
    expectGroupsExact(ir, {
      [SPEC_G]: { label: F },
      [SCH_G]: { label: 'schemas', parent: SPEC_G },
      [prefixGroup('/pets')]: { label: '/pets', parent: SPEC_G },
      [prefixGroup('/pets/search')]: { label: '/pets/search', parent: prefixGroup('/pets') },
      [prefixGroup('/store')]: { label: '/store', parent: SPEC_G },
      [prefixGroup('/store/orders')]: { label: '/store/orders', parent: prefixGroup('/store') },
      [prefixGroup('/health')]: { label: '/health', parent: SPEC_G },
    });
    const g = (m: string, p: string) => nodeById(ir, op(m, p)).group;
    expect(g('GET', '/pets')).toBe(prefixGroup('/pets'));
    expect(g('GET', '/pets/search')).toBe(prefixGroup('/pets/search'));
    expect(g('GET', '/pets/{id}')).toBe(prefixGroup('/pets'));
    expect(g('DELETE', '/pets/{id}')).toBe(prefixGroup('/pets'));
    expect(g('GET', '/store/orders')).toBe(prefixGroup('/store/orders'));
    expect(g('GET', '/store/orders/{oid}/items')).toBe(prefixGroup('/store/orders'));
    expect(g('GET', '/health')).toBe(prefixGroup('/health'));
    expect(g('GET', '/{tenant}/status')).toBe(SPEC_G);
    expect(g('GET', '/')).toBe(SPEC_G);
    expectEdgesExact(ir, API_EDGES);
    expect(sc.counts.groups).toBe(7);
  });

  it('groupDepth 4 does not change anything beyond the leading brace-free segments', async () => {
    const { ir } = await analyzeOk({ [F]: API }, { groupDepth: 4 });
    expect(nodeById(ir, op('GET', '/store/orders/{oid}/items')).group).toBe(
      prefixGroup('/store/orders'),
    );
    expect(ir.groups.some((x: J) => x.id.includes('{'))).toBe(false);
  });

  it('groupBy "tag" groups by the first tag, (untagged) otherwise', async () => {
    const { sc, ir } = await analyzeOk({ [F]: API }, { groupBy: 'tag' });
    const T = (t: string) => `group:tag:${F}:${t}`;
    const ids = ir.groups.map((x: J) => x.id).sort();
    expect(ids).toEqual(
      [SPEC_G, SCH_G, T('pets'), T('search'), T('orders'), T('ops'), T('(untagged)')].sort(),
    );
    const label = (id: string) => ir.groups.find((x: J) => x.id === id).label;
    expect(label(T('pets'))).toBe('pets');
    expect(label(T('(untagged)'))).toBe('(untagged)');
    const g = (m: string, p: string) => nodeById(ir, op(m, p)).group;
    expect(g('GET', '/pets')).toBe(T('pets')); // first of [pets, public]
    expect(g('POST', '/pets')).toBe(T('pets'));
    expect(g('GET', '/pets/{id}')).toBe(T('pets'));
    expect(g('GET', '/pets/search')).toBe(T('search'));
    expect(g('GET', '/store/orders')).toBe(T('orders'));
    expect(g('GET', '/health')).toBe(T('ops'));
    for (const [m, p] of [
      ['DELETE', '/pets/{id}'],
      ['GET', '/store/orders/{oid}/items'],
      ['GET', '/{tenant}/status'],
      ['GET', '/'],
    ] as const)
      expect(g(m, p), `${m} ${p}`).toBe(T('(untagged)'));
    expect(nodeById(ir, sch('Pet')).group).toBe(SCH_G);
    expect(sc.groupBy).toBe('tag');
    expectEdgesExact(ir, API_EDGES);
    expect(ir.groups.some((x: J) => x.id.startsWith('group:prefix:'))).toBe(false);
  });

  it('schemas:false emits only operations: no schema nodes, no schema group, no edges', async () => {
    const { sc, ir } = await analyzeOk({ [F]: API }, { schemas: false });
    const ops = ir.nodes.filter((nd: J) => nd.kind === 'operation');
    expect(ops.map((nd: J) => nd.id).sort()).toEqual(Object.keys(OPS).sort());
    expect(ir.nodes.some((nd: J) => nd.kind === 'schema')).toBe(false);
    expect(ir.groups.some((x: J) => x.id.startsWith('group:schemas:'))).toBe(false);
    expect(ir.edges).toEqual([]);
    expect(sc.schemas).toBe(0);
    expect(sc.operations).toBe(10);
    expect(sc.paths).toBe(8);
    expect(sc.counts.edges).toBe(0);
  });

  it('reads Swagger 2 YAML and OpenAPI 3.1 JSON from subdirectories (scope = relative path)', async () => {
    const L = 'svc/legacy.yaml';
    const J3 = 'svc/v3.json';
    const lop = (m: string, p: string) => `op:${L}:${m}:${p}`;
    const lsc = (x: string) => `schema:${L}:${x}`;
    const jsc = (x: string) => `schema:${J3}:${x}`;
    const { sc, ir } = await analyzeOk({ [L]: LEGACY, [J3]: V3 });
    expectEdgesExact(ir, [
      [lop('GET', '/users'), lsc('User'), 'response'],
      [lop('GET', '/users'), lsc('Error'), 'response'],
      [lop('POST', '/users'), lsc('NewUser'), 'request'],
      [lop('POST', '/users'), lsc('User'), 'response'],
      [lop('GET', '/users/{id}'), lsc('User'), 'response'],
      [lop('PUT', '/users/{id}'), lsc('NewUser'), 'request'],
      [lsc('User'), lsc('Address'), 'ref'],
      [`op:${J3}:GET:/items`, jsc('Item'), 'response'],
      [`op:${J3}:POST:/items`, jsc('Item'), 'request'],
      [jsc('Item'), jsc('Weird/Name'), 'ref'],
      [jsc('Item'), jsc('Percent Name'), 'ref'],
      [jsc('Item'), jsc('Tilde~Name'), 'ref'],
    ]);
    expectNodesExact(ir, {
      [lop('GET', '/users')]: {
        kind: 'operation',
        label: 'GET /users',
        group: `group:prefix:${L}:/users`,
      },
      [lop('POST', '/users')]: {
        kind: 'operation',
        label: 'POST /users',
        group: `group:prefix:${L}:/users`,
      },
      [lop('GET', '/users/{id}')]: {
        kind: 'operation',
        label: 'GET /users/{id}',
        group: `group:prefix:${L}:/users`,
      },
      [lop('PUT', '/users/{id}')]: {
        kind: 'operation',
        label: 'PUT /users/{id}',
        group: `group:prefix:${L}:/users`,
      },
      [lsc('User')]: { kind: 'schema', label: 'User', group: `group:schemas:${L}` },
      [lsc('NewUser')]: { kind: 'schema', label: 'NewUser', group: `group:schemas:${L}` },
      [lsc('Address')]: { kind: 'schema', label: 'Address', group: `group:schemas:${L}` },
      [lsc('Error')]: { kind: 'schema', label: 'Error', group: `group:schemas:${L}` },
      [`op:${J3}:GET:/items`]: {
        kind: 'operation',
        label: 'GET /items',
        group: `group:prefix:${J3}:/items`,
      },
      [`op:${J3}:POST:/items`]: {
        kind: 'operation',
        label: 'POST /items',
        group: `group:prefix:${J3}:/items`,
      },
      [jsc('Item')]: { kind: 'schema', label: 'Item', group: `group:schemas:${J3}` },
      [jsc('Weird/Name')]: { kind: 'schema', label: 'Weird/Name', group: `group:schemas:${J3}` },
      [jsc('Percent Name')]: {
        kind: 'schema',
        label: 'Percent Name',
        group: `group:schemas:${J3}`,
      },
      [jsc('Tilde~Name')]: { kind: 'schema', label: 'Tilde~Name', group: `group:schemas:${J3}` },
    });
    expectGroupsExact(ir, {
      [`group:spec:${L}`]: { label: L },
      [`group:schemas:${L}`]: { label: 'schemas', parent: `group:spec:${L}` },
      [`group:prefix:${L}:/users`]: { label: '/users', parent: `group:spec:${L}` },
      [`group:spec:${J3}`]: { label: J3 },
      [`group:schemas:${J3}`]: { label: 'schemas', parent: `group:spec:${J3}` },
      [`group:prefix:${J3}:/items`]: { label: '/items', parent: `group:spec:${J3}` },
    });
    expect(sc.specs).toEqual([
      { file: L, format: 'swagger', version: '2.0' },
      { file: J3, format: 'openapi', version: '3.1.0' },
    ]);
    expect(sc.paths).toBe(3);
    expect(sc.operations).toBe(6);
    expect(sc.schemas).toBe(8);
    expect(sc.methods).toEqual({ GET: 3, POST: 2, PUT: 1 });
    expect(sc.tags).toEqual(['users']);
    expect(sc.unresolved).toEqual({ nodes: 0, edges: 0, byReason: {} });
    expect(sc.remoteRefs).toBe(0);
    expect(sc.missingRefs).toBe(0);
    expect(sc.files.analyzed).toBe(2);
    expect(nodeById(ir, lsc('User')).attrs).toEqual({ type: 'object', properties: 2, spec: L });
    expect(nodeById(ir, lop('GET', '/users')).attrs).toMatchObject({
      operationId: 'listUsers',
      tags: 'users',
      responses: 2,
      spec: L,
    });
    expect(nodeById(ir, lop('GET', '/users/{id}')).attrs.operationId).toBeUndefined();
  });

  it('classifies files: non-spec yaml/json are skipped.unclassified, comments mentioning openapi do not count', async () => {
    const base = await analyzeOk({ [F]: API });
    const { sc, ir } = await analyzeOk({
      [F]: API,
      'notspec.yaml': 'foo: bar\nlist: [1, 2]\n',
      'package.json': '{"name":"x","version":"1.0.0"}\n',
      'commented.yaml': '# openapi: 3.0.0 is only mentioned in this comment\nname: foo\n',
      'readme.md': 'openapi: 3.0.0\n',
    });
    expect(sc.files.skipped.unclassified).toBe(3);
    expect(sc.counts).toEqual(base.sc.counts);
    expect(ir.nodes.length).toBe(base.ir.nodes.length);
    expect(sc.parseErrors.count).toBe(0);
  });

  it('follows local path-item $refs and creates ANY placeholders for the rest', async () => {
    const yaml = minimal(
      lines(
        '  /real:',
        '    get:',
        '      responses:',
        "        '200': {description: ok}",
        '  /linked:',
        "    $ref: '#/paths/~1real'",
        '  /remote:',
        "    $ref: './paths/remote.yaml'",
        '  /missing:',
        "    $ref: '#/paths/~1nowhere'",
      ),
    );
    const { sc, ir } = await analyzeOk({ 'p.yaml': yaml });
    expect(nodeById(ir, 'op:p.yaml:GET:/real').kind).toBe('operation');
    expect(nodeById(ir, 'op:p.yaml:GET:/linked')).toMatchObject({
      kind: 'operation',
      label: 'GET /linked',
    });
    expect(nodeById(ir, 'op:p.yaml:ANY:/remote')).toMatchObject({
      label: 'ANY /remote',
      unresolved: true,
      reason: 'remote-ref',
    });
    expect(nodeById(ir, 'op:p.yaml:ANY:/missing')).toMatchObject({
      label: 'ANY /missing',
      unresolved: true,
      reason: 'missing-ref',
    });
    expect(sc.paths).toBe(4);
    expect(sc.unresolved.byReason['remote-ref']).toBeGreaterThanOrEqual(1);
    expect(sc.unresolved.byReason['missing-ref']).toBeGreaterThanOrEqual(1);
  });

  it('reports UNSUPPORTED_VERSION for other versions and skips the file', async () => {
    const dir = dirWith({
      'v4.yaml': 'openapi: 4.0.0\ninfo: {title: t, version: "1"}\npaths: {}\n',
      'v12.json': '{"swagger": "1.2", "paths": {}}',
      'ok.yaml': minimal("  /a:\n    get: {responses: {'200': {description: ok}}}\n"),
    });
    const sc = expectOk(await analyze(dir));
    expect(sc.parseErrors.count).toBe(2);
    expect(parseErrorCodes(sc)).toEqual(['UNSUPPORTED_VERSION', 'UNSUPPORTED_VERSION']);
    expect(sc.parseErrors.items.map((i: J) => i.file).sort()).toEqual(['v12.json', 'v4.yaml']);
    expect(sc.specs.map((s: J) => s.file)).toEqual(['ok.yaml']);
    expect(sc.operations).toBe(1);
  });

  it('never fetches remote references (a local HTTP server sees zero requests)', async () => {
    const hits: string[] = [];
    const srv: Server = createServer((req, res) => {
      hits.push(`${req.method} ${req.url}`);
      res.statusCode = 200;
      res.end('{}');
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const port = (srv.address() as AddressInfo).port;
    try {
      const yaml = minimal(
        lines(
          '  /a:',
          '    get:',
          '      parameters:',
          `        - $ref: 'http://127.0.0.1:${port}/param.yaml#/P'`,
          '      responses:',
          '        default:',
          `          $ref: 'http://user:pw@127.0.0.1:${port}/resp.yaml#/R'`,
          '        "200":',
          '          description: ok',
          '          content:',
          '            application/json:',
          '              schema:',
          `                $ref: 'http://localhost:${port}/schema.yaml#/S'`,
          '  /b:',
          `    $ref: 'http://127.0.0.1:${port}/pathitem.yaml'`,
          '  /c:',
          '    get:',
          '      responses:',
          '        "200":',
          '          description: ok',
          '          content:',
          '            application/json:',
          '              schema:',
          "                $ref: 'file:///etc/hosts#/x'",
        ),
      );
      const { sc, ir } = await analyzeOk({ 'net.yaml': yaml });
      await new Promise((r) => setTimeout(r, 300));
      expect(hits, 'the analyzer must never perform requests').toEqual([]);
      expect(sc.remoteRefs).toBeGreaterThanOrEqual(4);
      expect(ir.nodes.filter((nd: J) => nd.reason === 'remote-ref').length).toBeGreaterThanOrEqual(
        4,
      );
      expect(sc.unresolved.byReason['remote-ref']).toBeGreaterThanOrEqual(4);
      expectAbsent({ result: JSON.stringify(sc), stderr: serverStderr(client) }, ['user:pw']);
    } finally {
      await new Promise<void>((r) => srv.close(() => r()));
    }
  });

  // ---- hostile inputs ----------------------------------------------------------------------------------
  describe('hostile inputs fail safe', () => {
    const alive = async () => {
      expect((await client.listTools()).tools.length).toBeGreaterThan(0);
    };

    it('YAML alias bomb: ALIAS_LIMIT parse error, quickly', async () => {
      const levels = 'abcdefghi'.split('');
      const out = ['openapi: 3.0.0', `a: &a [${Array(9).fill('"lol"').join(',')}]`];
      for (let i = 1; i < levels.length; i++) {
        const prev = levels[i - 1];
        out.push(`${levels[i]}: &${levels[i]} [${Array(9).fill(`*${prev}`).join(',')}]`);
      }
      const dir = dirWith({ 'bomb.yaml': lines(...out) });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(15_000);
      const sc = expectOk(r);
      expect(sc.parseErrors.count).toBe(1);
      expect(parseErrorCodes(sc)).toEqual(['ALIAS_LIMIT']);
      expect(sc.counts.nodes).toBe(0);
      expect(sc.parseErrors.items[0].file).toBe('bomb.yaml');
      const single = await analyze(join(dir, 'bomb.yaml'));
      expect(single.ms).toBeLessThan(15_000);
      expectFailSafe(single, ['ALIAS_LIMIT'], ['INVALID_INPUT', 'LIMIT_EXCEEDED']);
      await alive();
    });

    const bomb = async (name: string, content: string) => {
      const dir = dirWith({ [name]: content });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(15_000);
      const sc = expectOk(r);
      expect(sc.parseErrors.count).toBe(1);
      expect(sc.parseErrors.items[0].file).toBe(name);
      await alive();
      return parseErrorCodes(sc);
    };

    it('JSON nested 100,000 deep (balanced): TOO_DEEP', async () => {
      const d = 100_000;
      expect(
        await bomb('deep.json', `{"openapi":"3.0.0","x":${'['.repeat(d)}${']'.repeat(d)}}`),
      ).toEqual(['TOO_DEEP']);
    });

    it('JSON nested 100 deep (limit is 64): TOO_DEEP; 10 deep is fine', async () => {
      expect(
        await bomb('d100.json', `{"openapi":"3.0.0","x":${'['.repeat(100)}${']'.repeat(100)}}`),
      ).toEqual(['TOO_DEEP']);
      const ok = await analyzeOk({
        'd10.json': `{"openapi":"3.0.0","info":{},"paths":{},"x":${'['.repeat(10)}${']'.repeat(10)}}`,
      });
      expect(ok.sc.parseErrors.count).toBe(0);
    });

    it('YAML nested 100 deep (limit is 64): TOO_DEEP; 10 deep is fine', async () => {
      expect(
        await bomb('d100.yaml', `openapi: 3.0.0\nx: ${'['.repeat(100)}${']'.repeat(100)}\n`),
      ).toEqual(['TOO_DEEP']);
      const ok = await analyzeOk({
        'd10.yaml': `openapi: 3.0.0\npaths: {}\nx: ${'['.repeat(10)}${']'.repeat(10)}\n`,
      });
      expect(ok.sc.parseErrors.count).toBe(0);
    });

    it('YAML nested 100,000 deep (balanced): TOO_DEEP', async () => {
      const d = 100_000;
      expect(
        await bomb('deep.yaml', `openapi: 3.0.0\nx: ${'['.repeat(d)}${']'.repeat(d)}\n`),
      ).toEqual(['TOO_DEEP']);
    });

    it('unterminated 100,000-deep nesting is a parse error, not a crash', async () => {
      const dir = dirWith({
        'open.yaml': `openapi: 3.0.0\nx: ${'['.repeat(100_000)}\n`,
        'open.json': `{"openapi":"3.0.0","x":${'['.repeat(100_000)}`,
        'objs.json': `{"openapi":"3.0.0","x":${'{"a":'.repeat(50_000)}`,
      });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(15_000);
      const sc = expectOk(r);
      expect(sc.parseErrors.count).toBe(3);
      for (const c of parseErrorCodes(sc)) expect(c).toMatch(/^[A-Z_]+$/);
      await alive();
    });

    it('malformed JSON gives JSON_PARSE_FAILED; malformed YAML gives a YAML code; neither stops other files', async () => {
      const dir = dirWith({
        'bad.json': '{"openapi": "3.0.0", "paths": {',
        'bad.yaml': 'openapi: 3.0.0\npaths:\n  /a:\n   get: [unclosed\n  /b: {x\n',
        'tab.yaml': 'openapi: 3.0.0\npaths:\n\t/a: {}\n',
        'ok.yaml': minimal("  /fine:\n    get: {responses: {'200': {description: ok}}}\n"),
      });
      const sc = expectOk(await analyze(dir));
      expect(sc.parseErrors.count).toBe(3);
      const byFile = Object.fromEntries(sc.parseErrors.items.map((i: J) => [i.file, i.code]));
      expect(byFile['bad.json']).toBe('JSON_PARSE_FAILED');
      expect(byFile['bad.yaml']).toMatch(/^[A-Z_]+$/);
      expect(byFile['tab.yaml']).toMatch(/^[A-Z_]+$/);
      expect(readIr(sc).ir.nodes.map((nd: J) => nd.id)).toEqual(['op:ok.yaml:GET:/fine']);
    });

    it('a $ref cycle (schemas, responses, parameters, path items, long chains) terminates', async () => {
      const chain = Array.from(
        { length: 3000 },
        (_, i) => `    C${i}:\n      $ref: '#/components/responses/C${i + 1}'`,
      ).join('\n');
      const yaml = `openapi: 3.0.0
info: {title: t, version: "1"}
paths:
  /a:
    $ref: '#/paths/~1b'
  /b:
    $ref: '#/paths/~1a'
  /r:
    get:
      parameters:
        - $ref: '#/components/parameters/P1'
      responses:
        '200':
          $ref: '#/components/responses/R1'
        '201':
          $ref: '#/components/responses/C0'
components:
  parameters:
    P1:
      $ref: '#/components/parameters/P2'
    P2:
      $ref: '#/components/parameters/P1'
  responses:
    R1:
      $ref: '#/components/responses/R2'
    R2:
      $ref: '#/components/responses/R1'
${chain}
    C3000:
      description: end
  schemas:
    S:
      properties:
        me:
          $ref: '#/components/schemas/S'
    A:
      properties:
        b:
          $ref: '#/components/schemas/B'
    B:
      properties:
        a:
          $ref: '#/components/schemas/A'
`;
      const dir = dirWith({ 'cycle.yaml': yaml });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(20_000);
      const sc = expectOk(r);
      const ir = readIr(sc).ir;
      expectValidIr(ir);
      const sedges = ir.edges
        .filter((e: J) => e.kind === 'ref')
        .map((e: J) => `${e.source}>${e.target}`);
      const s = (x: string) => `schema:cycle.yaml:${x}`;
      expect(sedges.sort()).toEqual(
        [`${s('S')}>${s('S')}`, `${s('A')}>${s('B')}`, `${s('B')}>${s('A')}`].sort(),
      );
      expect(ir.nodes.some((nd: J) => nd.id === 'op:cycle.yaml:GET:/r')).toBe(true);
      await alive();
    });

    it('a spec with 5,000 operations is capped at maxNodes (2000) and reports truncated', async () => {
      const parts = ['openapi: 3.0.0', 'info: {title: t, version: "1"}', 'paths:'];
      for (let i = 0; i < 5000; i++)
        parts.push(`  /p${i}: {get: {responses: {'200': {description: ok}}}}`);
      const { sc, ir } = await analyzeOk({ 'five.yaml': lines(...parts) });
      expect(sc.counts.nodes).toBeLessThanOrEqual(2000);
      expect(sc.truncated).toContain('maxNodes');
      expect(ir.nodes.length).toBe(sc.counts.nodes);
    }, 60_000);

    it('a 1.9 MB spec with 20,000+ paths is capped at maxNodes within 20 s', async () => {
      const parts = ['openapi: 3.0.0', 'info: {title: t, version: "1"}', 'paths:'];
      let bytes = 0;
      for (let i = 0; bytes < 500_000; i++) {
        const l = `  /p${i}: {get: {responses: {'200': {description: ok}}}}`;
        parts.push(l);
        bytes += l.length + 1;
      }
      const dir = dirWith({ 'big.yaml': lines(...parts) });
      const r = await analyze(dir);
      expect(r.ms).toBeLessThan(20_000);
      const sc = expectOk(r);
      expect(sc.counts.nodes).toBeLessThanOrEqual(2000);
      expect(sc.truncated).toContain('maxNodes');
      expectValidIr(readIr(sc).ir);
    }, 120_000);

    it('hostile characters in paths and schema names are escaped as \\u{hex} in ids', async () => {
      const RLO = String.fromCodePoint(0x202e);
      const ZWSP = String.fromCodePoint(0x200b);
      const doc = {
        openapi: '3.0.0',
        info: { title: 't', version: '1' },
        paths: { [`/a${RLO}b${ZWSP}c`]: { get: { responses: { '200': { description: 'ok' } } } } },
        components: { schemas: { [`S\u0007${ZWSP}x:y`]: { type: 'string' } } },
      };
      const { ir } = await analyzeOk({ 'h.json': JSON.stringify(doc) });
      const opId = ir.nodes.find((nd: J) => nd.kind === 'operation').id as string;
      expect(opId).toMatch(/^op:h\.json:GET:\/a\\u\{0*202e\}b\\u\{0*200b\}c$/i);
      const sid = ir.nodes.find((nd: J) => nd.kind === 'schema').id as string;
      expect(sid).toMatch(/^schema:h\.json:S\\u\{0*7\}\\u\{0*200b\}x:y$/i);
      for (const nd of ir.nodes) expect(HOSTILE_RE.test(nd.id)).toBe(false);
    });
  });

  // ---- sandbox-exec ----------------------------------------------------------------------------------------------
  it.skipIf(!haveSandboxExec)(
    'works under macOS sandbox-exec with ALL network denied (render svg)',
    async () => {
      const e2 = makeEnv('m7a-openapi-sbx');
      try {
        const dir = e2.mk('proj', { [F]: API });
        const out = e2.newOutDir();
        const c = await startServer({ outDir: out, roots: [e2.repoDir], sandbox: true });
        const sc = expectOk(
          await callTool(c, 'analyze_openapi', { path: dir, render: 'svg' }, 90_000),
        );
        expectEdgesExact(readIr(sc).ir, API_EDGES);
        expect(sc.render.error).toBeUndefined();
        const svg = sc.render.files.find((f: J) => f.kind === 'svg');
        expect(svg).toBeDefined();
        expect(svg.bytes).toBeGreaterThan(0);
        expect(readFileSync(svg.path, 'utf8')).toContain('<svg');
        await closeServer(c);
      } finally {
        e2.cleanup();
      }
    },
    120_000,
  );

  it('an empty paths object gives an empty valid IR and zeroed summary', async () => {
    const { sc, ir } = await analyzeOk({
      'empty.yaml': 'openapi: 3.0.0\ninfo: {title: t, version: "1"}\npaths: {}\n',
    });
    expect(ir.nodes).toEqual([]);
    expect(sc.paths).toBe(0);
    expect(sc.operations).toBe(0);
    expect(sc.methods).toEqual({});
    expect(sc.tags).toEqual([]);
    expect(ir.edges).toEqual([]);
  });
});

registerCommonTests({
  tool: 'analyze_openapi',
  stem: 'openapi',
  fixture: { [F]: API },
  primary: F,
  leak: {
    name: 'leak.yaml',
    content:
      'openapi: 3.0.0\ninfo: {title: l, version: "1"}\npaths:\n  /leaked-marker-zz:\n    get:\n      responses:\n        "200": {description: ok}\n',
    marker: 'leaked-marker-zz',
  },
  binaryName: 'bin.yaml',
  big: { name: 'big.yaml', make: (bytes) => `openapi: 3.0.0\n# ${'x'.repeat(bytes - 18)}\n` },
});
