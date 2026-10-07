// analyze_filesystem: walk (read-only, sandboxed), summarize, optionally render. See docs/knowledge/spec.md.
import { createHash } from 'node:crypto';
import type { Config } from '../config.ts';
import { DiagramError } from '../errors.ts';
import {
  engineFingerprint,
  finishRender,
  type Format,
  type RenderedFile,
} from '../render/index.ts';
import { runInWorker, withRenderSlot } from '../render/pool.ts';
import type { ThemeName } from '../render/theme.ts';
import type { Sandbox } from '../sandbox.ts';
import type { FsKind } from './render/index.ts';
import { MAX_ROWS } from './render/tree.ts';
import {
  collapseBelow,
  languages,
  largest,
  limitNodes,
  type LangStat,
  type Metric,
} from './tree.ts';
import { walk, type FsNode, type Skipped } from './walk.ts';

export const MAX_DRAWN = 4_000;

export interface AnalyzeInput {
  path: string;
  maxDepth: number;
  collapseBelow?: number;
  metric: Metric;
  loc: boolean;
  respectGitignore: boolean;
  annotate: boolean;
  render: FsKind | 'none';
  format: Format;
  theme: ThemeName;
  name?: string;
  preview: boolean;
}

export interface AnalyzeResult {
  root: string;
  counts: { files: number; dirs: number; bytes: number; loc: number };
  skipped: Skipped;
  truncated: string[];
  languages: LangStat[];
  largest: { path: string; size: number; loc?: number }[];
  render: {
    kind: FsKind | 'none';
    files: RenderedFile[];
    drawn?: number;
    merged?: number;
    pngWidth?: number;
    pngHeight?: number;
    preview?: { width: number; height: number };
  };
  /** PNG bytes for the inline image block (not part of the structured result). */
  previewPng?: Uint8Array;
  durationMs: number;
}

export async function analyzeFilesystem(
  input: AnalyzeInput,
  sandbox: Sandbox,
  config: Config,
): Promise<AnalyzeResult> {
  const t0 = Date.now();
  const timeoutMs = config.limits.timeoutMs;
  const rootAbs = sandbox.resolveReadPath(input.path);
  if (!sandbox.isDirectory(rootAbs))
    throw new DiagramError('INVALID_INPUT', 'path is not a directory', {
      path: 'path',
      expected: 'a directory',
    });
  // validate output names before doing any work
  sandbox.resolveOutPath(
    `${input.name ? `${input.name}-` : ''}fs-${input.render}-000000000000.json`,
  );

  const walked = await walk(sandbox, rootAbs, {
    maxDepth: input.maxDepth,
    maxFiles: config.limits.maxFiles,
    maxFileBytes: config.limits.maxFileBytes,
    respectGitignore: input.respectGitignore,
    loc: input.loc || input.metric === 'loc',
    // with a render the walk gets a share of one budget measured from t0, so a truncated walk still renders
    timeoutMs: input.render === 'none' ? timeoutMs : Math.floor(timeoutMs * 0.6),
  });

  const summaryTree = walked.root;
  const tree: FsNode = input.collapseBelow
    ? collapseBelow(summaryTree, input.collapseBelow)
    : summaryTree;
  const base = {
    root: summaryTree.name,
    counts: walked.counts,
    skipped: walked.skipped,
    truncated: walked.truncated,
    languages: languages(summaryTree, input.metric),
    largest: largest(summaryTree, input.metric),
  };

  const doc = JSON.stringify({
    version: 1,
    root: tree,
    counts: walked.counts,
    skipped: walked.skipped,
    truncated: walked.truncated,
  });
  const hash = createHash('sha256')
    .update(
      JSON.stringify([
        engineFingerprint(),
        input.render,
        input.metric,
        input.annotate,
        input.theme,
        doc,
      ]),
    )
    .digest('hex')
    .slice(0, 12);
  const prefix = `${input.name ? `${input.name}-` : ''}fs-${input.render}-${hash}`;
  const names = { svg: `${prefix}.svg`, png: `${prefix}.png`, source: `${prefix}.json` };
  for (const n of Object.values(names)) sandbox.resolveOutPath(n);

  if (input.render === 'none') {
    const path = sandbox.writeOutFile(names.source, doc);
    return {
      ...base,
      render: { kind: 'none', files: [{ kind: 'source', path, bytes: Buffer.byteLength(doc) }] },
      durationMs: Date.now() - t0,
    };
  }

  try {
    const toDraw =
      input.render === 'tree'
        ? { root: prefixTree(tree, MAX_ROWS), merged: Math.max(0, countNodes(tree) - MAX_ROWS) }
        : limitNodes(tree, input.metric, MAX_DRAWN - 1); // the root is drawn too
    const remaining = timeoutMs - (Date.now() - t0);
    if (remaining <= 0)
      throw new DiagramError('TIMEOUT', `analysis exceeded ${timeoutMs} ms`, {
        expected: `<= ${timeoutMs} ms`,
      });
    const budgetEnd = t0 + timeoutMs;
    const fsKind = input.render; // narrowed here; the closure below would lose the narrowing
    const { svgRes, fin } = await withRenderSlot(budgetEnd, async () => {
      const svgRes = await runInWorker(
        {
          kind: 'fs',
          tree: toDraw.root,
          fsKind,
          opts: {
            theme: input.theme,
            metric: input.metric,
            annotate: input.annotate,
            extraHidden: toDraw.merged,
          },
        },
        remaining,
        t0 + timeoutMs,
      );
      const fin = await finishRender(
        {
          svg: svgRes.svg,
          sourceText: doc,
          names,
          format: input.format,
          preview: input.preview,
          timeoutMs,
          budgetEnd: t0 + timeoutMs,
        },
        sandbox,
      );
      return { svgRes, fin };
    });
    return {
      ...base,
      render: {
        kind: input.render,
        files: fin.files,
        drawn: svgRes.stats?.drawn,
        merged: toDraw.merged,
        ...(fin.pngWidth ? { pngWidth: fin.pngWidth, pngHeight: fin.pngHeight } : {}),
        ...(fin.preview
          ? { preview: { width: fin.preview.width, height: fin.preview.height } }
          : {}),
      },
      ...(fin.preview ? { previewPng: fin.preview.png } : {}),
      durationMs: Date.now() - t0,
    };
  } catch (e) {
    // A render that cannot finish in the remaining budget must not discard the analysis: keep the tree JSON.
    if (!(e instanceof DiagramError) || e.code !== 'TIMEOUT') throw e;
    const path = sandbox.writeOutFile(names.source, doc);
    return {
      ...base,
      truncated: [...new Set([...base.truncated, 'renderTimeout'])].sort(),
      render: {
        kind: input.render,
        files: [{ kind: 'source', path, bytes: Buffer.byteLength(doc) }],
      },
      durationMs: Date.now() - t0,
    };
  }
}

function countNodes(n: FsNode): number {
  let c = 1;
  for (const ch of n.children ?? []) c += countNodes(ch);
  return c;
}

/** First `max` nodes in depth-first order (the folder-tree view draws rows in that order); the rest are dropped. */
function prefixTree(root: FsNode, max: number): FsNode {
  let left = max;
  const rec = (n: FsNode): FsNode => {
    left--;
    if (!n.children) return n;
    const kids: FsNode[] = [];
    for (const c of n.children) {
      if (left <= 0) break;
      kids.push(rec(c));
    }
    return { ...n, children: kids };
  };
  return rec(root);
}
