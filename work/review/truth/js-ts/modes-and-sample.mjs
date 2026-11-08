import fs from "node:fs";
const rd = (p) => JSON.parse(fs.readFileSync("out/" + fs.readdirSync("out").find((f) => f.startsWith(p))));
const or = JSON.parse(fs.readFileSync("ref/ts-oracle-self.json")); or.edges = or.edges.filter((e) => !e.nested);
const strip = (s) => s.replace(/^fn:/, "");
// forward depth 3 from analyzeCalls
const f = rd("fwd-self-calls");
const entry = "calls/analyze.ts#analyzeCalls";
const out = new Map(); for (const e of or.edges) for (const c of new Set([e.outer, e.inner])) if (c) (out.get(c) ?? out.set(c, new Set()).get(c)).add(e.callee);
const seen = new Set([entry]); let front = [entry]; const oEdges = new Set();
for (let d = 0; d < 3; d++) { const nx = []; for (const s of front) for (const t of out.get(s) ?? []) { oEdges.add(s + " -> " + t); if (!seen.has(t)) { seen.add(t); nx.push(t); } } front = nx; }
const fe = new Set(f.edges.filter((e) => !e.unresolved).map((e) => strip(e.source) + " -> " + strip(e.target)));
const both = [...fe].filter((x) => oEdges.has(x)).length;
console.log("forward depth3: ours resolved edges", fe.size, "oracle", oEdges.size, "both", both, "ours-only", fe.size - both, "oracle-only", [...oEdges].filter((x) => !fe.has(x)).length, "unresolved edges in ours", f.edges.filter((e) => e.unresolved).length);
console.log("  oracle-only sample", [...oEdges].filter((x) => !fe.has(x)).slice(0, 5));
// reverse
for (const [p, ent] of [["rev-n", "render/svg.ts#n"], ["rev-valueOf", "fs/tree.ts#valueOf"]]) {
  const g = rd(p + "-calls"); const ours = new Set(g.edges.filter((e) => strip(e.target) === ent).map((e) => strip(e.source)));
  const orc = new Set(); for (const e of or.edges) if (e.callee === ent) { orc.add(e.outer); if (e.inner) orc.add(e.inner); }
  console.log("reverse", ent, "ours callers", ours.size, "oracle callers (outer or inner)", orc.size, "ours-not-oracle", [...ours].filter((x) => !orc.has(x)).length);
}
// 20-function sample: callers in whole-repo graph vs oracle
const g = rd("calls-self-calls");
const nodeFns = g.nodes.filter((n) => (n.kind === "function" || n.kind === "method")).map((n) => strip(n.id)).sort();
const callersO = new Map(); for (const e of g.edges) if (!e.unresolved) (callersO.get(strip(e.target)) ?? callersO.set(strip(e.target), new Set()).get(strip(e.target))).add(strip(e.source));
const callersR = new Map(); for (const e of or.edges) { const ok = callersO.get(e.callee); const hit = ok && (ok.has(e.outer) || (e.inner && ok.has(e.inner))); const key = hit ? (ok.has(e.outer) ? e.outer : e.inner) : (e.outer ?? e.inner); (callersR.get(e.callee) ?? callersR.set(e.callee, new Set()).get(e.callee)).add(key); }
const cand = nodeFns.filter((k) => callersR.has(k)); const step = Math.floor(cand.length / 20);
const rows = []; for (let i = 0; i < 20; i++) { const k = cand[i * step + Math.floor(step / 2)]; const a = callersO.get(k) ?? new Set(), b = callersR.get(k); const bothN = [...a].filter((x) => b.has(x)).length; rows.push({ fn: k, ours: a.size, oracle: b.size, both: bothN, missing: [...b].filter((x) => !a.has(x)).slice(0, 3), extra: [...a].filter((x) => !b.has(x)).slice(0, 2) }); }
for (const r of rows) console.log(JSON.stringify(r));
const s = rows.reduce((t, r) => [t[0] + r.ours, t[1] + r.oracle, t[2] + r.both], [0, 0, 0]); console.log("20-fn totals ours/oracle/both", s, "candidates", cand.length);
fs.writeFileSync("calls-20fn-sample.json", JSON.stringify(rows, null, 1));
