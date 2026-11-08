// TypeScript checker based call-graph oracle for this repo's src/. Usage: node ts-oracle.cjs <repoRoot> <out.json>
const ts = require(process.env.HOME + "/review-tools/node/node_modules/typescript");
const path = require("path"), fs = require("fs");
const root = process.argv[2], outFile = process.argv[3];
const cfgPath = path.join(root, "tsconfig.json");
const cfg = ts.parseJsonConfigFileContent(ts.readConfigFile(cfgPath, ts.sys.readFile).config, ts.sys, root);
const srcDir = path.join(root, "src") + path.sep;
const files = cfg.fileNames.filter((f) => f.startsWith(srcDir));
const program = ts.createProgram(files, cfg.options);
const ck = program.getTypeChecker();
const rel = (f) => path.relative(srcDir, f);
const inSrc = (sf) => sf.fileName.startsWith(srcDir);
const isFn = (n) => ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isGetAccessor(n) || ts.isSetAccessor(n);
function className(n) { const c = n.parent; return c && (ts.isClassDeclaration(c) || ts.isClassExpression(c)) && c.name ? c.name.text : null; }
function keyOfDecl(d) {
  const f = rel(d.getSourceFile().fileName);
  if (ts.isFunctionDeclaration(d) && d.name) return `${f}#${d.name.text}`;
  if (ts.isMethodDeclaration(d) && d.name) { const c = className(d); return c ? `${f}#${c}.${d.name.getText()}` : null; }
  if (ts.isConstructorDeclaration(d)) { const c = className(d); return c ? `${f}#${c}.constructor` : null; }
  if (ts.isVariableDeclaration(d) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)) && ts.isIdentifier(d.name)) return `${f}#${d.name.text}`;
  return null;
}
function callerKey(node, sf) {
  // outermost function-like ancestor that has a key; innermost keyed one too
  const chain = [];
  for (let n = node.parent; n; n = n.parent) {
    if (isFn(n)) {
      let k = null;
      if (ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isConstructorDeclaration(n)) k = keyOfDecl(n);
      else if (ts.isGetAccessor(n) || ts.isSetAccessor(n)) { const c = className(n); k = c ? `${rel(sf.fileName)}#${c}.${n.name.getText()}` : null; }
      else if (n.parent && ts.isVariableDeclaration(n.parent)) k = keyOfDecl(n.parent);
      chain.push({ key: k, anon: k === null });
    }
  }
  return chain;
}
const edges = new Map(); // "caller -> callee" => [lines]
const unresolvedCallees = []; 
let sites = 0, resolvedSites = 0;
function visit(node, sf) {
  if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
    sites++;
    let target = ts.isCallExpression(node) ? node.expression : node.expression;
    let sym;
    try {
      const at = ts.isPropertyAccessExpression(target) ? target.name : target;
      sym = ck.getSymbolAtLocation(at);
      if (sym && sym.flags & ts.SymbolFlags.Alias) sym = ck.getAliasedSymbol(sym);
    } catch { sym = undefined; }
    const nestedOf = (d) => { for (let p = d.parent; p; p = p.parent) if (isFn(p)) return true; return false; };
    const decls = (sym?.declarations ?? []).filter((d) => inSrc(d.getSourceFile()));
    let calleeKeys = [];
    for (const d of decls) {
      let k = keyOfDecl(d);
      if (!k && ts.isClassDeclaration(d) && ts.isNewExpression(node)) { const ctor = d.members.find(ts.isConstructorDeclaration); k = ctor ? keyOfDecl(ctor) : null; }
      if (k) calleeKeys.push(k + (nestedOf(d) ? "@@nested" : ""));
    }
    const line = sf.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    if (calleeKeys.length) {
      resolvedSites++;
      const chain = callerKey(node, sf);
      const outer = chain.length ? chain[chain.length - 1].key : `${rel(sf.fileName)}#(module)`;
      const inner = chain.length ? (chain[0].key ?? chain.find((c) => c.key)?.key ?? null) : outer;
      for (let ck_ of calleeKeys) {
        const nest = ck_.endsWith("@@nested"); ck_ = ck_.replace("@@nested", "");
        const k = JSON.stringify([outer, ck_, inner, nest]);
        if (!edges.has(k)) edges.set(k, []);
        edges.get(k).push(`${rel(sf.fileName)}:${line}`);
      }
    }
  }
  ts.forEachChild(node, (c) => visit(c, sf));
}
for (const sf of program.getSourceFiles()) if (inSrc(sf)) visit(sf, sf);
const list = [...edges].map(([k, l]) => { const [outer, callee, inner, nested] = JSON.parse(k); return { outer, inner, callee, nested, lines: l }; });
fs.writeFileSync(outFile, JSON.stringify({ files: files.length, sites, resolvedSites, edges: list }, null, 0));
console.log({ files: files.length, sites, resolvedSites, edges: list.length });
