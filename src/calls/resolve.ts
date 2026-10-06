// Static, name-based call resolution (docs/knowledge/spec/analyze_calls.md). No type inference: a call
// resolves only through a declaration in scope, `this`/`self`/`super`, an import binding the M4 resolvers map to a
// file, or an explicit type annotation (or `new T()`) on the receiver. Everything else gets exactly one reason code.
import { receiverType } from '../parse/symbols.ts';
import type { SymCall, SymFn } from '../parse/types.ts';
import { SymbolIndex, type Ent, type FileInfo } from '../symbols/index.ts';

export const CALL_REASONS = {
  'dynamic-receiver':
    'method called on a value whose type is not statically known (no type annotation or constructor in scope)',
  'computed-callee': 'the callee is computed at run time (subscript, call result, or expression)',
  'external-package': 'the callee is declared in a package that is not part of the analyzed files',
  ambiguous: 'more than one declaration matches by name and argument count',
  'not-found': 'no declaration with this name was found in the analyzed files',
} as const;
export type CallReason = keyof typeof CALL_REASONS;

export type Target =
  | { k: 'fn'; f: number; i: number }
  /** Constructing a class that declares no constructor. */
  | { k: 'class'; f: number; t: number }
  | { k: 'ext'; name: string }
  | { k: 'unres'; reason: CallReason; name: string; candidates?: number }
  | { k: 'skip'; why: 'builtin' | 'nested' | 'selfCtor' };

const JS_GLOBALS = new Set(
  (
    'console,Math,JSON,Object,Array,Promise,process,Buffer,Number,String,Boolean,Symbol,BigInt,Date,RegExp,Error,' +
    'TypeError,RangeError,SyntaxError,Map,Set,WeakMap,WeakSet,WeakRef,Reflect,Proxy,Intl,globalThis,window,document,' +
    'navigator,localStorage,sessionStorage,URL,URLSearchParams,TextEncoder,TextDecoder,AbortController,Uint8Array,' +
    'Int32Array,Float64Array,ArrayBuffer,DataView,structuredClone,parseInt,parseFloat,isNaN,isFinite,setTimeout,' +
    'setInterval,clearTimeout,clearInterval,setImmediate,queueMicrotask,fetch,require,encodeURIComponent,' +
    'decodeURIComponent,encodeURI,decodeURI,atob,btoa,alert,Function,Event,EventTarget,Blob,FormData,Headers,Request,' +
    'Response,WebSocket,Worker,Image,Audio,Atomics,SharedArrayBuffer,Iterator,AggregateError,FinalizationRegistry,' +
    'module,exports,__dirname,__filename'
  ).split(','),
);
const PY_BUILTINS = new Set(
  (
    'print,len,range,enumerate,zip,map,filter,sorted,sum,min,max,abs,any,all,isinstance,issubclass,hasattr,getattr,' +
    'setattr,delattr,type,str,int,float,bool,list,dict,set,tuple,open,iter,next,repr,id,input,vars,dir,format,round,' +
    'hash,callable,ord,chr,bytes,bytearray,frozenset,object,property,staticmethod,classmethod,reversed,slice,divmod,' +
    'pow,exec,eval,compile,globals,locals,bin,hex,oct,ascii,memoryview,complex,super,NotImplemented,Exception,' +
    'BaseException,ValueError,TypeError,KeyError,IndexError,AttributeError,RuntimeError,NotImplementedError,' +
    'StopIteration,OSError,IOError,ImportError,AssertionError,ZeroDivisionError,FileNotFoundError,PermissionError,' +
    'LookupError,ArithmeticError,UnicodeError,SystemExit,KeyboardInterrupt,TimeoutError,Warning,UserWarning,' +
    'DeprecationWarning,breakpoint,exit,quit'
  ).split(','),
);
const JAVA_LANG = new Set(
  (
    'String,Integer,Long,Double,Float,Short,Byte,Boolean,Character,Math,System,Object,Objects,Arrays,Collections,' +
    'List,ArrayList,LinkedList,Map,HashMap,TreeMap,LinkedHashMap,Set,HashSet,TreeSet,LinkedHashSet,Queue,Deque,' +
    'ArrayDeque,PriorityQueue,Iterator,Optional,Stream,Collectors,StringBuilder,StringBuffer,Thread,Runnable,' +
    'Exception,RuntimeException,Error,Throwable,IllegalArgumentException,IllegalStateException,' +
    'NullPointerException,UnsupportedOperationException,IOException,Class,Enum,Record,Number,BigDecimal,' +
    'BigInteger,UUID,LocalDate,LocalDateTime,Instant,Duration,Files,Paths,Path,File,Random,Scanner,Pattern,Matcher,' +
    'Callable,Function,Supplier,Consumer,Predicate,BiFunction,CompletableFuture,Executors,ExecutorService,' +
    'AtomicInteger,AtomicLong,AtomicReference,ConcurrentHashMap,Override,Deprecated,SuppressWarnings'
  ).split(','),
);

