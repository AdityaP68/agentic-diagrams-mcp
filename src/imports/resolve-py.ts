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
  private readonly roots: string[];
  private readonly pyDirs: Set<string>;
  private readonly topLevel = new Map<string, boolean>();
  private readonly absolute = new Map<string, { found: Found; root: string } | undefined>();

  constructor(
    private readonly fs: FsView,
    pyFiles: string[],
  ) {
    const roots = new Set<string>(['']);
    for (const f of pyFiles) {
      let d = dirOf(f);
      while (d !== '' && fs.hasFile(`${d}/__init__.py`)) d = dirOf(d);
      roots.add(d);
    }
    // shallow roots first, then by path: deterministic and matches how a repo root normally precedes src/
    this.roots = [...roots].sort((a, b) => a.length - b.length || cmp(a, b));
    this.pyDirs = dirsWithFiles(pyFiles);
  }

  /** Module `segments` below directory `base`: package, module file, or namespace directory. */
  private lookup(base: string, segments: string[]): Found | undefined {
    const path = joinRel(base, segments.join('/'));
    if (path === null || path === '') return undefined;
    if (this.fs.hasFile(`${path}/__init__.py`)) return { rel: `${path}/__init__.py`, pkgDir: path };
    if (this.fs.hasFile(`${path}.py`)) return { rel: `${path}.py` };
    if (this.pyDirs.has(path)) return { ns: path };
    return undefined;
  }

  /** Is `segments[0]` a top-level project module/package in some source root? */
  private hasTopLevel(first: string): boolean {
    let r = this.topLevel.get(first);
    if (r === undefined) {
      r = this.roots.some((root) => this.lookup(root, [first]) !== undefined);
      this.topLevel.set(first, r);
    }
    return r;
  }

  private findAbsolute(segments: string[]): { found: Found; root: string } | undefined {
    const key = segments.join('.');
    if (this.absolute.has(key)) return this.absolute.get(key);
    let hit: { found: Found; root: string } | undefined;
    for (const root of this.roots) {
      const found = this.lookup(root, segments);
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
    if (this.absolute.size < 100_000) this.absolute.set(key, hit);
    return hit;
  }

  private submodule(pkgDir: string, name: string): Found | undefined {
    if (name.includes('.')) return undefined;
    return this.lookup(pkgDir, [name]);
  }

  private externalOrMissing(spec: string): Resolution {
    const first = spec.split('.')[0]!;
    if (first !== '' && !STDLIB.has(first) && this.hasTopLevel(first))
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
    if (!hit) return [this.externalOrMissing(spec)];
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
