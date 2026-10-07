// Helper for tools that render with a custom (pure SVG) renderer: worker job, then PNG + validated writes.
import { createHash } from 'node:crypto';
import { engineFingerprint, finishRender, type Finished, type Format } from './index.ts';
import type { CustomName } from './custom/index.ts';
import { runInWorker, withRenderSlot } from './pool.ts';
import type { Sandbox } from '../sandbox.ts';

export interface CustomRenderArgs {
  name: CustomName;
  payload: unknown;
  /** File-name stem, e.g. "ds-bst"; the content hash is appended. */
  stem: string;
  /** Everything that determines the output (kept small and canonical); hashed with the engine fingerprint. */
  hashParts: unknown[];
  /** Saved next to the render (the diagram's source description), as JSON text. */
  sourceText: string;
  format: Format;
  preview: boolean;
  timeoutMs: number;
}

export interface CustomRendered extends Finished {
  stats?: { drawn: number; width: number; height: number };
}

export async function renderCustom(a: CustomRenderArgs, sandbox: Sandbox): Promise<CustomRendered> {
  const t0 = Date.now();
  const hash = createHash('sha256')
    .update(JSON.stringify([engineFingerprint(), a.name, a.hashParts]))
    .digest('hex')
    .slice(0, 12);
  const base = `${a.stem}-${hash}`;
  const names = { svg: `${base}.svg`, png: `${base}.png`, source: `${base}.json` };
  for (const n of Object.values(names)) sandbox.resolveOutPath(n);
  const budgetEnd = t0 + a.timeoutMs;
  const { svgRes, fin } = await withRenderSlot(budgetEnd, async () => {
    const svgRes = await runInWorker(
      { kind: 'custom', name: a.name, payload: a.payload },
      a.timeoutMs,
      budgetEnd,
    );
    const fin = await finishRender(
      {
        svg: svgRes.svg,
        sourceText: a.sourceText,
        names,
        format: a.format,
        preview: a.preview,
        timeoutMs: a.timeoutMs,
        budgetEnd,
      },
      sandbox,
    );
    return { svgRes, fin };
  });
  return { ...fin, stats: svgRes.stats };
}