export function isBuiltinName(f: FileInfo, name: string): boolean {
  if (f.family === 'python') {
    return PY_BUILTINS.has(name) || /(?:Error|Exception|Warning)$/.test(name);
  }
  if (f.family === 'java') return JAVA_LANG.has(name);
  return JS_GLOBALS.has(name);
}

function pickByArity(
  idx: SymbolIndex,
  cands: { f: number; i: number }[],
  argc: number,
): { f: number; i: number } | number {
  if (cands.length === 1) return cands[0]!;
  const exact = cands.filter((c) => idx.fnOf(c.f, c.i).params.length === argc);
  if (exact.length === 1) return exact[0]!;
  return exact.length > 1 ? exact.length : cands.length;
}

export class CallResolver {
  private readonly localCache = new Map<SymFn | number, Map<string, string>>();
  private readonly nestedCache = new Map<SymFn, Set<string>>();
  constructor(private readonly idx: SymbolIndex) {}

  private localsOf(f: FileInfo, fn: SymFn | undefined): Map<string, string> {
    // module level code has one scope per file
    const key = fn ?? f.idx;
    let m = this.localCache.get(key);
    if (m) return m;
    m = new Map<string, string>();
    // module level typed locals are visible everywhere; function locals shadow them
    // untyped names are kept (as empty text): they shadow outer typed names and are never receivers
    for (const p of f.syms.locals) m.set(p.name, p.type ?? '');
    if (fn) for (const p of fn.locals) m.set(p.name, p.type ?? '');
    this.localCache.set(key, m);
    return m;
  }

  private nestedOf(fn: SymFn): Set<string> {
    let s = this.nestedCache.get(fn);
    if (!s) this.nestedCache.set(fn, (s = new Set(fn.nested)));
    return s;
  }

  private pick(cands: { f: number; i: number }[], argc: number, name: string): Target {
    const p = pickByArity(this.idx, cands, argc);
    if (typeof p === 'number') return { k: 'unres', reason: 'ambiguous', name, candidates: p };
    return { k: 'fn', f: p.f, i: p.i };
  }

  /** Constructing the type `ent`: its constructor (by argument count) or the class itself. */
  private construct(ent: Ent, argc: number, name: string): Target {
    if (ent.k === 'amb') return { k: 'unres', reason: 'ambiguous', name, candidates: ent.n };
    if (ent.k === 'ext') return { k: 'ext', name: ent.name };
    if (ent.k === 'fn') return { k: 'fn', f: ent.f, i: ent.i };
    if (ent.k !== 'type') return { k: 'unres', reason: 'not-found', name };
    const ctors = this.idx.ctors(ent.f, ent.t);
    if (ctors.length === 0) return { k: 'class', f: ent.f, t: ent.t };
    return this.pick(
      ctors.map((i) => ({ f: ent.f, i })),
      argc,
      name,
    );
  }

