const ts = require(process.env.HOME + "/review-tools/node/node_modules/typescript");
const path = require("path"), fs = require("fs");
const root = path.resolve("../../../..");
const cfg = ts.parseJsonConfigFileContent(ts.readConfigFile(root + "/tsconfig.json", ts.sys.readFile).config, ts.sys, root);
const srcDir = root + "/src/";
const files = cfg.fileNames.filter((f) => f.startsWith(srcDir));
const program = ts.createProgram(files, cfg.options); const ck = program.getTypeChecker();
const rel = (f) => path.relative(srcDir, f);
const decls = [], heritage = [];
const keyOf = (d) => `${rel(d.getSourceFile().fileName)}#${d.name.text}`;
for (const sf of program.getSourceFiles()) {
  if (!sf.fileName.startsWith(srcDir)) continue;
  (function w(n, depth) {
    if (ts.isClassDeclaration(n) && n.name || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n)) {
      const kind = ts.isClassDeclaration(n) ? "class" : ts.isInterfaceDeclaration(n) ? "interface" : "type";
      const local = (() => { for (let p = n.parent; p; p = p.parent) if (ts.isFunctionLike(p) || ts.isBlock(p) && !ts.isSourceFile(p.parent)) return true; return false; })();
      decls.push({ key: keyOf(n), kind, local, objectLiteralAlias: kind === "type" && ts.isTypeLiteralNode(n.type), abstract: kind === "class" && !!n.modifiers?.some((m) => m.kind === ts.SyntaxKind.AbstractKeyword) });
      for (const h of n.heritageClauses ?? []) for (const t of h.types) {
        let sym = ck.getSymbolAtLocation(t.expression); if (sym && sym.flags & ts.SymbolFlags.Alias) sym = ck.getAliasedSymbol(sym);
        const d = sym?.declarations?.find((x) => (ts.isClassDeclaration(x) || ts.isInterfaceDeclaration(x)) && x.name && x.getSourceFile().fileName.startsWith(srcDir));
        heritage.push({ from: keyOf(n), kw: h.token === ts.SyntaxKind.ExtendsKeyword ? "extends" : "implements", to: d ? keyOf(d) : null, text: t.expression.getText().slice(0, 60) });
      }
    }
    ts.forEachChild(n, (c) => w(c, depth + 1));
  })(sf, 0);
}
fs.writeFileSync("ref/ts-types-oracle-self.json", JSON.stringify({ decls, heritage }));
const c = {}; for (const d of decls) c[d.kind + (d.local ? "-local" : "")] = (c[d.kind + (d.local ? "-local" : "")] || 0) + 1;
console.log(c, "heritage", heritage.length, "objLitAlias", decls.filter((d) => d.objectLiteralAlias).length);
// associations: type references inside property declarations/signatures (field types) that resolve to analyzed class/interface/object-alias
const assoc = new Set(); const keyset = new Set(decls.map((d) => d.key));
for (const sf of program.getSourceFiles()) {
  if (!sf.fileName.startsWith(srcDir)) continue;
  (function w(n) {
    if ((ts.isClassDeclaration(n) && n.name) || ts.isInterfaceDeclaration(n)) {
      const from = keyOf(n);
      for (const m of n.members) {
        if ((ts.isPropertyDeclaration(m) || ts.isPropertySignature(m)) && m.type) {
          (function t(x) {
            if (ts.isTypeReferenceNode(x)) {
              let sym = ck.getSymbolAtLocation(x.typeName); if (sym && sym.flags & ts.SymbolFlags.Alias) sym = ck.getAliasedSymbol(sym);
              const d = sym?.declarations?.find((y) => (ts.isClassDeclaration(y) || ts.isInterfaceDeclaration(y) || ts.isTypeAliasDeclaration(y)) && y.name && y.getSourceFile().fileName.startsWith(srcDir));
              if (d && keyOf(d) !== from) assoc.add(from + " -> " + keyOf(d));
            }
            ts.forEachChild(x, t);
          })(m.type);
        }
      }
    }
    ts.forEachChild(n, w);
  })(sf);
}
const gg = JSON.parse(fs.readFileSync("out/" + fs.readdirSync("out").find((f) => f.startsWith("types-self"))));
const A = new Set(gg.edges.filter((e) => e.kind === "association").map((e) => e.source.replace(/^type:/, "") + " -> " + e.target.replace(/^type:/, "")));
const aliasObj = new Set(decls.filter((d) => d.objectLiteralAlias || d.kind !== "type").map((d) => d.key));
const Af = new Set([...assoc].filter((k) => aliasObj.has(k.split(" -> ")[1]) && aliasObj.has(k.split(" -> ")[0])));
console.log("assoc ours", A.size, "oracle(all alias targets)", assoc.size, "oracle(drawn kinds only)", Af.size, "both", [...A].filter((x) => Af.has(x)).length);
console.log("ours-only", [...A].filter((x) => !Af.has(x)).slice(0, 8), [...A].filter((x) => !Af.has(x)).length);
console.log("oracle-only", [...Af].filter((x) => !A.has(x)).slice(0, 8), [...Af].filter((x) => !A.has(x)).length);
fs.writeFileSync("types-assoc-compare.json", JSON.stringify({ ours: [...A], oracle: [...Af], oursOnly: [...A].filter((x) => !Af.has(x)), oracleOnly: [...Af].filter((x) => !A.has(x)) }, null, 1));
