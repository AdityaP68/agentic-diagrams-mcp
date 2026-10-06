// A FIFO named like a source file must not block the server: reading it is refused at once (the open used to wait for
// a writer on the main thread, so no deadline could fire and every later call timed out).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config.ts';
import { Sandbox } from '../../src/sandbox.ts';

const base = realpathSync(mkdtempSync(join(tmpdir(), 'fifo-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('reading a FIFO inside a read root', () => {
  it('is refused as not a regular file, quickly, and later reads still work', () => {
    execFileSync('mkfifo', [join(base, 'schema.sql')]);
    writeFileSync(join(base, 'ok.txt'), 'fine');
    const config = loadConfig({
      cwd: base,
      env: { DIAGRAM_MCP_OUT_DIR: join(base, 'out'), DIAGRAM_MCP_READ_ROOTS: base },
    });
    const sb = new Sandbox({ ...config, maxFileBytes: config.limits.maxFileBytes });
    const t0 = Date.now();
    expect(() => sb.readFile(join(base, 'schema.sql'))).toThrow(/not a regular file/);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(sb.readFile(join(base, 'ok.txt')).toString()).toBe('fine');
  });
});
