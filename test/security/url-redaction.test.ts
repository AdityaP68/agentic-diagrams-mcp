// URL text that reaches ids, labels and attributes: userinfo, fragments, params and unknown query pairs never survive
// (audit finding F2). Only a short allowlist of harmless keys with plain short values is kept.
import { describe, expect, it } from 'vitest';
import { redactUrl } from '../../src/m7a/text.ts';

describe('redactUrl: query allowlist', () => {
  it.each([
    ['https://example.com/a?token=SECRET123', 'https://example.com/a?…'],
    ['https://example.com/a?sig=abc&key=def&auth=ghi', 'https://example.com/a?…'],
    ['https://example.com/a?X-Amz-Signature=deadbeef', 'https://example.com/a?…'],
    ['https://example.com/a?%74oken=SECRET123', 'https://example.com/a?…'],
    ['https://example.com/a?TOKEN=SECRET123', 'https://example.com/a?…'],
  ])('drops unknown keys: %s', (input, want) => {
    expect(redactUrl(input)).toBe(want);
  });

  it('keeps allowed keys with short plain values and marks what was dropped', () => {
    expect(redactUrl('git::https://github.com/x/y.git?ref=v1.2')).toBe(
      'git::https://github.com/x/y.git?ref=v1.2',
    );
    expect(redactUrl('https://example.com/spec?version=2&token=SECRET123')).toBe(
      'https://example.com/spec?version=2&…',
    );
    expect(redactUrl('https://example.com/spec?REF=main')).toBe(
      'https://example.com/spec?ref=main',
    );
  });

  it('drops an allowed key whose value is long, encoded or not plain', () => {
    const long = 'a'.repeat(65);
    expect(redactUrl(`https://example.com/a?ref=${long}`)).toBe('https://example.com/a?…');
    expect(redactUrl('https://example.com/a?ref=%53ECRET')).toBe('https://example.com/a?…');
    expect(redactUrl('https://example.com/a?version=a+b=c')).toBe('https://example.com/a?…');
  });

  it('handles repeated keys: each pair is judged on its own', () => {
    expect(redactUrl('https://example.com/a?ref=v1&ref=SECRET%20X')).toBe(
      'https://example.com/a?ref=v1&…',
    );
  });

  it('drops fragments and path params always', () => {
    expect(redactUrl('https://example.com/a#access_token=SECRET123')).toBe('https://example.com/a');
    expect(redactUrl('https://example.com/a;jsessionid=SECRET123')).toBe('https://example.com/a');
    expect(redactUrl('https://example.com/a?ref=v1#frag')).toBe('https://example.com/a?ref=v1');
  });

  it('keeps userinfo removal and ordinary paths', () => {
    expect(redactUrl('git::https://user:tok@github.com/x/y')).toBe('git::https://github.com/x/y');
    expect(redactUrl('https://example.com/a@b')).toBe('https://example.com/a@b');
    expect(redactUrl('https://example.com/v1/users/{id}')).toBe(
      'https://example.com/v1/users/{id}',
    );
    expect(redactUrl('#/components/schemas/Pet')).toBe('#/components/schemas/Pet');
    expect(redactUrl('./other.yaml#/Pet')).toBe('./other.yaml#/Pet');
  });

  it('replaces opaque signed-URL path segments, not normal long words', () => {
    expect(redactUrl('https://example.com/dl/Zk9x3Qp7Lm2Vb8Nc4Rt6Yh1Wd5Sa/file.zip')).toBe(
      'https://example.com/dl/…/file.zip',
    );
    expect(redactUrl('https://example.com/internationalizationconfiguration/x')).toBe(
      'https://example.com/internationalizationconfiguration/x',
    );
  });

  it('is idempotent', () => {
    const once = redactUrl('https://u:p@example.com/a?ref=v1&token=SECRET123#f');
    expect(redactUrl(once)).toBe(once);
  });
});
