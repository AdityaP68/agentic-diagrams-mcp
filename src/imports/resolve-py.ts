// Python import resolution against the discovered file set. Source roots are the analyzed root plus every
// directory that is the first ancestor without an `__init__.py` above some module (so `src/` layouts work).
// Semantics follow grimp/import-linter: `import a.b.c` is an edge to a.b.c; `from m import n` is an edge to
// the submodule m.n when it exists and otherwise to m. Namespace packages (no `__init__.py`) are resolved but
// have no file to point at, so they produce no edge (counted by the caller).
import type { FsView } from './discover.ts';
import { dirsWithFiles } from './discover.ts';
import { cmp, dirOf, joinRel } from './paths.ts';
import type { Resolution } from './reasons.ts';
import type { RawImport } from '../parse/types.ts';

const STDLIB = new Set(
  (
    '__future__,abc,aifc,argparse,array,ast,asynchat,asyncio,asyncore,atexit,audioop,base64,bdb,binascii,bisect,' +
    'builtins,bz2,calendar,cgi,cgitb,chunk,cmath,cmd,code,codecs,codeop,collections,colorsys,compileall,' +
    'concurrent,configparser,contextlib,contextvars,copy,copyreg,cProfile,crypt,csv,ctypes,curses,dataclasses,' +
    'datetime,dbm,decimal,difflib,dis,distutils,doctest,email,encodings,ensurepip,enum,errno,faulthandler,' +
    'fcntl,filecmp,fileinput,fnmatch,fractions,ftplib,functools,gc,genericpath,getopt,getpass,gettext,glob,' +
    'graphlib,grp,gzip,hashlib,heapq,hmac,html,http,idlelib,imaplib,imghdr,imp,importlib,inspect,io,ipaddress,' +
    'itertools,json,keyword,lib2to3,linecache,locale,logging,lzma,mailbox,mailcap,marshal,math,mimetypes,mmap,' +
    'modulefinder,msilib,msvcrt,multiprocessing,netrc,nis,nntplib,ntpath,nturl2path,numbers,opcode,operator,' +
    'optparse,os,ossaudiodev,pathlib,pdb,pickle,pickletools,pipes,pkgutil,platform,plistlib,poplib,posix,' +
    'posixpath,pprint,profile,pstats,pty,pwd,py_compile,pyclbr,pydoc,pyexpat,queue,quopri,random,re,readline,' +
    'reprlib,resource,rlcompleter,runpy,sched,secrets,select,selectors,shelve,shlex,shutil,signal,site,smtpd,' +
    'smtplib,sndhdr,socket,socketserver,spwd,sqlite3,sre_compile,sre_constants,sre_parse,ssl,stat,statistics,' +
    'string,stringprep,struct,subprocess,sunau,symtable,sys,sysconfig,syslog,tabnanny,tarfile,telnetlib,' +
    'tempfile,termios,textwrap,this,threading,time,timeit,tkinter,token,tokenize,tomllib,trace,traceback,' +
    'tracemalloc,tty,turtle,turtledemo,types,typing,unicodedata,unittest,urllib,uu,uuid,venv,warnings,wave,' +
    'weakref,webbrowser,winreg,winsound,wsgiref,xdrlib,xml,xmlrpc,zipapp,zipfile,zipimport,zlib,zoneinfo,' +
    '_thread,_collections_abc'
  ).split(','),
);

type Found = { rel: string; pkgDir?: string } | { ns: string };

export class PyResolver {
  /** Import roots: '' (when the folder is not inside a package) and the parent of every top-most package. */
  private readonly roots: string[];
  /** Folders of plain scripts: siblings resolve as modules and packages, but a bare folder never captures a name. */
  private readonly scriptRoots: string[];
  private readonly scriptSet: Set<string>;
  private readonly pyDirs: Set<string>;
  private readonly topLevel = new Map<string, boolean>();
  private readonly absolute = new Map<string, { found: Found; root: string } | undefined>();

