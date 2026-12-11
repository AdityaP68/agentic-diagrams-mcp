// Config: diagram-mcp.config.json (optional) + DIAGRAM_MCP_* env overrides. Env wins over file.
import { lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { delimiter, dirname, resolve } from 'node:path';
import { z } from 'zod';
import { DiagramError, invalidInput } from './errors.ts';
import { DEFAULT_STYLE_ID, styleIds } from './render/styles/registry.ts';
import { inside, realPrefix } from './sandbox.ts';

const MAX_CONFIG_BYTES = 64 * 1024;

/** The accepted `style` values: exactly the ids of the style registry. */
const StyleId = z.enum(styleIds() as [string, ...string[]]);

const LimitsSchema = z
  .object({
    maxNodes: z.number().int().positive().max(50_000).default(2_000),
    maxEdges: z.number().int().positive().max(200_000).default(20_000),
    maxFiles: z.number().int().positive().max(1_000_000).default(100_000),
    maxFileBytes: z.number().int().positive().max(50_000_000).default(2_000_000),
    timeoutMs: z.number().int().positive().max(600_000).default(30_000),
  })
  .default({
    maxNodes: 2_000,
    maxEdges: 20_000,
    maxFiles: 100_000,
    maxFileBytes: 2_000_000,
    timeoutMs: 30_000,
  });

/** A config file found in the working directory may lower limits only down to these floors (1 node or 1 ms would turn every call into a cut or a timeout). */
const UNTRUSTED_FLOORS = {
  maxNodes: 50,
  maxEdges: 50,
  maxFiles: 100,
  maxFileBytes: 10_000,
  timeoutMs: 1_000,
} as const;

/** The PNG scale: 1 (default) or 2 (the full PNG at twice the pixels; the preview never changes). */
const PngScale = z.union([z.literal(1), z.literal(2)]);
const PNG_SCALE_ENV = /^[12]$/;
const PNG_SCALE_WARNING =
  'pngScale 2 from a config file in the working directory is ignored; name the file with DIAGRAM_MCP_CONFIG or set DIAGRAM_MCP_PNG_SCALE';

const FileConfigSchema = z.strictObject({
  readRoots: z.array(z.string().min(1)).min(1).max(32).optional(),
  outDir: z.string().min(1).optional(),
  outLayout: z.enum(['daily', 'flat']).optional(),
  style: StyleId.optional(),
  pngScale: PngScale.optional(),
  limits: LimitsSchema.optional(),
});

export interface Config {
  /** Absolute, symlink-resolved directories analyzers may read. */
  readRoots: string[];
  /** Absolute directory renderers may write to (created on first write). */
  outDir: string;
  /** `daily`: files go to a folder per date inside outDir, with an index.jsonl; `flat`: the v1 layout, no record. */
  outLayout?: 'daily' | 'flat';
  /** A style id of the registry (`classic` by default; `line` is the monochrome line-art style). */
  style?: string;
  /** The full PNG's pixels per SVG unit: 1 (default; also when absent) or 2. loadConfig always sets it. */
  pngScale?: 1 | 2;
  limits: z.infer<typeof LimitsSchema>;
  /**
   * Set when the roots came from a config file found in the working directory: secret paths are judged from this
   * directory too, so narrowing a root into `.ssh` does not remove the `.ssh` segment from the check.
   */
  secretAnchor?: string;
  /** Lines the server prints once at start (for example: limits were lowered by a config file found in the working directory). */
  warnings?: string[];
}

export interface LoadOptions {
  cwd?: string;
  env?: Record<string, string | undefined>;
}

/** Resolve a root to an absolute real path; refuse the filesystem root and non-directories. */
function realDir(p: string, label: string): string {
  let real: string;
  try {
    real = realpathSync.native(p);
  } catch {
    throw new DiagramError('INVALID_INPUT', `${label} does not exist: ${p}`, {
      path: label,
      hint: 'create it or fix the config',
    });
  }
  if (!statSync(real).isDirectory())
    throw new DiagramError('INVALID_INPUT', `${label} is not a directory: ${p}`, { path: label });
  if (dirname(real) === real)
    throw new DiagramError('INVALID_INPUT', `${label} must not be the filesystem root`, {
      path: label,
    });
  return real;
}

/**
 * Trust model: a config file the user named (DIAGRAM_MCP_CONFIG) or env vars are trusted. A file that merely
 * sits in the working directory may come from an untrusted repo, so its readRoots/outDir must stay inside
 * the directory that contains it (it can narrow, never widen).
 */
export function loadConfig(opts: LoadOptions = {}): Config {
  const cwd = opts.cwd ?? process.cwd();
  const env = opts.env ?? process.env;

  const explicit = env.DIAGRAM_MCP_CONFIG;
  const filePath = resolve(cwd, explicit ?? 'diagram-mcp.config.json');
  let file: z.infer<typeof FileConfigSchema> = {};
  let baseDir = cwd;
  let text: string | undefined;
  let st;
  try {
    st = lstatSync(filePath);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT' || explicit)
      throw new DiagramError('NOT_FOUND', 'config file not found or unreadable', {
        path: filePath,
      });
  }
  if (st) {
    if (!st.isFile())
      throw new DiagramError('INVALID_INPUT', 'config path is not a regular file', {
        path: filePath,
      });
    if (st.size > MAX_CONFIG_BYTES)
      throw new DiagramError('LIMIT_EXCEEDED', `config file larger than ${MAX_CONFIG_BYTES} bytes`);
    try {
      text = readFileSync(filePath, 'utf8');
    } catch {
      throw new DiagramError('NOT_FOUND', 'config file not found or unreadable', {
        path: filePath,
      });
    }
  }
  if (text !== undefined) {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new DiagramError('INVALID_INPUT', 'config file is not valid JSON', { path: filePath });
    }
    const parsed = FileConfigSchema.safeParse(json);
    if (!parsed.success) throw invalidInput(parsed.error, json, 'config file', FileConfigSchema);
    file = parsed.data;
    baseDir = dirname(filePath);
  }
  const fileIsTrusted = !text || !!explicit;
  const containment = !fileIsTrusted ? realpathSync.native(baseDir) : undefined;

  const envRoots = env.DIAGRAM_MCP_READ_ROOTS?.split(delimiter).filter(Boolean);
  const fromEnvRoots = !!envRoots?.length;
  const roots = fromEnvRoots
    ? envRoots.map((r) => resolve(cwd, r))
    : (file.readRoots ?? ['.']).map((r) => resolve(baseDir, r));
  const readRoots = [...new Set(roots.map((r, i) => realDir(r, `readRoots[${i}]`)))];
  if (containment && !fromEnvRoots) {
    readRoots.forEach((r, i) => {
      if (!inside(containment, r))
        throw new DiagramError(
          'INVALID_INPUT',
          `readRoots[${i}] must stay inside the config file's directory`,
          {
            path: `readRoots[${i}]`,
            hint: 'a config file found in the working directory cannot widen access; name it with DIAGRAM_MCP_CONFIG or use DIAGRAM_MCP_READ_ROOTS',
          },
        );
    });
  }

  const fromEnvOut = !!env.DIAGRAM_MCP_OUT_DIR;
  const outAbs = resolve(
    fromEnvOut ? cwd : baseDir,
    env.DIAGRAM_MCP_OUT_DIR ?? file.outDir ?? 'diagram-out',
  );
  try {
    if (lstatSync(outAbs).isSymbolicLink())
      throw new DiagramError('INVALID_INPUT', 'outDir must not be a symlink', { path: 'outDir' });
  } catch (e) {
    if (e instanceof DiagramError) throw e;
  }
  const outDir = realPrefix(outAbs);
  if (containment && !fromEnvOut && !inside(containment, outDir))
    throw new DiagramError('INVALID_INPUT', "outDir must stay inside the config file's directory", {
      path: 'outDir',
      hint: 'a config file found in the working directory cannot redirect output; use DIAGRAM_MCP_OUT_DIR',
    });
  if (containment === undefined && !text && !fromEnvOut) {
    // default ./diagram-out under cwd: still must not escape cwd via a symlinked ancestor
    if (!inside(realpathSync.native(cwd), outDir))
      throw new DiagramError(
        'INVALID_INPUT',
        'default outDir resolves outside the working directory',
        { path: 'outDir' },
      );
  }

  const limits = LimitsSchema.parse(file.limits ?? {});
  const warnings: string[] = [];
  if (!fileIsTrusted) {
    // A config file found in the working directory is part of the analyzed repo: it may lower limits, never raise them.
    const defaults = LimitsSchema.parse({});
    let lowered = false;
    for (const k of Object.keys(defaults) as (keyof typeof defaults)[]) {
      if (limits[k] < UNTRUSTED_FLOORS[k])
        throw new DiagramError(
          'INVALID_INPUT',
          `limits.${k} is below the floor for a config file found in the working directory`,
          {
            path: `limits.${k}`,
            expected: `>= ${UNTRUSTED_FLOORS[k]}`,
            hint: 'name the file with DIAGRAM_MCP_CONFIG to set lower values',
          },
        );
      if (limits[k] > defaults[k]) limits[k] = defaults[k];
      else if (limits[k] < defaults[k]) lowered = true;
    }
    if (lowered)
      warnings.push(
        'limits lowered by a config file in the working directory (it can lower limits but never raise them)',
      );
  }
  if (env.DIAGRAM_MCP_TIMEOUT_MS) {
    const raw = env.DIAGRAM_MCP_TIMEOUT_MS;
    const t = /^\d{1,9}$/.test(raw) ? Number(raw) : NaN;
    const p = LimitsSchema.unwrap().shape.timeoutMs.safeParse(t);
    if (!p.success) throw invalidInput(p.error, raw, 'DIAGRAM_MCP_TIMEOUT_MS');
    limits.timeoutMs = p.data;
  }

  const rawLayout = env.DIAGRAM_MCP_OUT_LAYOUT || file.outLayout || 'daily';
  const layout = z.enum(['daily', 'flat']).safeParse(rawLayout);
  if (!layout.success) throw invalidInput(layout.error, rawLayout, 'DIAGRAM_MCP_OUT_LAYOUT');

  const rawStyle = env.DIAGRAM_MCP_STYLE || file.style || DEFAULT_STYLE_ID;
  const style = StyleId.safeParse(rawStyle);
  if (!style.success) throw invalidInput(style.error, rawStyle, 'DIAGRAM_MCP_STYLE');

  // env wins; empty = unset. A config file found in the working directory cannot raise the scale (4x the pixels)
  let pngScale: 1 | 2 = 1;
  const rawScale = env.DIAGRAM_MCP_PNG_SCALE;
  if (rawScale) {
    const p = PngScale.safeParse(PNG_SCALE_ENV.test(rawScale) ? Number(rawScale) : NaN);
    if (!p.success)
      throw invalidInput(
        p.error,
        Array.from(rawScale).slice(0, 40).join(''),
        'DIAGRAM_MCP_PNG_SCALE',
      );
    pngScale = p.data;
  } else if (file.pngScale === 2 && !fileIsTrusted) warnings.push(PNG_SCALE_WARNING);
  else if (file.pngScale !== undefined) pngScale = file.pngScale;

  return {
    readRoots,
    outDir,
    outLayout: layout.data,
    style: style.data,
    pngScale,
    limits,
    secretAnchor: containment,
    warnings,
  };
}
