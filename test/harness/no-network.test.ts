import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const preload = resolve(import.meta.dirname, '../../scripts/no-network.cjs');

function run(code: string) {
  return spawnSync(process.execPath, ['--require', preload, '-e', code], {
    encoding: 'utf8',
    timeout: 10_000,
  });
}

describe('no-network preload', () => {
  const attempts: Record<string, string> = {
    fetch: `fetch('http://example.com').catch(e => { console.log(e.code); process.exit(7) })`,
    'http.get': `try { require('http').get('http://example.com') } catch (e) { console.log(e.code); process.exit(7) }`,
    'https.request': `try { require('https').request('https://example.com') } catch (e) { console.log(e.code); process.exit(7) }`,
    'net.connect': `try { require('net').connect(80, 'example.com') } catch (e) { console.log(e.code); process.exit(7) }`,
    'dns.lookup': `try { require('dns').lookup('example.com', () => {}) } catch (e) { console.log(e.code); process.exit(7) }`,
    'tls.connect': `try { require('tls').connect(443, 'example.com') } catch (e) { console.log(e.code); process.exit(7) }`,
    'dns.Resolver.resolve4': `try { new (require('dns').Resolver)().resolve4('example.com', () => {}) } catch (e) { console.log(e.code); process.exit(7) }`,
    'dns.resolveTxt': `try { require('dns').resolveTxt('example.com', () => {}) } catch (e) { console.log(e.code); process.exit(7) }`,
    'dgram send': `try { require('dgram').createSocket('udp4') } catch (e) { console.log(e.code); process.exit(7) }`,
    'custom lookup redirect': `try { require('net').connect({ host: 'localhost', port: 80, lookup: () => {} }) } catch (e) { console.log(e.code); process.exit(7) }`,
  };

  it('still allows loopback TCP and unix-socket paths', () => {
    const r = run(`
      const net = require('net');
      const srv = net.createServer((s) => s.end('ok')).listen(0, '127.0.0.1', () => {
        net.connect(srv.address().port, '127.0.0.1').on('data', (d) => { console.log(String(d)); srv.close(); });
      });`);
    expect(r.stdout.trim()).toBe('ok');
  });

  it('lets tsx run under the guard (it uses a unix socket)', () => {
    const r = spawnSync('npx', ['--no-install', 'tsx', '-e', "console.log('tsx-ok')"], {
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, NODE_OPTIONS: `--require="${preload}"` },
    });
    expect(r.stdout.trim()).toBe('tsx-ok');
  });

  for (const [name, code] of Object.entries(attempts)) {
    it(`blocks ${name}`, () => {
      const r = run(code);
      expect(r.status).toBe(7);
      expect(r.stdout).toContain('ENETBLOCKED');
    });
  }

  it('is inherited by child processes via NODE_OPTIONS', () => {
    const r = spawnSync(
      process.execPath,
      [
        '-e',
        `
      const {spawnSync}=require('child_process');
      const c=spawnSync(process.execPath,['-e',"fetch('http://x').catch(e=>{console.log(e.code)})"],{encoding:'utf8'});
      console.log(c.stdout.trim());`,
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, NODE_OPTIONS: `--require="${preload}"` },
      },
    );
    expect(r.stdout.trim()).toBe('ENETBLOCKED');
  });

  it('lets ordinary code run', () => {
    const r = run(`console.log(require('fs').existsSync('/')); `);
    expect(r.stdout.trim()).toBe('true');
  });
});
