// The style registry: shape of the table, the strict StyleSpec schema, spec hashes, copies and determinism.
// Contract: docs/knowledge/spec/style-registry.md ("Module surface", "StyleSpec").
import { describe, expect, it } from 'vitest';
import { getStyle, resolveTokens, specHash, styleIds } from '../../src/render/styles/registry.ts';
import { StyleSpecSchema } from '../../src/render/styles/spec.ts';
import { canonical, cp, reverseKeys, sha256, type Json, VARIANTS } from '../helpers/styles.ts';

const BUILT_IN = ['classic', 'line'] as const;
const clone = (id: string): Json => structuredClone(getStyle(id));

/** Sets a dotted path on `spec.variants.<variant>`; numbers in the path index arrays. */
function setIn(spec: Json, variant: string, path: string, value: unknown): Json {
  const keys = path.split('.');
  let o = spec.variants[variant];
  for (const k of keys.slice(0, -1)) o = o[k];
  o[keys[keys.length - 1]!] = value;
  return spec;
}
const parses = (s: unknown) => StyleSpecSchema.safeParse(s).success;

describe('styleIds and getStyle', () => {
  it('lists exactly classic and line, sorted by code units', () => {
    expect(styleIds()).toEqual(['classic', 'line']);
    expect(styleIds()).toEqual([...styleIds()].sort());
  });
  it('looks styles up through a Map: prototype names and wrong case find nothing', () => {
    for (const id of [
      '__proto__',
      'constructor',
      'toString',
      'hasOwnProperty',
      'Classic',
      'LINE',
      'board',
      '',
      ' line',
    ])
      expect(getStyle(id), JSON.stringify(id)).toBeUndefined();
    for (const id of styleIds()) expect(getStyle(id)?.id).toBe(id);
  });
  it('twice gives deep-equal results; mutating a result never changes a later one', () => {
    expect(styleIds()).toEqual(styleIds());
    for (const id of styleIds()) expect(getStyle(id)).toEqual(getStyle(id));

    const ids = styleIds();
    try {
      ids.push('board');
      ids.length = 0;
    } catch {
      /* frozen: also fine */
    }
    expect(styleIds()).toEqual(['classic', 'line']);

    const before = structuredClone(getStyle('classic'));
    const s: Json = getStyle('classic');
    try {
      s.variants.light.colour.page = '#123456';
      s.variants.dark.fills.kind.push('#123456');
      s.id = 'changed';
      delete s.variants.light;
    } catch {
      /* frozen: also fine */
    }
    expect(getStyle('classic')).toEqual(before);
    expect(getStyle('changed')).toBeUndefined();
  });
});

describe('resolveTokens', () => {
  it('returns the variant of the style', () => {
    for (const id of BUILT_IN)
      for (const v of VARIANTS)
        expect(resolveTokens(id, v)).toEqual((getStyle(id) as Json).variants[v]);
  });
  it('throws for an unknown style id, including prototype names', () => {
    for (const id of ['nope', '__proto__', 'constructor', 'Classic', ''])
      expect(() => resolveTokens(id, 'light'), id).toThrow();
  });
  it('gives copies or frozen objects', () => {
    const before = structuredClone(resolveTokens('line', 'dark'));
    const t: Json = resolveTokens('line', 'dark');
    try {
      t.colour.page = '#abcdef';
      t.fills.kind.length = 0;
      t.shape.node = 'rect';
    } catch {
      /* frozen: also fine */
    }
    expect(resolveTokens('line', 'dark')).toEqual(before);
  });
});

