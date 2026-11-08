const ts = require(process.env.HOME + "/review-tools/node/node_modules/typescript");
const fs = require("fs"), path = require("path");
const R = path.resolve("../../../..");
const cfg = { express: { base: process.env.HOME + "/trial-repos/review/express/lib" }, self: { base: R + "/src" } };
const oracle = JSON.parse(fs.readFileSync("ref/ts-oracle-self.json"));
const oracleSet = new Set(); const oracleLine = new Map();
for (const e of oracle.edges) for (const l of e.lines) for (const c of [e.outer, e.inner]) if (c) { oracleSet.add(c + " -> " + e.callee); oracleLine.set(c + " -> " + e.callee + "@" + l, 1); }
const out = {};
for (const [repo, { base }] of Object.entries(cfg)) {
  const g = JSON.parse(fs.readFileSync("out/" + fs.readdirSync("out").find((f) => f.startsWith(`calls-${repo}`))));
  const es = g.edges.slice().sort((a, b) => ((a.source + "\0" + a.target + "\0" + a.attrs.line) < (b.source + "\0" + b.target + "\0" + b.attrs.line) ? -1 : 1));
  const k = Math.floor(es.length / 50);
  const sample = Array.from({ length: 50 }, (_, i) => es[i * k + Math.floor(k / 2)]);
  const rows = [];
  for (const e of sample) {
    const src = e.source.replace(/^fn:/, ""); const [file, fname] = src.split("#");
    const text = fs.readFileSync(path.join(base, file), "utf8");
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const lineIdx = e.attrs.line - 1;
    const calleeTok = (e.attrs.callee ?? e.target.replace(/^(fn|ctor|unresolved:[a-z-]+|ext):?/, "").split("#").pop().split(":").pop()).split(".").pop();
    const lineText = text.split("\n")[lineIdx] ?? "";
    // find any call/new on this line whose callee text ends with token
    let found = null, enclosing = null;
    (function walk(n) {
      if ((ts.isCallExpression(n) || ts.isNewExpression(n)) && sf.getLineAndCharacterOfPosition(n.getStart()).line === lineIdx) {
        const ct = n.expression.getText(sf);
        if (ct.split(/[.\s?!()]/).filter(Boolean).pop() === calleeTok || ct.endsWith(calleeTok) || e.target.includes("ctor:") || e.attrs.callee === undefined) {
          if (!found) {
            found = ct.slice(0, 40);
            let outer = null;
            for (let p = n.parent; p; p = p.parent) {
              if (ts.isFunctionDeclaration(p) && p.name) outer = p.name.text;
              else if (ts.isMethodDeclaration(p) || ts.isConstructorDeclaration(p)) { const c = p.parent; outer = (c.name ? c.name.text : "?") + "." + (ts.isConstructorDeclaration(p) ? "constructor" : p.name.getText(sf)); }
              else if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && p.parent && ts.isVariableDeclaration(p.parent) && ts.isIdentifier(p.parent.name)) outer = p.parent.name.text;
            }
            enclosing = outer ?? "(module)";
          }
        }
      }
      ts.forEachChild(n, walk);
    })(sf);
    const ourCaller = fname;
    const callerOK = found && (enclosing === ourCaller || (ourCaller.endsWith(enclosing) ) || ourCaller === "(module)");
    const resolved = !e.unresolved;
    const row = { source: src, target: e.target, line: e.attrs.line, resolved, reason: e.reason, siteFound: !!found, callerOK: !!callerOK, enclosing };
    if (repo === "self" && resolved) row.oracle = oracleSet.has(src + " -> " + e.target.replace(/^fn:/, "")) || oracleLine.has(src + " -> " + e.target.replace(/^fn:/, "") + "@" + file + ":" + e.attrs.line);
    rows.push(row);
  }
  out[repo] = rows;
  const sum = { n: rows.length, resolved: rows.filter((r) => r.resolved).length, siteFound: rows.filter((r) => r.siteFound).length, callerOK: rows.filter((r) => r.callerOK).length, oracleConfirmed: rows.filter((r) => r.resolved && r.oracle).length };
  console.log(repo, "total", es.length, "k", k, JSON.stringify(sum));
  for (const r of rows) if (!r.siteFound || !r.callerOK || (r.resolved && repo === "self" && !r.oracle)) console.log("  CHECK", JSON.stringify(r));
}
fs.writeFileSync("calls-precision-sample.json", JSON.stringify(out, null, 1));
