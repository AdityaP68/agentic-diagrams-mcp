// Spec section 1 (what a reader sees: new inode, no temp left, same paths/bytes/records, mode) and H4 (output
// names and bytes unchanged), plus rule 2.1 for a write from a worker thread (threadId in the temp name).
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { requestStore, runRequest } from '../../src/request-context.ts';
import {
  LAYOUTS,
  cleanupTemps,
  expectedMode,
  inoOf,
  listing,
  modeOf,
  setup,
  startThreadWriter,
  stopChildren,
  temps,
  tmp,
} from '../helpers/atomic-output-writes.ts';
import { sha256 } from './children/payloads.ts';

afterEach(async () => {
  await stopChildren();
  cleanupTemps();
});

describe.each(LAYOUTS)('rule 1.2: a successful write replaces the name (%s layout)', (layout) => {
  it('the inode changes on every overwrite, also with identical bytes', () => {
    const s = setup(layout);
    const p = s.sb.writeOutFile('a.svg', '<svg>1</svg>');
    const first = inoOf(p);
    s.sb.writeOutFile('a.svg', '<svg>2</svg>');
    const second = inoOf(p);
    expect(second).not.toBe(first);
    s.sb.writeOutFile('a.svg', '<svg>2</svg>');
    expect(inoOf(p)).not.toBe(second);
    expect(readFileSync(p, 'utf8')).toBe('<svg>2</svg>');
  });

  it('publishOut over existing targets replaces each of them', () => {
    const s = setup(layout);
    const [a, b] = s.sb.publishOut([
      { name: 'a.svg', data: '<svg>1</svg>' },
      { name: 'a.png', data: 'PNG1' },
    ]);
    const inos = [inoOf(a!), inoOf(b!)];
    s.sb.publishOut([
      { name: 'a.svg', data: '<svg>2</svg>' },
      { name: 'a.png', data: 'PNG2' },
    ]);
    expect(inoOf(a!)).not.toBe(inos[0]);
    expect(inoOf(b!)).not.toBe(inos[1]);
    expect(readFileSync(a!, 'utf8')).toBe('<svg>2</svg>');
    expect(readFileSync(b!, 'utf8')).toBe('PNG2');
  });
});

describe.each(LAYOUTS)('rule 1.3 / H3: no temp after a successful call (%s layout)', (layout) => {
  it('the folder lists exactly the target names after writes and publications', () => {
    const s = setup(layout);
    s.sb.writeOutFile('one.json', '{}');
    s.sb.writeOutFile('one.json', '{"again":1}');
    s.sb.publishOut([
      { name: 'g-1.svg', data: '<svg/>' },
      { name: 'g-1.dot', data: 'digraph{}' },
      { name: 'g-1.png', data: Buffer.alloc(300_000, 1) },
    ]);
    expect(temps(s.folder)).toEqual([]);
    expect(listing(s.folder)).toEqual(['g-1.dot', 'g-1.png', 'g-1.svg', 'one.json']);
  });
});