  private callOnType(f: FileInfo, t: { f: number; t: number }, name: string, argc: number): Target {
    const found = this.idx.findMethods(t.f, t.t, name);
    if (found.fns.length > 0) return this.pick(found.fns, argc, name);
    const ext = found.externals.find((e) => !e.startsWith('?'));
    if (ext) return { k: 'ext', name: ext };
    if (found.externals.length > 0) return { k: 'unres', reason: 'not-found', name };
    void f;
    return { k: 'unres', reason: 'not-found', name };
  }

  resolve(f: FileInfo, c: SymCall): Target {
    const idx = this.idx;
    const fn = c.fn >= 0 ? f.syms.fns[c.fn] : undefined;
    const owner = fn?.owner;
    switch (c.form) {
      case 'dynamic':
        return { k: 'unres', reason: 'computed-callee', name: c.name };
      case 'super': {
        if (owner === undefined) return { k: 'unres', reason: 'not-found', name: 'super' };
        const b = idx.basesOf(f.idx, owner, false);
        const first = b.types[0];
        if (first) return this.construct({ k: 'type', f: first.f, t: first.t }, c.argc, 'super');
        const ext = b.externals.find((e) => !e.startsWith('?'));
        if (ext) return { k: 'ext', name: ext };
        return { k: 'skip', why: 'selfCtor' };
      }
      case 'new': {
        const ent = idx.resolveName(f, c.name, 'type');
        if (ent) return this.construct(ent, c.argc, c.name);
        const head = c.name.split('.')[0]!;
        if (isBuiltinName(f, head)) return { k: 'skip', why: 'builtin' };
        return { k: 'unres', reason: 'not-found', name: c.name };
      }
      case 'bare':
        return this.bare(f, fn, c);
      case 'member':
        return this.member(f, fn, c);
    }
  }

  private bare(f: FileInfo, fn: SymFn | undefined, c: SymCall): Target {
    const idx = this.idx;
    if (fn && this.nestedOf(fn).has(c.name)) return { k: 'skip', why: 'nested' };
    // a parameter or variable shadows every outer name: calling it is a computed callee
    if (this.localsOf(f, fn).has(c.name))
      return { k: 'unres', reason: 'computed-callee', name: c.name };
    let externalBase: string | undefined;
    if (f.family === 'java') {
      // methods of the enclosing class (and its outer classes), then inherited ones
      let t: number | undefined = fn?.owner;
      for (let hops = 0; t !== undefined && hops < 8; hops++) {
        const found = idx.findMethods(f.idx, t, c.name);
        if (found.fns.length > 0) return this.pick(found.fns, c.argc, c.name);
        externalBase ??= found.externals.find((e) => !e.startsWith('?'));
        t = f.syms.types[t]?.outer;
      }
      const statics = idx.resolveStaticImport(f, c.name);
      if (statics.length > 0)
        return this.pick(
          statics.flatMap((e) => (e.k === 'fn' ? [{ f: e.f, i: e.i }] : [])),
          c.argc,
          c.name,
        );
    }
    const ent = idx.resolveName(f, c.name, 'fn');
    if (ent?.k === 'fn') return { k: 'fn', f: ent.f, i: ent.i };
    if (ent?.k === 'type') return this.construct(ent, c.argc, c.name);
    if (ent?.k === 'amb') {
      return { k: 'unres', reason: 'ambiguous', name: c.name, candidates: ent.n };
    }
    if (ent?.k === 'ext') return { k: 'ext', name: ent.name };
    if (ent?.k === 'module') return { k: 'unres', reason: 'not-found', name: c.name };
    if (externalBase) return { k: 'ext', name: externalBase };
    if (isBuiltinName(f, c.name)) return { k: 'skip', why: 'builtin' };
    return { k: 'unres', reason: 'not-found', name: c.name };
  }