  /**
   * @param prefix package names from the import root down to the analyzed folder (see `pythonPackagePrefix`);
   *   when not empty the analyzed folder is a package, `import <prefix>.x` resolves inside it, and the folder's
   *   own children are not top-level names.
   */
  constructor(
    private readonly fs: FsView,
    pyFiles: string[],
    private readonly prefix: readonly string[] = [],
  ) {
    const roots = new Set<string>(prefix.length === 0 ? [''] : []);
    const scripts = new Set<string>();
    for (const f of pyFiles) {
      const own = dirOf(f);
      let d = own;
      while (d !== '' && fs.hasFile(`${d}/__init__.py`)) d = dirOf(d);
      if (d === '') {
        if (prefix.length === 0) roots.add('');
      } else if (d === own) scripts.add(d);
      else roots.add(d);
    }
    // shallow roots first, then by path: deterministic and matches how a repo root normally precedes src/
    const order = (a: string, b: string) => a.length - b.length || cmp(a, b);
    this.roots = [...roots].sort(order);
    this.scriptRoots = [...scripts].filter((d) => !roots.has(d)).sort(order);
    this.scriptSet = new Set(this.scriptRoots);
    this.pyDirs = dirsWithFiles(pyFiles);
  }

  /** Module `segments` below directory `base`: package, module file, or namespace directory. */
  private lookup(base: string, segments: string[], allowNs = true): Found | undefined {
    const path = joinRel(base, segments.join('/'));
    if (path === null || path === '') return undefined;
    if (this.fs.hasFile(`${path}/__init__.py`)) return { rel: `${path}/__init__.py`, pkgDir: path };
    if (this.fs.hasFile(`${path}.py`)) return { rel: `${path}.py` };
    if (allowNs && this.pyDirs.has(path)) return { ns: path };
    return undefined;
  }

  /** The part of an absolute import below the analyzed package, or undefined when it is not inside it. */
  private belowPrefix(segments: string[]): string[] | undefined {
    const p = this.prefix;
    if (p.length === 0 || segments.length < p.length) return undefined;
    for (let i = 0; i < p.length; i++) if (segments[i] !== p[i]) return undefined;
    return segments.slice(p.length);
  }

  /** Is `segments[0]` a top-level project module/package in some source root? */
  private hasTopLevel(first: string): boolean {
    let r = this.topLevel.get(first);
    if (r === undefined) {
      r =
        (this.prefix.length > 0 && first === this.prefix[0]) ||
        this.roots.some((root) => this.lookup(root, [first], false) !== undefined) ||
        this.scriptRoots.some((root) => this.lookup(root, [first], false) !== undefined);
      this.topLevel.set(first, r);
    }
    return r;
  }

  private findAbsolute(segments: string[]): { found: Found; root: string } | undefined {
    const key = segments.join('.');
    if (this.absolute.has(key)) return this.absolute.get(key);
    let hit: { found: Found; root: string } | undefined;
    const rest = this.belowPrefix(segments);
    if (rest !== undefined) {
      // inside the analyzed package: its own __init__.py (when present in the file set) or a module below it
      const found: Found | undefined =
        rest.length === 0
          ? this.fs.hasFile('__init__.py')
            ? { rel: '__init__.py', pkgDir: '' }
            : { ns: '' }
          : this.lookup('', rest);
      if (found) hit = { found, root: '' };
    }
    if (!hit) {
      const sources = [
        ...this.roots.map((root) => ({ root, ns: true })),
        ...this.scriptRoots.map((root) => ({ root, ns: false })),
      ];
      for (const { root, ns } of sources) {
        const found = this.lookup(root, segments, ns);
        if (!found) continue;
        // a stdlib name only resolves to a real module in the repo root or a conventional src root: a stray
        // `scripts/logging.py` or a top-level `email/` directory must not shadow the standard library
        if (
          STDLIB.has(segments[0]!) &&
          !('rel' in found && (root === '' || root === 'src' || root.endsWith('/src')))
        )
          continue;
        hit = { found, root };
        break;
      }
    }
    if (this.absolute.size < 100_000) this.absolute.set(key, hit);
    return hit;
  }

  /**
   * A plain script's own folder is on its import path: a folder without `__init__.py` next to it counts only when
   * the import reaches a module inside it (`import sub.mod`, `from sub import mod`), never as a bare name.
   */
  private ownFolder(fromRel: string, segments: string[], names: string[]): Found | undefined {
    const own = dirOf(fromRel);
    if (!this.scriptSet.has(own)) return undefined;
    const found = this.lookup(own, segments);
    if (!found || 'rel' in found) return found;
    if (segments.length > 1) return undefined;
    return names.some((n) => this.submodule(found.ns, n) !== undefined) ? found : undefined;
  }

  /** `from a import b` inside the analyzed package `a.b`: `b` is the analyzed package itself. */
  private analyzedPackage(segments: string[], names: string[]): Found | undefined {
    const p = this.prefix;
    if (p.length !== segments.length + 1 || names.length === 0) return undefined;
    for (let i = 0; i < segments.length; i++) if (segments[i] !== p[i]) return undefined;
    if (!names.every((n) => n === p[p.length - 1])) return undefined;
    return this.fs.hasFile('__init__.py') ? { rel: '__init__.py', pkgDir: '' } : { ns: '' };
  }

