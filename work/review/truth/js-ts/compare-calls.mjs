import fs from "node:fs";
const g = JSON.parse(fs.readFileSync("out/" + fs.readdirSync("out").find((f) => f.startsWith("calls-self"))));
const or = JSON.parse(fs.readFileSync("ref/ts-oracle-self.json"));
const nestedCount = or.edges.filter((e) => e.nested).length; or.edges = or.edges.filter((e) => !e.nested); console.log({nestedCalleeEdgesExcluded: nestedCount});
const strip = (id) => id.replace(/^fn:/, "");
const O = new Map();
for (const e of g.edges) if (!e.unresolved) O.set(strip(e.source) + " -> " + strip(e.target), e);
const ours = new Set(O.keys());
const nodeIds = new Set(g.nodes.map((n) => strip(n.id)));
const outerSet = new Map(), innerSet = new Map(), anySet = new Set();
for (const e of or.edges) {
  outerSet.set(e.outer + " -> " + e.callee, e); anySet.add(e.outer + " -> " + e.callee);
  if (e.inner) { innerSet.set(e.inner + " -> " + e.callee, e); anySet.add(e.inner + " -> " + e.callee); }
}
const both = [...ours].filter((k) => anySet.has(k));
const oursOnly = [...ours].filter((k) => !anySet.has(k));
const refOnlyAll = [...outerSet.keys()].filter((k) => !ours.has(k) && ![...[]].length);
// oracle edges where neither outer nor inner key pair is in ours
const refOnly = or.edges.filter((e) => !ours.has(e.outer + " -> " + e.callee) && !(e.inner && ours.has(e.inner + " -> " + e.callee)));
const refOnlyCalleeMissing = refOnly.filter((e) => !nodeIds.has(e.callee));
const refOnlyCallerMissing = refOnly.filter((e) => !nodeIds.has(e.outer) && !(e.inner && nodeIds.has(e.inner)));
console.log({ ours: ours.size, oracleEdges: or.edges.length, both: both.length, oursOnly: oursOnly.length, refOnly: refOnly.length, refOnlyCalleeMissingNode: refOnlyCalleeMissing.length, refOnlyCallerMissingNode: refOnlyCallerMissing.length, jaccard: +(both.length / (ours.size + refOnly.length + 0)).toFixed(3) });
fs.writeFileSync("calls-self-compare.json", JSON.stringify({ oursOnly, refOnly }, null, 1));
// classify refOnly
const cls = {};
const where = (e) => {
  if (!nodeIds.has(e.callee)) return "callee not a node";
  if (!nodeIds.has(e.outer) && !(e.inner && nodeIds.has(e.inner))) return "caller not a node";
  if (e.inner && e.inner !== e.outer) return "nested closure call (caller is inner)";
  return "both nodes exist, edge missing";
};
for (const e of refOnly) { const c = where(e); (cls[c] ??= []).push(e); }
for (const [k, v] of Object.entries(cls)) console.log(k, v.length, v.slice(0, 3).map((e) => `${e.outer}|${e.inner} -> ${e.callee} @${e.lines[0]}`));
const ocls = {}; for (const k of oursOnly) { const e = O.get(k); const [s, t] = k.split(" -> "); const r = (e.attrs.line ? "" : ""); (ocls[t.includes("constructor") ? "ctor" : s.endsWith("(module)") ? "module caller" : "other"] ??= []).push(k + " @" + e.attrs.line); }
for (const [k, v] of Object.entries(ocls)) console.log("OURS-ONLY", k, v.length, v.slice(0, 5));