describe('built-in styles', () => {
  it.each(BUILT_IN)('%s parses with StyleSpecSchema and has light and dark variants', (id) => {
    const r = StyleSpecSchema.safeParse(getStyle(id));
    expect(r.success, JSON.stringify(r.error?.issues?.slice(0, 3))).toBe(true);
    expect(Object.keys((getStyle(id) as Json).variants).sort()).toEqual(['dark', 'light']);
    expect(id).toMatch(/^[a-z][a-z0-9-]{0,31}$/);
  });
  it.each(VARIANTS)(
    'classic %s: rect nodes, solid groups, sharp corners, no grid, Graphviz by default',
    (v) => {
      const t: Json = resolveTokens('classic', v);
      expect(t.shape).toEqual({ node: 'rect' });
      expect([t.node.fill, t.arrow, t.group.title, t.tile.stroke]).toEqual([
        'solid',
        'filled',
        'inline',
        'page',
      ]);
      expect(t.radius.edgeCorner).toBe(0);
      expect(t.layout.grid).toBe(0);
      expect(t.layout.preferElk).toBe(false);
    },
  );
  it.each(VARIANTS)(
    'line %s: pill nodes, dotted groups, round corners, grid 4, ELK, mono, no tinted fill',
    (v) => {
      const t: Json = resolveTokens('line', v);
      expect(t.shape).toEqual({ node: 'pill' });
      expect([t.node.fill, t.arrow, t.group.title, t.tile.stroke]).toEqual([
        'outline',
        'open',
        'band',
        'outline',
      ]);
      expect(t.radius.edgeCorner).toBeGreaterThan(0);
      expect(t.layout.grid).toBe(4);
      expect(t.layout.preferElk).toBe(true);
      expect(t.type.node.family).toBe('mono');
      for (const f of t.fills.kind as string[])
        expect(f === t.colour.page || f.startsWith('tone:'), f).toBe(true);
      for (const f of t.fills.kind as string[])
        if (f.startsWith('tone:')) expect(Object.hasOwn(t.tones, f.slice(5)), f).toBe(true);
    },
  );
  it('every fill and kit entry is a lowercase #rrggbb or names a tone of the same variant', () => {
    for (const id of BUILT_IN)
      for (const v of VARIANTS) {
        const t: Json = resolveTokens(id, v);
        const fills = [...t.fills.kind, ...Object.values(t.kit)] as string[];
        for (const f of fills)
          expect(
            /^#[0-9a-f]{6}$/.test(f) ||
              (f.startsWith('tone:') && Object.hasOwn(t.tones, f.slice(5))),
            `${id} ${v} ${f}`,
          ).toBe(true);
      }
  });
});

