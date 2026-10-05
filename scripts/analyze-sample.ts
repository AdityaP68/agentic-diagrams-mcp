// Dev helper: analyze a directory and render it into ./diagram-out for visual inspection.
// Usage: npx tsx scripts/analyze-sample.ts [path] [tree|treemap|sunburst|none] [size|loc|count] [maxDepth]
import { loadConfig } from '../src/config.ts';
import { analyzeFilesystem } from '../src/fs/analyze.ts';
import { Sandbox } from '../src/sandbox.ts';

const [path = '.', render = 'tree', metric = 'size', depth = '10'] = process.argv.slice(2);
const config = loadConfig();
const r = await analyzeFilesystem(
  {
    path,
    maxDepth: Number(depth),
    metric: metric as 'size',
    loc: metric === 'loc',
    respectGitignore: true,
    annotate: true,
    render: render as 'tree',
    format: 'both',
    theme: 'light',
    preview: false,
  },
  new Sandbox({ ...config, maxFileBytes: config.limits.maxFileBytes }),
  config,
);
const { previewPng, ...rest } = r;
void previewPng;
console.log(JSON.stringify(rest, null, 1));
