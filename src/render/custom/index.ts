// Registry of custom renderers that run inside render workers (killable, time-boxed). Each milestone owns its file.
// A custom module exports run(payload): Promise<SvgResult>; it must be pure (no fs, no DiagramError import) and
// avoid enums/parameter properties: workers run under Node type stripping in tests.
import type { SvgResult } from '../jobs.ts';

export interface CustomModule {
  run(payload: unknown): Promise<SvgResult>;
}

export const CUSTOM = {
  canvas: () => import('./canvas.ts') as Promise<CustomModule>,
  m5: () => import('./m5.ts') as Promise<CustomModule>,
  m6: () => import('./m6.ts') as Promise<CustomModule>,
};
export type CustomName = keyof typeof CUSTOM;