describe('StyleSpecSchema is strict', () => {
  /** Paths of every plain object in a variant, for the unknown-key and missing-key sweeps. */
  const objectPaths = (o: Json, path: string[] = []): string[][] =>
    o !== null && typeof o === 'object' && !Array.isArray(o)
      ? [path, ...Object.keys(o).flatMap((k) => objectPaths(o[k], [...path, k]))]
      : [];
  const at = (root: Json, path: string[]) => path.reduce((a, k) => a[k], root);

  it.each(BUILT_IN)(
    '%s: an unknown key is rejected at the root, in a variant and in every nested object',
    (id) => {
      const base = clone(id);
      for (const path of objectPaths(base)) {
        const bad = structuredClone(base);
        at(bad, path).zz = '#ffffff';
        expect(parses(bad), `unknown key at ${path.join('.') || '(root)'}`).toBe(false);
      }
    },
  );

  it.each(BUILT_IN)(
    '%s: a missing key is rejected (no defaults), except the optional shapeBacked',
    (id) => {
      const base = clone(id);
      for (const path of objectPaths(base)) {
        // the keys of the tones map are names, not fields
        if (path.length === 3 && path[2] === 'tones') continue;
        for (const key of Object.keys(at(base, path))) {
          if (path.length === 0 && key === 'shapeBacked') continue;
          const bad = structuredClone(base);
          delete at(bad, path)[key];
          expect(parses(bad), `missing ${[...path, key].join('.')}`).toBe(false);
        }
      }
    },
  );

  it('rejects __proto__, constructor and prototype as keys, at the root and below', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      for (const where of [
        [],
        ['variants'],
        ['variants', 'light'],
        ['variants', 'light', 'colour'],
        ['variants', 'dark', 'kit'],
      ]) {
        const bad = clone('classic');
        Object.defineProperty(at(bad, where), key, {
          value: '#ffffff',
          enumerable: true,
          configurable: true,
          writable: true,
        });
        expect(parses(bad), `${key} at ${where.join('.') || '(root)'}`).toBe(false);
      }
    }
    expect(parses(JSON.parse('{"__proto__": {"id": "classic"}}'))).toBe(false);
  });

  it('rejects a third variant and a missing variant', () => {
    const three = clone('classic');
    three.variants.sepia = structuredClone(three.variants.light);
    expect(parses(three)).toBe(false);
    for (const v of VARIANTS) {
      const one = clone('classic');
      delete one.variants[v];
      expect(parses(one), `without ${v}`).toBe(false);
    }
  });

  it.each([
    ['id', 'Classic'],
    ['id', '1line'],
    ['id', '-line'],
    ['id', 'a_b'],
    ['id', ''],
    ['id', 'a'.repeat(33)],
    ['id', '__proto__'],
    ['id', 'line light'],
    ['id', 7],
  ])('rejects spec field %s = %j', (key, value) => {
    const bad = clone('classic');
    bad[key as string] = value;
    expect(parses(bad)).toBe(false);
  });
  it('accepts the id boundaries and both shapeBacked values; rejects a non-boolean', () => {
    for (const id of ['a', 'a'.repeat(32), 'a-1-b', 'x9'])
      expect(parses({ ...clone('classic'), id }), id).toBe(true);
    for (const shapeBacked of [true, false])
      expect(parses({ ...clone('classic'), shapeBacked })).toBe(true);
    for (const shapeBacked of ['yes', 1, null])
      expect(parses({ ...clone('classic'), shapeBacked })).toBe(false);
  });

  const BAD: [string, unknown][] = [
    // colours: #rrggbb lowercase only
    ['colour.page', '#fff'],
    ['colour.page', '#FFFFFF'],
    ['colour.page', '#ffffffff'],
    ['colour.page', '#gggggg'],
    ['colour.page', 'red'],
    ['colour.page', 'rgb(1, 2, 3)'],
    ['colour.page', 'hsl(0 0% 100%)'],
    ['colour.page', 'url(#paint)'],
    ['colour.page', 'tone:dots'],
    ['colour.page', ' #ffffff'],
    ['colour.page', 16777215],
    ['colour.page', null],
    ['colour.halo', 'transparent'],
    ['ramp', ['#fff', '#000000']],
    ['ramp', ['#ffffff']],
    ['ramp', ['#ffffff', '#000000', '#808080']],
    ['series.colours', []],
    ['series.colours', Array(33).fill('#ffffff')],
    ['series.colours', ['red']],
    ['series.repeat', 'loop'],
    // fills: 2..24 slots, tone references must exist
    ['fills.kind', ['#ffffff']],
    ['fills.kind', Array(25).fill('#ffffff')],
    ['fills.kind', ['#ffffff', 'tone:no-such-tone']],
    ['fills.kind', ['#ffffff', 'tone:']],
    ['fills.kind', ['#ffffff', 'url(#tone-dots)']],
    ['kit.hl', 'tone:no-such-tone'],
    ['kit.bar', 'url(#x)'],
    ['kit.bar', 'blue'],
    // type
    ['type.node.size', 7],
    ['type.node.size', 49],
    ['type.node.size', Number.NaN],
    ['type.node.size', Number.POSITIVE_INFINITY],
    ['type.node.size', Number.NEGATIVE_INFINITY],
    ['type.node.size', '14'],
    ['type.node.family', 'serif'],
    ['type.node.family', 'monospace'],
    ['type.node.family', 'Inter.ttf'],
    ['type.node.family', 'fonts/mono.woff2'],
    ['type.node.family', 'Sans'],
    ['type.node.weight', 'italic'],
    ['type.node.weight', 700],
    ['type.tick', { size: 12, family: 'sans' }],
    // stroke
    ['stroke.node', 0.4],
    ['stroke.node', 6.1],
    ['stroke.zone', Number.NaN],
    ['stroke.unresolvedDash', '5,3'],
    ['stroke.unresolvedDash', ''],
    ['stroke.unresolvedDash', '5 3 '],
    ['stroke.unresolvedDash', 'url(#x)'],
    ['stroke.unresolvedDash', '5  3'],
    // shape, radius, layout, halo and the single-value slots
    ['shape.node', 'circle'],
    ['shape.group', 'dashed'],
    ['shape.edgeCorner', 'bevel'],
    ['radius.node', 25],
    ['radius.zone', -1],
    ['radius.edgeCorner', Number.NaN],
    ['layout.grid', 2],
    ['layout.grid', 16],
    ['layout.groupPad', 65],
    ['layout.groupPad', -1],
    ['layout.pillPad', Number.POSITIVE_INFINITY],
    ['layout.preferElk', 'yes'],
    ['halo.opacity', 1.1],
    ['halo.opacity', -0.1],
    ['halo.opacity', Number.NaN],
    ['shadow', 'soft'],
    ['icon', 'lucide'],
    ['arrow', 'vee'],
    ['shape.group', 'solid'],
    ['shape.edgeCorner', 'sharp'],
  ];
  it.each(BAD)('rejects %s = %j (light and dark)', (path, value) => {
    for (const v of VARIANTS) {
      const bad = setIn(clone('classic'), v, path, value);
      expect(parses(bad), `${v} ${path}`).toBe(false);
    }
  });

  const GOOD: [string, unknown][] = [
    ['type.node.size', 8],
    ['type.node.size', 48],
    ['type.edgeLabel.size', 10.5],
    ['stroke.node', 0.5],
    ['stroke.zone', 6],
    ['stroke.unresolvedDash', '7'],
    ['stroke.unresolvedDash', '1 2 3'],
    ['radius.node', 0],
    ['radius.node', 24],
    ['layout.grid', 0],
    ['layout.grid', 4],
    ['layout.grid', 8],
    ['layout.groupPad', 0],
    ['layout.groupPad', 64],
    ['halo.opacity', 0],
    ['halo.opacity', 1],
    ['fills.kind', ['#ffffff', '#000000']],
    ['fills.kind', Array(24).fill('#ffffff')],
    ['series.colours', ['#ffffff']],
    ['series.colours', Array(32).fill('#ffffff')],
    ['series.repeat', 'shade'],
    ['type.node.family', 'mono'],
    ['type.node.weight', 'bold'],
  ];
  it.each(GOOD)('accepts the boundary %s = %j', (path, value) => {
    for (const v of VARIANTS) {
      const ok = setIn(clone('classic'), v, path, value);
      const r = StyleSpecSchema.safeParse(ok);
      expect(r.success, `${v} ${path}: ${JSON.stringify(r.error?.issues?.slice(0, 2))}`).toBe(true);
    }
  });

  describe('tones', () => {
    const tone = (over: Record<string, unknown> = {}) => ({
      mark: 'dots',
      colour: 'ink',
      opacity: 0.3,
      size: 6,
      rotate: 45,
      ...over,
    });
    const withTones = (tones: Record<string, unknown>, fill?: string, variant = 'light') => {
      const s = clone('classic');
      s.variants[variant].tones = tones;
      if (fill) s.variants[variant].fills.kind[1] = fill;
      return s;
    };

    it('accepts a tone and a fill or kit entry that names it', () => {
      expect(parses(withTones({ dots: tone() }, 'tone:dots'))).toBe(true);
      const s = withTones({ 'accent-hatch': tone({ mark: 'hatch', colour: 'accent' }) });
      s.variants.light.kit.bar = 'tone:accent-hatch';
      expect(parses(s)).toBe(true);
    });
    it('accepts every mark and colour, and the numeric boundaries', () => {
      for (const mark of ['dots', 'hatch', 'cross', 'dense'])
        expect(parses(withTones({ a: tone({ mark }) })), mark).toBe(true);
      for (const colour of ['ink', 'accent'])
        expect(parses(withTones({ a: tone({ colour }) })), colour).toBe(true);
      for (const over of [
        { opacity: 0 },
        { opacity: 1 },
        { size: 2 },
        { size: 16 },
        { rotate: 0 },
        { rotate: 180 },
      ])
        expect(parses(withTones({ a: tone(over) })), JSON.stringify(over)).toBe(true);
    });
    it.each([
      [{ mark: 'wave' }],
      [{ colour: 'red' }],
      [{ colour: '#000000' }],
      [{ opacity: 1.01 }],
      [{ opacity: -0.01 }],
      [{ opacity: Number.NaN }],
      [{ size: 1 }],
      [{ size: 17 }],
      [{ rotate: -1 }],
      [{ rotate: 181 }],
      [{ rotate: Number.POSITIVE_INFINITY }],
      [{ extra: 1 }],
    ])('rejects a tone with %j', (over) => {
      expect(parses(withTones({ a: tone(over) }))).toBe(false);
    });
    it('rejects a tone without a field', () => {
      for (const k of ['mark', 'colour', 'opacity', 'size', 'rotate']) {
        const t: Json = tone();
        delete t[k];
        expect(parses(withTones({ a: t })), k).toBe(false);
      }
    });
    it('rejects bad tone names and more than 12 tones; accepts exactly 12', () => {
      for (const name of [
        'Dots',
        '1dots',
        'dots1',
        'dot_s',
        '-dots',
        'a'.repeat(25),
        '',
        'has space',
      ])
        expect(parses(withTones({ [name]: tone() })), JSON.stringify(name)).toBe(false);
      for (const name of ['a', 'a-b', 'a'.repeat(24)])
        expect(parses(withTones({ [name]: tone() })), name).toBe(true);
      const many = (n: number) =>
        Object.fromEntries(
          Array.from({ length: n }, (_, i) => [
            `t${'abcdefghijklmnop'[i]}`.replace('t', 'tone-'),
            tone(),
          ]),
        );
      expect(parses(withTones(many(12)))).toBe(true);
      expect(parses(withTones(many(13)))).toBe(false);
    });
    it('a tone reference must name a tone of the same variant', () => {
      const s = withTones({ dots: tone() }, 'tone:dots', 'light');
      s.variants.dark.fills.kind[1] = 'tone:dots'; // dark has no tones
      expect(parses(s)).toBe(false);
      expect(parses(withTones({ dots: tone() }, 'tone:Dots'))).toBe(false);
      expect(parses(withTones({ dots: tone() }, 'tone:dots2'))).toBe(false);
    });
  });
});

