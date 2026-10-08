// The render style (config `style`): `classic` (default) or `line`. It is a property of the server process, set once at
// startup, not of a tool call, so the tool definitions and the agent's context do not change. The mapping from the
// requested light or dark variant to the line-* themes happens in one place, when a job is handed to a worker.
// NOTE: render/* modules run inside worker threads under Node's type stripping: no enums, no parameter properties.
import { styledTheme, type RenderStyle, type ThemeName } from './theme.ts';

let current: RenderStyle = 'classic';

export const setRenderStyle = (s: RenderStyle): void => {
  current = s;
};
export const getRenderStyle = (): RenderStyle => current;

interface ThemedJob {
  kind: string;
  opts?: { theme?: ThemeName };
  payload?: unknown;
}

/** The job with its theme mapped to the configured style (a copy; the classic style returns the job itself). */
export function styleJob<T extends ThemedJob>(job: T): T {
  if (current !== 'line') return job;
  if (job.opts?.theme)
    return { ...job, opts: { ...job.opts, theme: styledTheme(job.opts.theme, current) } };
  const p = job.payload as { theme?: ThemeName } | undefined;
  if (p && typeof p === 'object' && p.theme)
    return { ...job, payload: { ...p, theme: styledTheme(p.theme, current) } };
  return job;
}
