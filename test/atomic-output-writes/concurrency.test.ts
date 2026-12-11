// Spec section 5 (concurrency): readers in other processes never see a partial output file, a failed publication
// keeps an earlier file, and a descriptor opened on the old file keeps reading the old bytes. C1 and C2 use child
// processes (writer: src/sandbox.ts via --experimental-transform-types; reader: plain JS). Red on b1e3b35.
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runRequest, requestStore } from '../../src/request-context.ts';
import {
  LAYOUTS,
  cleanupTemps,
  inoOf,
  listing,
  setup,
  startReader,
  startWriter,
  stopChildren,
  temps,
  thrownBy,
} from '../helpers/atomic-output-writes.ts';
import { raceA, raceB, samePng, sameSvg, sha256 } from './children/payloads.ts';

const RACE_TIMEOUT = 60_000;
const MIN_READS = 20;

afterEach(async () => {
  await stopChildren();
  cleanupTemps();
});

interface ReaderResult {
  reads: number;
  bad: number;
  samples: string[];
}
interface WriterResult {
  writes: number;
  errors: string[];
}

/** Fails (never passes) when the reader did too few reads to say anything. */
function conclusive(r: ReaderResult | undefined): ReaderResult {
  if (!r || typeof r.reads !== 'number')
    throw new Error('inconclusive: the reader printed no result');
  if (r.reads < MIN_READS)
    throw new Error(`inconclusive: only ${r.reads} reads (need ${MIN_READS})`);
  return r;
}

describe.each(LAYOUTS)('C1 writer vs reader in separate processes (%s layout)', (layout) => {
  it(
    'a reader never sees 0 bytes, a prefix or a mix of two writes',
    async () => {
      const s = setup(layout);
      const a = raceA();
      const b = raceB();
      s.sb.writeOutFile('race.png', a);
      const path = join(s.folder, 'race.png');
      expect(readFileSync(path).equals(a)).toBe(true);

      const writer = startWriter(s.out, layout, 'write', 1500);
      const reader = startReader(1700, [{ path, hashes: [sha256(a), sha256(b)] }]);
      await Promise.all([writer.ready, reader.ready]);
      reader.go();
      writer.go();
      const [w, r] = await Promise.all([writer.done, reader.done]);

      const rr = conclusive(r.result as ReaderResult | undefined);
      const wr = w.result as WriterResult | undefined;
      expect(w.stderr).toBe('');
      expect(wr?.writes ?? 0).toBeGreaterThan(0);
      expect({ bad: rr.bad, samples: rr.samples }, `of ${rr.reads} reads`).toEqual({
        bad: 0,
        samples: [],
      });
      expect(w.code).toBe(0);
      expect(temps(s.folder)).toEqual([]);
      expect(listing(s.folder)).toEqual(['race.png']);
    },
    RACE_TIMEOUT,
  );
});

describe.each(LAYOUTS)(
  'C2 two identical publishOut writers plus a reader (%s layout)',
  (layout) => {
    it(
      'zero bad reads, both writers exit 0, the folder lists exactly the two files',
      async () => {
        const s = setup(layout);
        const svg = sameSvg();
        const png = samePng();
        // publish once first, so a missing name during the race is a bad read
        s.sb.publishOut([
          { name: 'same.svg', data: svg },
          { name: 'same.png', data: png },
        ]);
        const svgPath = join(s.folder, 'same.svg');
        const pngPath = join(s.folder, 'same.png');

        const w1 = startWriter(s.out, layout, 'publish', 1500);
        const w2 = startWriter(s.out, layout, 'publish', 1500);
        const reader = startReader(1700, [
          { path: svgPath, hashes: [sha256(svg)] },
          { path: pngPath, hashes: [sha256(png)] },
        ]);
        await Promise.all([w1.ready, w2.ready, reader.ready]);
        reader.go();
        w1.go();
        w2.go();
        const [d1, d2, r] = await Promise.all([w1.done, w2.done, reader.done]);

        const rr = conclusive(r.result as ReaderResult | undefined);
        expect((d1.result as WriterResult | undefined)?.writes ?? 0).toBeGreaterThan(0);
        expect((d2.result as WriterResult | undefined)?.writes ?? 0).toBeGreaterThan(0);
        expect({ bad: rr.bad, samples: rr.samples }, `of ${rr.reads} reads`).toEqual({
          bad: 0,
          samples: [],
        });
        expect({ code: d1.code, result: d1.result }).toMatchObject({ code: 0 });
        expect({ code: d2.code, result: d2.result }).toMatchObject({ code: 0 });
        expect(readdirExact(s.folder)).toEqual(['same.png', 'same.svg']);
        expect(readFileSync(svgPath, 'utf8')).toBe(svg);
        expect(readFileSync(pngPath).equals(png)).toBe(true);
      },
      RACE_TIMEOUT,
    );
  },
);