  private submodule(pkgDir: string, name: string): Found | undefined {
    if (name.includes('.')) return undefined;
    return this.lookup(pkgDir, [name]);
  }

  private externalOrMissing(spec: string): Resolution {
    const first = spec.split('.')[0]!;
    const inside = this.prefix.length === 0 || this.belowPrefix(spec.split('.')) !== undefined;
    if (first !== '' && !STDLIB.has(first) && inside && this.hasTopLevel(first))
      return { kind: 'unresolved', code: 'python-module-not-found', key: spec };
    return { kind: 'external', name: first, ...(STDLIB.has(first) ? { stdlib: true } : {}) };
  }

  private toResolution(f: Found): Resolution {
    return 'rel' in f ? { kind: 'file', rel: f.rel } : { kind: 'none', why: 'namespace-package' };
  }

  /** Resolve one import statement; `from m import a, b` can produce several targets. */
  resolve(fromRel: string, imp: RawImport): Resolution[] {
    const spec = imp.spec;
    if (spec === null)
      return [
        { kind: 'unresolved', code: 'non-literal-python-import', key: 'non-literal-python-import' },
      ];
    if (spec === '') return [{ kind: 'unresolved', code: 'empty-specifier', key: 'empty' }];

    const dots = /^\.*/.exec(spec)![0].length;
    const rest = spec.slice(dots);
    const names = imp.names ?? [];

    if (dots > 0) {
      if (imp.kind === 'dynamic')
        return [{ kind: 'unresolved', code: 'python-relative-dynamic', key: spec }];
      let base = dirOf(fromRel);
      for (let i = 1; i < dots; i++) {
        if (base === '') return [{ kind: 'unresolved', code: 'python-beyond-top', key: spec }];
        base = dirOf(base);
      }
      const segments = rest === '' ? [] : rest.split('.');
      let target: Found | undefined;
      if (segments.length === 0) {
        target = this.fs.hasFile(`${base === '' ? '' : `${base}/`}__init__.py`)
          ? { rel: `${base === '' ? '' : `${base}/`}__init__.py`, pkgDir: base }
          : { ns: base };
      } else target = this.lookup(base, segments);
      if (!target) {
        // `from . import x` style: the names may be modules even when the package itself is not found
        return [
          { kind: 'unresolved', code: 'python-relative-not-found', key: this.relKey(base, rest) },
        ];
      }
      return this.withNames(target, names, imp.wildcard === true);
    }

    const segments = spec.split('.');
    if (segments.some((s) => s === ''))
      return [{ kind: 'unresolved', code: 'empty-specifier', key: spec }];
    const hit = this.findAbsolute(segments);
    if (!hit) {
      const own = this.ownFolder(fromRel, segments, imp.kind === 'static' ? names : []);
      if (own)
        return this.withNames(own, imp.kind === 'static' ? names : [], imp.wildcard === true);
      const up = this.analyzedPackage(segments, imp.kind === 'static' ? names : []);
      if (up) return this.withNames(up, [], false);
      return [this.externalOrMissing(spec)];
    }
    return this.withNames(hit.found, imp.kind === 'static' ? names : [], imp.wildcard === true);
  }

  private relKey(base: string, rest: string): string {
    const p = joinRel(base, rest.split('.').join('/'));
    return p === null || p === '' ? rest || '.' : p;
  }

  /** Apply `from m import names`: submodules win over attributes. */
  private withNames(target: Found, names: string[], wildcard: boolean): Resolution[] {
    const pkgDir =
      'pkgDir' in target && target.pkgDir !== undefined
        ? target.pkgDir
        : 'ns' in target
          ? target.ns
          : undefined;
    const out: Resolution[] = [];
    const seen = new Set<string>();
    const push = (r: Resolution) => {
      const k =
        r.kind === 'file' ? `f:${r.rel}` : r.kind === 'none' ? `n:${r.why}` : JSON.stringify(r);
      if (seen.has(k)) return;
      seen.add(k);
      out.push(r);
    };
    let needSelf = wildcard || names.length === 0;
    if (pkgDir !== undefined && !wildcard) {
      for (const n of names) {
        const sub = this.submodule(pkgDir, n);
        if (sub) push(this.toResolution(sub));
        else needSelf = true;
      }
    } else if (names.length > 0) needSelf = true;
    if (needSelf) push(this.toResolution(target));
    return out;
  }
}
