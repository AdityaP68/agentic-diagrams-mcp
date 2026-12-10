// Which catalog ids are `supported`. One file per milestone; each milestone edits only its own file.
import { SUPPORTED_IDS as canvas } from './canvas.ts';
import { SUPPORTED_IDS as layerStack } from './layer-stack.ts';
import { SUPPORTED_IDS as lifecycle } from './lifecycle.ts';
import { SUPPORTED_IDS as m11 } from './m11.ts';
import { SUPPORTED_IDS as m3 } from './m3.ts';
import { SUPPORTED_IDS as m4 } from './m4.ts';
import { SUPPORTED_IDS as m5 } from './m5.ts';
import { SUPPORTED_IDS as m6 } from './m6.ts';
import { SUPPORTED_IDS as m7a } from './m7a.ts';
import { SUPPORTED_IDS as m7b } from './m7b.ts';
import { SUPPORTED_IDS as m8 } from './m8.ts';
import { SUPPORTED_IDS as m9 } from './m9.ts';
import { SUPPORTED_IDS as processKind } from './process.ts';

export const SUPPORTED: ReadonlySet<string> = new Set([
  ...m3,
  ...m4,
  ...m5,
  ...m6,
  ...m7a,
  ...m7b,
  ...m8,
  ...m9,
  ...m11,
  ...layerStack,
  ...lifecycle,
  ...canvas,
  ...processKind,
]);