/** Exactly what the folder holds (hidden temps included). */
const readdirExact = (folder: string): string[] => listing(folder);

describe.each(LAYOUTS)('C3 a failed publishOut keeps the earlier file (%s layout)', (layout) => {
  it('a.svg keeps its bytes and inode, b.png is absent, no temp, the thrown error propagates', () => {
    const s = setup(layout);
    const A = '<svg>A</svg>';
    const B = '<svg>BBBBBBBBBBBBBBBBBBBBB</svg>';
    s.sb.writeOutFile('a.svg', A);
    const aPath = join(s.folder, 'a.svg');
    const ino = inoOf(aPath);
    const boom = new Error('boom');
    const e = thrownBy(() =>
      s.sb.publishOut([
        { name: 'a.svg', data: B },
        {
          name: 'b.png',
          get data(): string {
            throw boom;
          },
        },
      ]),
    );
    expect(e).toBe(boom);
    expect(readFileSync(aPath, 'utf8')).toBe(A);
    expect(inoOf(aPath)).toBe(ino);
    expect(existsSync(join(s.folder, 'b.png'))).toBe(false);
    expect(temps(s.folder)).toEqual([]);
    expect(listing(s.folder)).toEqual(['a.svg']);
  });

  it('inside a request, the recorded files are as before the failed call', () => {
    const s = setup(layout);
    runRequest({ tool: 't' }, () => {
      s.sb.writeOutFile('a.svg', '<svg>A</svg>');
      const before = structuredClone(requestStore()!.files);
      expect(before.map((f) => f.name)).toHaveLength(1);
      const boom = new Error('boom');
      expect(
        thrownBy(() =>
          s.sb.publishOut([
            { name: 'a.svg', data: '<svg>B</svg>' },
            {
              name: 'b.png',
              get data(): string {
                throw boom;
              },
            },
          ]),
        ),
      ).toBe(boom);
      expect(requestStore()!.files).toEqual(before);
    });
    expect(readFileSync(join(s.folder, 'a.svg'), 'utf8')).toBe('<svg>A</svg>');
  });
});

describe.each(LAYOUTS)('C4 a descriptor opened on the old file (%s layout)', (layout) => {
  it('still reads all old bytes; the inode changed; the name gives the new bytes', () => {
    const s = setup(layout);
    const a = raceA();
    const b = raceB();
    s.sb.writeOutFile('a.png', a);
    const path = join(s.folder, 'a.png');
    const ino = inoOf(path);
    const fd = openSync(path, 'r');
    try {
      s.sb.writeOutFile('a.png', b);
      const buf = Buffer.alloc(a.length + 16);
      let got = 0;
      for (;;) {
        const n = readSync(fd, buf, got, buf.length - got, got);
        if (n === 0) break;
        got += n;
        if (got === buf.length) break;
      }
      expect(got).toBe(a.length);
      expect(buf.subarray(0, got).equals(a)).toBe(true);
    } finally {
      closeSync(fd);
    }
    expect(inoOf(path)).not.toBe(ino);
    expect(readFileSync(path).equals(b)).toBe(true);
    expect(temps(s.folder)).toEqual([]);
  });
});
