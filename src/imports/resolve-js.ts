// TypeScript / JavaScript import resolution against the discovered file set (no node_modules, no disk access
// beyond the FsView): relative paths with extension/index rules, tsconfig/jsconfig (extends, baseUrl, paths),
// package.json (local packages by name, exports/main/module/types, `imports`), Node built-ins.
// See docs/knowledge/engine-notes/m4.md for the exact rules and known limits.
import type { FsView } from './discover.ts';
import { baseOf, cmp, dirOf, extOf, joinRel } from './paths.ts';
import { isObj, parseJsonc } from './jsonc.ts';
import type { Resolution } from './reasons.ts';

const TS_EXTS = ['.ts', '.tsx', '.d.ts', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json'];
const JS_EXTS = ['.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.d.ts', '.json'];
/** `./a.js` written in TypeScript means `a.ts` (or `.tsx`, `.d.ts`) on disk. */
const JS_TO_TS: Record<string, string[]> = {
  '.js': ['.ts', '.tsx', '.d.ts'],
  '.jsx': ['.tsx', '.ts'],
  '.mjs': ['.mts', '.d.mts'],
  '.cjs': ['.cts', '.d.cts'],
};
const BUILD_DIRS = new Set(['dist', 'lib', 'build', 'out', 'esm', 'cjs']);
const MAX_PACKAGE_JSON = 5_000;
const MAX_EXTENDS_DEPTH = 8;

const BUILTINS = new Set(
  (
    'assert,async_hooks,buffer,child_process,cluster,console,constants,crypto,dgram,diagnostics_channel,dns,domain,' +
    'events,fs,http,http2,https,inspector,module,net,os,path,perf_hooks,process,punycode,querystring,readline,' +
    'repl,stream,string_decoder,sys,timers,tls,trace_events,tty,url,util,v8,vm,wasi,worker_threads,zlib'
  ).split(','),
);

interface PackageInfo {
  /** Directory of the package.json (relative, '' for the root). */
  dir: string;
  name?: string;
  json: Record<string, unknown>;
}

interface PathPattern {
  pattern: string;
  prefix: string;
  suffix: string;
  star: boolean;
  targets: string[];
}
interface TsConfig {
  /** baseUrl resolved relative to the root (undefined when not set). */
  baseUrl?: string;
  /** Directory paths targets are relative to. */
  pathsBase: string;
  paths: PathPattern[];
}

export function packageNameOf(spec: string): string {
  const parts = spec.split('/');
  return spec.startsWith('@') && parts.length > 1 ? `${parts[0]}/${parts[1]}` : parts[0]!;
}

const isRelative = (s: string): boolean =>
  s === '.' || s === '..' || s.startsWith('./') || s.startsWith('../');

/** Candidate strings from a package.json `exports`/`imports` target (conditions in priority order). */
function flattenTargets(v: unknown, depth = 0): string[] {
  if (typeof v === 'string') return [v];
  if (depth > 6) return [];
  if (Array.isArray(v)) return v.flatMap((x) => flattenTargets(x, depth + 1));
  if (!isObj(v)) return [];
  const order = ['types', 'import', 'module', 'require', 'node', 'default'];
  const keys = [...order.filter((k) => Object.hasOwn(v, k))];
  for (const k of Object.keys(v).sort(cmp))
    if (!k.startsWith('.') && !order.includes(k)) keys.push(k);
  return keys.flatMap((k) => flattenTargets(v[k], depth + 1));
}

export class JsResolver {
  private readonly packages: PackageInfo[] = [];
  private readonly byName = new Map<string, PackageInfo>();
  private readonly byDir = new Map<string, PackageInfo>();
  private readonly configCache = new Map<string, TsConfig | null>();
  private readonly dirConfig = new Map<string, TsConfig | null>();
  /** tsconfig `extends` that could not be followed (a package, or missing). */
  extendsUnresolved = 0;
  configFiles = 0;
  /** package.json files beyond the cap that were not read (reported as truncation). */
  packageJsonDropped = 0;

  constructor(
    private readonly fs: FsView,
    allFiles: string[],
  ) {
    const allPkg = allFiles.filter((f) => baseOf(f) === 'package.json');
    this.packageJsonDropped = Math.max(0, allPkg.length - MAX_PACKAGE_JSON);
    const pkgFiles = allPkg.slice(0, MAX_PACKAGE_JSON);
    for (const f of pkgFiles.sort((a, b) => a.length - b.length || cmp(a, b))) {
      const text = fs.readText(f, 256 * 1024);
      const json = text === undefined ? undefined : parseJsonc(text);
      if (!isObj(json)) continue;
      const info: PackageInfo = {
        dir: dirOf(f),
        json,
        ...(typeof json.name === 'string' ? { name: json.name } : {}),
      };
      this.packages.push(info);
      this.byDir.set(info.dir, info);
      if (info.name && !this.byName.has(info.name)) this.byName.set(info.name, info);
    }
  }

  get localPackages(): number {
    return this.byName.size;
  }

  // ---- files ---------------------------------------------------------------------------------

  private tryFile(rel: string): string | undefined {
    return this.fs.hasFile(rel) ? rel : undefined;
  }

  /** File, then extensions, then directory (package.json main, index). Returns the file's relative path. */
  private resolvePath(base: string, importerTs: boolean, depth = 0): string | undefined {
    const exts = importerTs ? TS_EXTS : JS_EXTS;
    const ext = extOf(base);
    const swap = Object.hasOwn(JS_TO_TS, ext) ? JS_TO_TS[ext]! : undefined;
    const stem = swap ? base.slice(0, base.length - ext.length) : '';
    if (swap && importerTs) {
      for (const e of swap) {
        const hit = this.tryFile(stem + e);
        if (hit) return hit;
      }
    }
    if (ext !== '') {
      const hit = this.tryFile(base);
      if (hit) return hit;
    }
    if (swap && !importerTs) {
      for (const e of swap) {
        const hit = this.tryFile(stem + e);
        if (hit) return hit;
      }
    }
    for (const e of exts) {
      const hit = this.tryFile(base + e);
      if (hit) return hit;
    }
    if (ext === '' && this.fs.hasFile(base)) return base;
    if (this.fs.hasDir(base)) {
      if (depth < 3) {
        const pkg = this.byDir.get(base);
        if (pkg) {
          for (const field of ['module', 'main', 'types', 'typings']) {
            const v = pkg.json[field];
            if (typeof v !== 'string') continue;
            const target = joinRel(base, v);
            const hit =
              target === null ? undefined : this.resolvePath(target, importerTs, depth + 1);
            if (hit) return hit;
          }
        }
      }
      for (const e of exts) {
        const hit = this.tryFile(`${base === '' ? '' : `${base}/`}index${e}`);
        if (hit) return hit;
      }
    }
    return undefined;
  }

  // ---- tsconfig ------------------------------------------------------------------------------

  private loadConfig(rel: string, depth: number, seen: Set<string>): TsConfig | null {
    const cached = this.configCache.get(rel);
    if (cached !== undefined) return cached;
    if (depth > MAX_EXTENDS_DEPTH || seen.has(rel)) return null;
    seen.add(rel);
    const text = this.fs.readText(rel, 256 * 1024);
    const json = text === undefined ? undefined : parseJsonc(text);
    if (!isObj(json)) {
      this.configCache.set(rel, null);
      return null;
    }
    this.configFiles++;
    const dir = dirOf(rel);
    let cfg: TsConfig = { pathsBase: dir, paths: [] };
    const ext = json.extends;
    const exts = typeof ext === 'string' ? [ext] : Array.isArray(ext) ? ext : [];
    for (const e of exts) {
      if (typeof e !== 'string') continue;
      let target: string | null = null;
      if (isRelative(e) || e.startsWith('/')) {
        const base = joinRel(dir, e);
        if (base !== null) {
          for (const cand of [base, `${base}.json`, `${base}/tsconfig.json`])
            if (this.fs.hasFile(cand)) {
              target = cand;
              break;
            }
        }
      }
      const parent = target === null ? null : this.loadConfig(target, depth + 1, seen);
      if (parent) {
        // later entries of an `extends` array override earlier ones field by field
        const baseUrl = parent.baseUrl ?? cfg.baseUrl;
        cfg = parent.paths.length
          ? { ...parent, ...(baseUrl !== undefined ? { baseUrl } : {}) }
          : { ...cfg, ...(baseUrl !== undefined ? { baseUrl } : {}) };
      } else this.extendsUnresolved++;
    }
    const co = isObj(json.compilerOptions) ? json.compilerOptions : {};
    if (typeof co.baseUrl === 'string') {
      const b = joinRel(dir, co.baseUrl);
      cfg = { ...cfg, ...(b !== null ? { baseUrl: b } : {}) };
      if (b === null) delete cfg.baseUrl;
    }
    if (isObj(co.paths)) {
      const paths: PathPattern[] = [];
      for (const key of Object.keys(co.paths).sort(cmp)) {
        const targets = co.paths[key];
        if (!Array.isArray(targets)) continue;
        const star = key.indexOf('*');
        paths.push({
          pattern: key,
          prefix: star < 0 ? key : key.slice(0, star),
          suffix: star < 0 ? '' : key.slice(star + 1),
          star: star >= 0,
          targets: targets.filter((t): t is string => typeof t === 'string'),
        });
      }
      cfg = { ...cfg, paths, pathsBase: dir };
    }
    this.configCache.set(rel, cfg);
    return cfg;
  }

  /** Nearest tsconfig.json / jsconfig.json at or above the importing file's directory. */
  private configFor(fromRel: string): TsConfig | null {
    const start = dirOf(fromRel);
    const chain: string[] = [];
    let dir = start;
    let found: TsConfig | null = null;
    for (;;) {
      const cached = this.dirConfig.get(dir);
      if (cached !== undefined) {
        found = cached;
        break;
      }
      chain.push(dir);
      const prefix = dir === '' ? '' : `${dir}/`;
      let cfg: TsConfig | null = null;
      for (const name of ['tsconfig.json', 'jsconfig.json']) {
        if (this.fs.hasFile(prefix + name)) {
          cfg = this.loadConfig(prefix + name, 0, new Set());
          break;
        }
      }
      if (cfg) {
        found = cfg;
        break;
      }
      if (dir === '') break;
      dir = dirOf(dir);
    }
    for (const d of chain) this.dirConfig.set(d, found);
    return found;
  }

  private viaPaths(
    cfg: TsConfig,
    spec: string,
    importerTs: boolean,
  ): { hit?: string; matched: boolean } {
    // an exact pattern wins; otherwise the wildcard pattern with the longest prefix (TypeScript's rule)
    let best: PathPattern | undefined;
    let bestLen = -1;
    for (const p of cfg.paths) {
      if (!p.star) {
        if (spec === p.pattern) {
          best = p;
          break;
        }
      } else if (
        spec.length >= p.prefix.length + p.suffix.length &&
        spec.startsWith(p.prefix) &&
        spec.endsWith(p.suffix) &&
        p.prefix.length > bestLen
      ) {
        best = p;
        bestLen = p.prefix.length;
      }
    }
    if (!best) return { matched: false };
    const captured = best.star
      ? spec.slice(best.prefix.length, spec.length - best.suffix.length)
      : '';
    const base = cfg.baseUrl ?? cfg.pathsBase;
    for (const t of best.targets) {
      const target = joinRel(base, best.star ? t.replace('*', () => captured) : t);
      if (target === null) continue;
      const hit = this.resolvePath(target, importerTs);
      if (hit) return { hit, matched: true };
    }
    return { matched: true };
  }

  // ---- packages ------------------------------------------------------------------------------

  private viaBuildDirMapping(pkgDir: string, rel: string, importerTs: boolean): string | undefined {
    const segs = rel.split('/');
    if (segs.length > 1 && BUILD_DIRS.has(segs[0]!)) {
      const mapped = joinRel(pkgDir, `src/${segs.slice(1).join('/')}`);
      if (mapped !== null) return this.resolvePath(mapped, importerTs);
    }
    return undefined;
  }

  private tryPackageTarget(
    pkg: PackageInfo,
    target: string,
    importerTs: boolean,
  ): string | undefined {
    if (!isRelative(target)) return undefined;
    const joined = joinRel(pkg.dir, target);
    if (joined === null) return undefined;
    const direct = this.resolvePath(joined, importerTs);
    if (direct) return direct;
    const inPkg = pkg.dir === '' ? joined : joined.slice(pkg.dir.length + 1);
    return this.viaBuildDirMapping(pkg.dir, inPkg, importerTs);
  }

  private resolveLocalPackage(
    pkg: PackageInfo,
    subpath: string,
    importerTs: boolean,
  ): string | undefined {
    const j = pkg.json;
    const exportsField = j.exports;
    const key = subpath === '' ? '.' : `./${subpath}`;
    const candidates: string[] = [];
    if (exportsField !== undefined) {
      if (isObj(exportsField) && Object.keys(exportsField).some((k) => k.startsWith('.'))) {
        if (Object.hasOwn(exportsField, key)) candidates.push(...flattenTargets(exportsField[key]));
        else
          for (const k of Object.keys(exportsField).sort(cmp)) {
            const star = k.indexOf('*');
            if (star < 0 || !k.startsWith('.')) continue;
            const pre = k.slice(0, star);
            const post = k.slice(star + 1);
            if (
              key.startsWith(pre) &&
              key.endsWith(post) &&
              key.length >= pre.length + post.length
            ) {
              const cap = key.slice(pre.length, key.length - post.length);
              candidates.push(
                ...flattenTargets(exportsField[k]).map((t) => t.replace('*', () => cap)),
              );
              break;
            }
          }
      } else if (subpath === '') candidates.push(...flattenTargets(exportsField));
    }
    if (subpath === '') {
      for (const f of ['module', 'main', 'source', 'types', 'typings'])
        if (typeof j[f] === 'string') candidates.push(j[f] as string);
    }
    for (const c of candidates) {
      const hit = this.tryPackageTarget(pkg, c.startsWith('.') ? c : `./${c}`, importerTs);
      if (hit) return hit;
    }
    // layouts without (usable) exports: the package directory itself, then its src directory
    for (const base of [subpath, `src/${subpath}`]) {
      const target = joinRel(pkg.dir, base);
      const hit = target === null ? undefined : this.resolvePath(target, importerTs);
      if (hit) return hit;
    }
    return undefined;
  }

  private nearestPackage(fromRel: string): PackageInfo | undefined {
    let dir = dirOf(fromRel);
    for (;;) {
      const p = this.byDir.get(dir);
      if (p) return p;
      if (dir === '') return undefined;
      dir = dirOf(dir);
    }
  }

  private viaPackageImports(from: string, spec: string, importerTs: boolean): Resolution {
    const pkg = this.nearestPackage(from);
    const imports = pkg && isObj(pkg.json.imports) ? pkg.json.imports : undefined;
    const notFound: Resolution = {
      kind: 'unresolved',
      code: 'package-imports-not-found',
      key: spec,
    };
    if (!pkg || !imports) return notFound;
    let targets: string[] = [];
    if (Object.hasOwn(imports, spec)) targets = flattenTargets(imports[spec]);
    else
      for (const k of Object.keys(imports).sort(cmp)) {
        const star = k.indexOf('*');
        if (star < 0) continue;
        const pre = k.slice(0, star);
        const post = k.slice(star + 1);
        if (
          spec.startsWith(pre) &&
          spec.endsWith(post) &&
          spec.length >= pre.length + post.length
        ) {
          const cap = spec.slice(pre.length, spec.length - post.length);
          targets = flattenTargets(imports[k]).map((t) => t.replace('*', () => cap));
          break;
        }
      }
    for (const t of targets) {
      if (isRelative(t)) {
        const hit = this.tryPackageTarget(pkg, t, importerTs);
        if (hit) return { kind: 'file', rel: hit };
      } else if (!t.startsWith('#')) return { kind: 'external', name: packageNameOf(t) };
    }
    return notFound;
  }

  // ---- entry point ---------------------------------------------------------------------------

  resolve(from: string, rawSpec: string, importerTs: boolean): Resolution {
    if (rawSpec === '') return { kind: 'unresolved', code: 'empty-specifier', key: 'empty' };
    if (rawSpec.includes('!')) return { kind: 'unresolved', code: 'loader-syntax', key: rawSpec };
    const rel = isRelative(rawSpec) || rawSpec.startsWith('/');
    const spec = rel ? (rawSpec.split(/[?#]/)[0] ?? rawSpec) : rawSpec;

    if (rawSpec.startsWith('node:')) return { kind: 'external', name: rawSpec, builtin: true };
    const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(spec);
    if (scheme && !isRelative(spec)) {
      const s = scheme[1]!.toLowerCase();
      if (s === 'npm' || s === 'jsr')
        return { kind: 'external', name: packageNameOf(spec.slice(scheme[0].length)) };
      return { kind: 'unresolved', code: 'url-import', key: spec };
    }
    if (spec.startsWith('/')) return { kind: 'unresolved', code: 'absolute-path', key: spec };

    if (isRelative(spec)) {
      const target = joinRel(dirOf(from), spec);
      if (target === null) return { kind: 'unresolved', code: 'outside-root', key: spec };
      const hit = this.resolvePath(target, importerTs);
      return hit
        ? { kind: 'file', rel: hit }
        : { kind: 'unresolved', code: 'relative-not-found', key: target === '' ? '.' : target };
    }
    if (spec.startsWith('#')) return this.viaPackageImports(from, spec, importerTs);

    // bare specifier: tsconfig paths, baseUrl, local package, then external
    let aliasMatched = false;
    const cfg = this.configFor(from);
    if (cfg) {
      const p = this.viaPaths(cfg, spec, importerTs);
      if (p.hit) return { kind: 'file', rel: p.hit };
      aliasMatched = p.matched;
      if (cfg.baseUrl !== undefined) {
        const target = joinRel(cfg.baseUrl, spec);
        const hit = target === null ? undefined : this.resolvePath(target, importerTs);
        if (hit) return { kind: 'file', rel: hit };
      }
    }
    const name = packageNameOf(spec);
    const pkg = this.byName.get(name);
    if (pkg) {
      const sub = spec.length > name.length ? spec.slice(name.length + 1) : '';
      const hit = this.resolveLocalPackage(pkg, sub, importerTs);
      return hit
        ? { kind: 'file', rel: hit }
        : { kind: 'unresolved', code: 'local-package-not-found', key: spec };
    }
    if (aliasMatched) return { kind: 'unresolved', code: 'alias-not-found', key: spec };
    if (BUILTINS.has(name)) return { kind: 'external', name: `node:${name}`, builtin: true };
    return { kind: 'external', name };
  }
}