  private member(f: FileInfo, fn: SymFn | undefined, c: SymCall): Target {
    const idx = this.idx;
    const owner = fn?.owner;
    const name = c.name;
    if (c.recvType) {
      const ent = idx.resolveName(f, c.recvType, 'type');
      if (ent?.k === 'type') return this.callOnType(f, ent, name, c.argc);
      if (ent?.k === 'ext') return { k: 'ext', name: ent.name };
      if (isBuiltinName(f, c.recvType.split('.')[0]!)) return { k: 'skip', why: 'builtin' };
      return { k: 'unres', reason: 'dynamic-receiver', name };
    }
    const recv = c.recv;
    if (!recv || recv.length === 0) return { k: 'unres', reason: 'dynamic-receiver', name };

    if (recv[0] === 'super') {
      if (owner === undefined) return { k: 'unres', reason: 'not-found', name };
      const b = idx.basesOf(f.idx, owner, false);
      for (const t of b.types) {
        const found = idx.findMethods(t.f, t.t, name);
        if (found.fns.length > 0) return this.pick(found.fns, c.argc, name);
      }
      const ext = b.externals.find((e) => !e.startsWith('?'));
      if (ext) return { k: 'ext', name: ext };
      return { k: 'unres', reason: 'not-found', name };
    }

    // the receiver chain: find the entity of the first element, then walk fields
    const locals = this.localsOf(f, fn);
    let cur: Ent | undefined;
    let classRef = false; // `cur` is the class itself (static access), not an instance
    let consumed = 1;
    const head = recv[0]!;
    if (head === 'this') {
      if (owner === undefined) return { k: 'unres', reason: 'dynamic-receiver', name };
      cur = { k: 'type', f: f.idx, t: owner };
    } else if (locals.has(head)) {
      const text = locals.get(head)!;
      cur = idx.entOfTypeText(f, text);
      if (!cur) {
        const rt = receiverType(text);
        if (rt && isBuiltinName(f, rt.split('.')[0]!)) return { k: 'skip', why: 'builtin' };
        return { k: 'unres', reason: 'dynamic-receiver', name };
      }
    } else if (f.family === 'java' && owner !== undefined && idx.fieldType(f.idx, owner, head)) {
      cur = idx.fieldType(f.idx, owner, head);
    } else {
      // a name: longest bound prefix first (Python `import a.b.c`), then a single name
      for (let k = recv.length; k >= 1 && !cur; k--) {
        const e = idx.resolveName(f, recv.slice(0, k).join('.'), 'any');
        if (e) {
          cur = e;
          consumed = k;
        }
      }
      if (!cur) {
        if (isBuiltinName(f, head)) return { k: 'skip', why: 'builtin' };
        return { k: 'unres', reason: 'dynamic-receiver', name };
      }
      classRef = cur.k === 'type';
    }

    for (let i = consumed; i < recv.length; i++) {
      if (!cur) break;
      const seg = recv[i]!;
      if (cur.k === 'module') {
        cur = idx.lookupExport(cur.f, seg, 0, new Set());
        classRef = cur?.k === 'type';
      } else if (cur.k === 'type') {
        if (classRef) {
          const file = idx.files[cur.f]!;
          const nested = file.syms.types.findIndex(
            (t) => t.outer === (cur as { t: number }).t && t.name === seg,
          );
          if (nested >= 0) cur = { k: 'type', f: cur.f, t: nested };
          else cur = idx.fieldType(cur.f, cur.t, seg);
        } else cur = idx.fieldType(cur.f, cur.t, seg);
        classRef = false;
      } else break;
    }
    if (!cur) return { k: 'unres', reason: 'dynamic-receiver', name };
    switch (cur.k) {
      case 'type':
        return this.callOnType(f, cur, name, c.argc);
      case 'module': {
        const e = idx.lookupExport(cur.f, name, 0, new Set());
        if (e?.k === 'fn') return { k: 'fn', f: e.f, i: e.i };
        if (e?.k === 'type') return this.construct(e, c.argc, name);
        if (e?.k === 'amb') return { k: 'unres', reason: 'ambiguous', name, candidates: e.n };
        if (e?.k === 'ext') return { k: 'ext', name: e.name };
        return { k: 'unres', reason: 'not-found', name };
      }
      case 'ext':
        return { k: 'ext', name: cur.name };
      case 'amb':
        return { k: 'unres', reason: 'ambiguous', name, candidates: cur.n };
      default:
        return { k: 'unres', reason: 'not-found', name };
    }
  }
}
