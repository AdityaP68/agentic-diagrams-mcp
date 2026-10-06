// Ids and labels for symbol graphs: escaped (no control or bidi characters), bounded, and made unique.
import { createHash } from 'node:crypto';
import { cleanText } from '../imports/safe.ts';

export const MAX_ID = 500;

/** An id of at most MAX_ID characters: longer ones keep a prefix and get a hash suffix (unique by construction). */
export function fitId(id: string): string {
  if (id.length <= MAX_ID) return id;
  const h = createHash('sha256').update(id).digest('hex').slice(0, 8);
  return `${id.slice(0, MAX_ID - 9)}~${h}`;
}

/** Text from analyzed files that reaches an id or label. */
export const text = (s: string, max = 200): string => cleanText(s, max);
