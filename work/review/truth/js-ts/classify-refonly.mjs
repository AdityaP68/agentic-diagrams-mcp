import fs from "node:fs";
const g = JSON.parse(fs.readFileSync("out/" + fs.readdirSync("out").find((f) => f.startsWith("calls-self"))));
const c = JSON.parse(fs.readFileSync("calls-self-compare.json"));
const strip = (s) => s.replace(/^fn:/, "");
const ids = new Set(g.nodes.map((n) => strip(n.id)));
// ours unresolved edges indexed by file:line
const byLine = new Map();
for (const e of g.edges) { const src = strip(e.source); const file = src.split("#")[0]; const k = file + ":" + e.attrs.line; (byLine.get(k) ?? byLine.set(k, []).get(k)).push(e); }
const cat = {}; const ex = {};
for (const e of c.refOnly) {
  const [file, line] = [e.lines[0].split(":")[0], e.lines[0].split(":")[1]];
  const here = byLine.get(file + ":" + line) ?? [];
  const calleeName = e.callee.split("#")[1].split(".").pop();
  const match = here.filter((x) => (x.attrs.callee ?? x.target.split(":").pop()) === calleeName || x.target.endsWith(calleeName));
  let k;
  if (!ids.has(e.callee)) k = "callee-not-a-node (nested/anon/other)";
  else if (match.length) k = "ours-unresolved:" + (match[0].reason ?? "resolved-elsewhere");
  else if (here.length) k = "ours-other-edge-at-line";
  else k = "ours-no-edge-at-line";
  cat[k] = (cat[k] ?? 0) + 1; (ex[k] ??= []).length < 3 && ex[k].push(`${e.inner ?? e.outer} -> ${e.callee} @${e.lines[0]}`);
}
console.log(cat); console.log(ex);
