// Java import resolution. Source roots are not configured: every file's `package` declaration gives its fully
// qualified class names (package + each top-level type name), which is what an import names. Nested classes
// resolve to the file of their outermost class; wildcard imports resolve to the classes of the package whose
// simple name appears in the importing file; static imports resolve to the class that owns the member.
// Same-package references (no import statement) are not imports and are not edges.
import { cmp } from './paths.ts';
import type { External, Resolution } from './reasons.ts';
import type { FileParse, RawImport } from '../parse/types.ts';

const JDK_PREFIXES = ['java', 'javax', 'jdk', 'sun', 'com.sun'];

export interface JavaUnit {
  rel: string;
  parse: FileParse;
}

/** `org.springframework.boot.SpringApplication` becomes `org.springframework.boot` (up to 3 lowercase segments). */
export function javaExternalName(spec: string): string {
  const segs = spec.split('.');
  let n = 0;
  while (n < segs.length && n < 3 && !/^[A-Z]/.test(segs[n]!)) n++;
  return (n === 0 ? segs.slice(0, 1) : segs.slice(0, n)).join('.');
}

export class JavaResolver {
  private readonly classes = new Map<string, string>();
  private readonly packageTypes = new Map<string, Map<string, string>>();
  private readonly packagePrefixes = new Set<string>();

  constructor(units: JavaUnit[]) {
    for (const u of [...units].sort((a, b) => cmp(a.rel, b.rel))) {
      const pkg = u.parse.pkg ?? '';
      const types = u.parse.types ?? [];
      for (const t of types) {
        const fq = pkg === '' ? t : `${pkg}.${t}`;
        if (!this.classes.has(fq)) this.classes.set(fq, u.rel);
        let m = this.packageTypes.get(pkg);
        if (!m) this.packageTypes.set(pkg, (m = new Map()));
        if (!m.has(t)) m.set(t, u.rel);
      }
      if (types.length === 0 && !this.packageTypes.has(pkg)) this.packageTypes.set(pkg, new Map());
      const segs = pkg.split('.');
      for (let i = 1; i <= segs.length; i++) this.packagePrefixes.add(segs.slice(0, i).join('.'));
    }
  }

  private external(spec: string): External {
    const name = javaExternalName(spec);
    const jdk = JDK_PREFIXES.some((p) => spec === p || spec.startsWith(`${p}.`));
    return { kind: 'external', name, ...(jdk ? { jdk: true } : {}) };
  }

  /** The class (file) named by `fq`, allowing nested classes (`a.B.Inner` resolves to `a.B`). */
  private classFile(fq: string): string | undefined {
    const segs = fq.split('.');
    for (let k = segs.length; k >= 1; k--) {
      const hit = this.classes.get(segs.slice(0, k).join('.'));
      if (hit) return hit;
    }
    return undefined;
  }

  private declaredPrefix(fq: string): boolean {
    const segs = fq.split('.');
    for (let k = segs.length - 1; k >= 1; k--)
      if (this.packageTypes.has(segs.slice(0, k).join('.'))) return true;
    return false;
  }

  resolve(imp: RawImport, used: ReadonlySet<string>): Resolution[] {
    const spec = imp.spec;
    if (spec === null || spec === '')
      return [
        {
          kind: 'unresolved',
          code: spec === '' ? 'empty-specifier' : 'specifier-too-long',
          key: 'java-import',
        },
      ];
    const wildcard = imp.wildcard === true;
    const isStatic = imp.isStatic === true;

    // `import static a.B.member;` names the class a.B; `import static a.B.*;` and `import a.B.*;` name a.B too
    const target = isStatic && !wildcard ? spec.slice(0, Math.max(0, spec.lastIndexOf('.'))) : spec;

    if (wildcard && !isStatic) {
      // a declared package wins; otherwise `import a.B.*` names the (possibly nested) class a.B
      const types = this.packageTypes.get(spec);
      const classHit = types ? undefined : this.classFile(spec);
      if (classHit) return [{ kind: 'file', rel: classHit, wildcard: true }];
      if (types) {
        const out: Resolution[] = [];
        for (const [name, rel] of [...types].sort((a, b) => cmp(a[0], b[0])))
          if (used.has(name)) out.push({ kind: 'file', rel, wildcard: true });
        return out.length ? out : [{ kind: 'none', why: 'unused-wildcard' }];
      }
      if (this.packagePrefixes.has(spec)) return [{ kind: 'none', why: 'unused-wildcard' }];
      return [this.external(spec)];
    }

    const hit = target === '' ? undefined : this.classFile(target);
    if (hit) return [{ kind: 'file', rel: hit }];
    if (target !== '' && this.declaredPrefix(target))
      return [{ kind: 'unresolved', code: 'java-class-not-found', key: target }];
    return [this.external(target === '' ? spec : target)];
  }
}
