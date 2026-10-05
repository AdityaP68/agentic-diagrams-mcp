// Which catalog ids are `supported`. One file per milestone; each milestone edits only its own file.
import { SUPPORTED_IDS as m3 } from './m3.ts';
import { SUPPORTED_IDS as m5 } from './m5.ts';
import { SUPPORTED_IDS as m6 } from './m6.ts';
import { SUPPORTED_IDS as m8 } from './m8.ts';

export const SUPPORTED: ReadonlySet<string> = new Set([...m3, ...m5, ...m6, ...m8]);
