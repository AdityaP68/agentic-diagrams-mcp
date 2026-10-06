// tree-sitter loader: initialised once per worker, grammars loaded lazily. Never passes a URL (the loader's
// fetch/XMLHttpRequest paths must stay unused; the network guard would block them anyway). Worker-safe.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import type { Language, Parser } from '@vscode/tree-sitter-wasm';
import type { Grammar } from './langs.ts';

interface TreeSitter {
  Parser: typeof Parser & { init(o: { wasmBinary: Uint8Array }): Promise<void> };
  Language: typeof Language;
}

const require = createRequire(import.meta.url);
let ts: TreeSitter | undefined;
let initPromise: Promise<void> | undefined;
let wasmDir: string | undefined;
const languages = new Map<Grammar, Promise<Language>>();
const parsers = new Map<Grammar, Parser>();

function dir(): string {
  wasmDir ??= join(dirname(require.resolve('@vscode/tree-sitter-wasm/package.json')), 'wasm');
  return wasmDir;
}

function init(): Promise<void> {
  initPromise ??= (async () => {
    ts = require('@vscode/tree-sitter-wasm') as TreeSitter;
    await ts.Parser.init({ wasmBinary: readFileSync(join(dir(), 'tree-sitter.wasm')) });
  })();
  return initPromise;
}

/** A parser configured for `grammar` (one instance per grammar per worker; parses are sequential). */
export async function parserFor(grammar: Grammar): Promise<Parser> {
  await init();
  const cached = parsers.get(grammar);
  if (cached) return cached;
  let lang = languages.get(grammar);
  if (!lang) {
    lang = ts!.Language.load(readFileSync(join(dir(), `tree-sitter-${grammar}.wasm`)));
    languages.set(grammar, lang);
  }
  const parser = new ts!.Parser();
  parser.setLanguage(await lang);
  parsers.set(grammar, parser);
  return parser;
}