describe.each(LAYOUTS)('rule 1.4 / H4: paths, bytes and records as today (%s layout)', (layout) => {
  it('returned paths are the folder plus the name, in input order', () => {
    const s = setup(layout);
    expect(s.sb.writeOutFile('w.json', '{}')).toBe(join(s.folder, 'w.json'));
    expect(
      s.sb.publishOut([
        { name: 'p.svg', data: '<svg/>' },
        { name: 'p.dot', data: 'digraph{}' },
        { name: 'p.png', data: 'png' },
      ]),
    ).toEqual([join(s.folder, 'p.svg'), join(s.folder, 'p.dot'), join(s.folder, 'p.png')]);
  });

  it('bytes are exact for strings (UTF-8), buffers, views with an offset, empty data and large data', () => {
    const s = setup(layout);
    const text = `<svg>${String.fromCodePoint(0x00e9, 0x4e2d, 0x1f600)}</svg>`;
    const backing = Buffer.from('xxxxPAYLOADyyyy');
    const view = new Uint8Array(backing.buffer, backing.byteOffset + 4, 7);
    const big = Buffer.alloc(3_000_000, 9);
    expect(readFileSync(s.sb.writeOutFile('t.svg', text), 'utf8')).toBe(text);
    expect(readFileSync(s.sb.writeOutFile('v.png', view)).toString()).toBe('PAYLOAD');
    expect(readFileSync(s.sb.writeOutFile('e.json', '')).length).toBe(0);
    expect(readFileSync(s.sb.writeOutFile('big.png', big)).equals(big)).toBe(true);
  });

  it('a 200-character name (longest legal) is written and leaves no temp', () => {
    const s = setup(layout);
    const name = `${'a'.repeat(196)}.svg`;
    expect(s.sb.writeOutFile(name, '<svg/>')).toBe(join(s.folder, name));
    s.sb.writeOutFile(name, '<svg>2</svg>');
    expect(listing(s.folder)).toEqual([name]);
  });

  it('records name, bytes and sha256 once per file, with the latest content', () => {
    const s = setup(layout);
    runRequest({ tool: 't' }, () => {
      s.sb.writeOutFile('x-1.json', 'one');
      s.sb.writeOutFile('x-1.json', 'second');
      s.sb.publishOut([
        { name: 'x-1.svg', data: '<svg/>' },
        { name: 'x-1.png', data: Buffer.from([1, 2, 3]) },
      ]);
      expect(requestStore()!.files).toEqual([
        { name: 'x-1.json', bytes: 6, sha256: sha256('second') },
        { name: 'x-1.svg', bytes: 6, sha256: sha256('<svg/>') },
        { name: 'x-1.png', bytes: 3, sha256: sha256(Buffer.from([1, 2, 3])) },
      ]);
    });
  });

  it('the same inputs in two fresh folders give the same relative paths, names and bytes', () => {
    const run = () => {
      const s = setup(layout);
      const paths = s.sb.publishOut([
        { name: 'd-1.svg', data: '<svg>d</svg>' },
        { name: 'd-1.png', data: Buffer.alloc(1000, 3) },
      ]);
      return {
        rel: paths.map((p) => p.slice(s.out.length)),
        names: listing(s.folder),
        bytes: paths.map((p) => sha256(readFileSync(p))),
      };
    };
    expect(run()).toEqual(run());
  });
});

describe.each(LAYOUTS)('rule 1.5: file mode (%s layout)', (layout) => {
  it('a new file gets 0o644 & ~umask', () => {
    const s = setup(layout);
    const want = expectedMode(tmp());
    expect(modeOf(s.sb.writeOutFile('n.svg', '<svg/>'))).toBe(want);
  });

  it.each([
    ['0o600', 0o600],
    ['0o755', 0o755],
    ['0o664', 0o664],
  ] as const)('a file with mode %s is replaced by one with 0o644 & ~umask', (_label, mode) => {
    const s = setup(layout);
    const want = expectedMode(tmp());
    const p = join(s.folder, 'm.svg');
    writeFileSync(p, 'OLD');
    chmodSync(p, mode);
    expect(s.sb.writeOutFile('m.svg', '<svg/>')).toBe(p);
    expect(modeOf(p)).toBe(want);
    expect(readFileSync(p, 'utf8')).toBe('<svg/>');
  });
});

describe('rule 2.1: the temp name carries the writing thread id', () => {
  it('a worker thread does not collide with main-thread names, and 64 of its own names refuse the write', async () => {
    const out = tmp();
    const child = startThreadWriter(out);
    const done = await child.done;
    expect(done.stderr).toBe('');
    expect(done.code).toBe(0);
    const r = done.result as { threadId: number; mainNames: string; ownNames: string };
    expect(r.threadId).toBeGreaterThan(0);
    expect({ mainNames: r.mainNames, ownNames: r.ownNames }).toEqual({
      mainNames: 'ok',
      ownNames: 'PATH_DENIED',
    });
    expect(readFileSync(join(out, 'm.svg'), 'utf8')).toBe('<svg>m</svg>');
    expect(listing(out).filter((n) => !n.startsWith('.'))).toEqual(['m.svg']);
  }, 30_000);
});
