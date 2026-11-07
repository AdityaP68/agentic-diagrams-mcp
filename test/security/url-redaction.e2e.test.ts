// Audit finding F2 end to end: real discovery, analysis worker and IR publication. A secret placed in a URL query,
// fragment or signed path must appear in no id, label, attribute or tool result.
import { afterEach, describe, expect, it } from 'vitest';
import { call, closeAll, connect, makeTmp, readIr } from '../helpers/m7a-gt-b.ts';

const SECRETS = ['SECRET123', 'SIGVALUE456', 'FRAGSECRET789'];

describe('URL secrets stay out of published graphs', () => {
  afterEach(closeAll);

  it('OpenAPI unresolved remote refs', async () => {
    const tmp = makeTmp('url-openapi');
    try {
      const dir = tmp.put('api', {
        'openapi.yaml': [
          'openapi: 3.0.0',
          'info: {title: t, version: "1"}',
          'paths:',
          '  /pets:',
          '    get:',
          '      responses:',
          '        "200":',
          '          description: ok',
          '          content:',
          '            application/json:',
          '              schema:',
          '                $ref: "https://example.com/schemas.yaml?token=SECRET123&X-Amz-Signature=SIGVALUE456&version=2#/Pet"',
          '',
        ].join('\n'),
      });
      const c = await connect({ outDir: tmp.newOut(), roots: tmp.inDir });
      const r = await call(c, 'analyze_openapi', { path: dir });
      expect(r.isError, JSON.stringify(r)).toBeFalsy();
      const all = JSON.stringify(r) + readIr(r).text;
      for (const s of SECRETS) expect(all).not.toContain(s);
      expect(all).toContain('example.com/schemas.yaml');
    } finally {
      tmp.cleanup();
    }
  });

  it('OpenAPI local refs with a query-like tail (review L1)', async () => {
    const tmp = makeTmp('url-openapi-local');
    try {
      const dir = tmp.put('api', {
        'openapi.yaml': [
          'openapi: 3.0.0',
          'info: {title: t, version: "1"}',
          'paths:',
          '  /pets:',
          '    get:',
          '      responses:',
          '        "200":',
          '          description: ok',
          '          content:',
          '            application/json:',
          '              schema:',
          '                $ref: "#/components/schemas/Missing?token=SECRET123"',
          '',
        ].join('\n'),
      });
      const c = await connect({ outDir: tmp.newOut(), roots: tmp.inDir });
      const r = await call(c, 'analyze_openapi', { path: dir });
      expect(r.isError, JSON.stringify(r)).toBeFalsy();
      expect(JSON.stringify(r) + readIr(r).text).not.toContain('SECRET123');
    } finally {
      tmp.cleanup();
    }
  });

  it('Terraform remote module sources', async () => {
    const tmp = makeTmp('url-tf');
    try {
      const dir = tmp.put('infra', {
        'main.tf': [
          'module "a" {',
          '  source = "git::https://example.com/x.git?token=SECRET123&ref=v1.2#FRAGSECRET789"',
          '}',
          'module "b" {',
          '  source = "https://example.com/m.zip?X-Amz-Signature=SIGVALUE456"',
          '}',
          '',
        ].join('\n'),
      });
      const c = await connect({ outDir: tmp.newOut(), roots: tmp.inDir });
      const r = await call(c, 'analyze_infra', { path: dir });
      expect(r.isError, JSON.stringify(r)).toBeFalsy();
      const all = JSON.stringify(r) + readIr(r).text;
      for (const s of SECRETS) expect(all).not.toContain(s);
      expect(all).toContain('example.com/x.git');
    } finally {
      tmp.cleanup();
    }
  });

  it('Compose build contexts that are git URLs', async () => {
    const tmp = makeTmp('url-compose');
    try {
      const dir = tmp.put('stack', {
        'docker-compose.yml': [
          'services:',
          '  web:',
          '    image: nginx',
          '    build: "https://github.com/org/app.git?token=SECRET123#FRAGSECRET789"',
          '  api:',
          '    image: node',
          '    build:',
          '      context: "https://user:SIGVALUE456@github.com/org/api.git"',
          '',
        ].join('\n'),
      });
      const c = await connect({ outDir: tmp.newOut(), roots: tmp.inDir });
      const r = await call(c, 'analyze_infra', { path: dir });
      expect(r.isError, JSON.stringify(r)).toBeFalsy();
      const all = JSON.stringify(r) + readIr(r).text;
      for (const s of SECRETS) expect(all).not.toContain(s);
    } finally {
      tmp.cleanup();
    }
  });
});
