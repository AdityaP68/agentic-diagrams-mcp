// The render style (config `style`, an id of the style registry; `classic` by default). It is a property of the server process, set once at
// startup, not of a tool call, so the tool definitions and the agent's context do not change. The mapping from the
// requested light or dark variant to the line-* themes happens in one place, when a job is handed to a worker.
// NOTE: render/* modules run inside worker threads under Node's type stripping: no enums, no parameter properties.
import { styledTheme, type RenderStyle, type ThemeName } from './theme.ts';
import { DEFAULT_STYLE_ID, getStyle } from './styles/registry.ts';

let current: RenderStyle = DEFAULT_STYLE_ID;

/** Sets the style of the process; an id the registry does not know throws (the style is left as it was). */
export const setRenderStyle = (s: RenderStyle): void => {
  if (getStyle(s) === undefined)
    throw new Error(`unknown style: ${JSON.stringify(s.slice(0, 40))}`);
  current = s;
};
export const getRenderStyle = (): RenderStyle => current;

interface ThemedJob {
  kind: string;
  opts?: { theme?: ThemeName };
  payload?: unknown;
}

/** The job with its theme mapped to the configured style (a copy; the default style returns the job itself). */
export function styleJob<T extends ThemedJob>(job: T): T {
  if (current === DEFAULT_STYLE_ID) return job;
  if (job.opts?.theme)
    return { ...job, opts: { ...job.opts, theme: styledTheme(job.opts.theme, current) } };
  const p = job.payload as { theme?: ThemeName } | undefined;
  if (p && typeof p === 'object' && p.theme)
    return { ...job, payload: { ...p, theme: styledTheme(p.theme, current) } };
  return job;
}
