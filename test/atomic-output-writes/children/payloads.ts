// Payloads shared by the race tests and their writer child processes (no vitest import: children load this file).
import { createHash } from 'node:crypto';

/** C1: alternating payloads of different sizes, so a prefix or a mix of the two is always detectable. */
export const raceA = (): Buffer => Buffer.alloc(2_000_000, 0x41);
export const raceB = (): Buffer => Buffer.alloc(3_000_000, 0x42);

/** C2: one SVG text and one PNG-sized buffer published together by two identical writers. */
export const sameSvg = (): string =>
  `<svg xmlns="http://www.w3.org/2000/svg">${'<g/>'.repeat(50_000)}</svg>`;
export const samePng = (): Buffer => Buffer.alloc(2_000_000, 0x50);

/** The fixed day every test uses (local time), so the daily layout writes into `2026-11-07`. */
export const fixedNow = (): Date => new Date(2026, 10, 7, 12, 0, 0);
export const FIXED_DAY = '2026-11-07';

export const sha256 = (data: string | Uint8Array): string =>
  createHash('sha256').update(data).digest('hex');