describe('specHash', () => {
  it('is 64 lowercase hex and equals sha256 of canonical JSON with keys sorted by code units', () => {
    for (const id of styleIds()) {
      const spec = getStyle(id) as Json;
      expect(specHash(spec)).toMatch(/^[0-9a-f]{64}$/);
      expect(specHash(spec)).toBe(sha256(canonical(spec)));
      expect(specHash(spec)).toBe(specHash(spec));
    }
  });
  it('the two built-ins differ', () => {
    expect(specHash(getStyle('classic') as Json)).not.toBe(specHash(getStyle('line') as Json));
  });
  it('does not depend on key order', () => {
    for (const id of styleIds()) {
      const spec = clone(id);
      expect(specHash(reverseKeys(spec))).toBe(specHash(spec));
    }
  });
  it('any token change changes it (every leaf of classic, one at a time)', () => {
    const base = clone('classic');
    const baseHash = specHash(base);
    const seen = new Set<string>([baseHash]);
    const walk = (o: Json, path: (string | number)[]) => {
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (v !== null && typeof v === 'object') walk(v, [...path, k]);
        else {
          const bad = structuredClone(base);
          let t = bad;
          for (const p of path) t = t[p];
          t[k] = typeof v === 'number' ? v + 1 : typeof v === 'boolean' ? !v : `${v}x`;
          const h = specHash(bad);
          expect(h, [...path, k].join('.')).not.toBe(baseHash);
          seen.add(h);
        }
      }
    };
    walk(base, []);
    expect(seen.size).toBeGreaterThan(100); // every change gave its own hash as well
  });
  it('depends on the id and on shapeBacked', () => {
    const base = clone('classic');
    expect(specHash({ ...base, id: 'other' })).not.toBe(specHash(base));
    expect(specHash({ ...base, shapeBacked: true })).not.toBe(specHash(base));
  });
  it('hashes text by its code units: a hostile id cannot make two different specs equal', () => {
    const a = specHash({ ...clone('classic'), id: `x${cp(0x202e)}` });
    const b = specHash({ ...clone('classic'), id: 'x' });
    expect(a).not.toBe(b);
  });
});
