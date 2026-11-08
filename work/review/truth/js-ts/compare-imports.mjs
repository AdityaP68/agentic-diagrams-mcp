import fs from "node:fs";
const out = fs.readdirSync("out");
const ours = (n) => JSON.parse(fs.readFileSync("out/" + out.find((f) => f.startsWith(`imp-${n}-imports`))));
const rd = (f) => JSON.parse(fs.readFileSync(f));
const norm = (p) => p.replace(/^\.\//, "");
const sets = {};
const res = [];
for (const n of ["axios", "express", "nest", "self"]) {
  const g = ours(n);
  const O = new Set(), Otype = new Set();
  const nodeIds = new Set(g.nodes.filter((x) => x.kind === "file").map((x) => x.id));
  for (const e of g.edges) {
    if (e.unresolved || e.target.startsWith("ext:") || e.target.startsWith("unresolved:")) continue;
    O.add(e.source + " -> " + e.target);
    if (e.attrs?.typeOnly) Otype.add(e.source + " -> " + e.target);
  }
  const M = new Set(), Mn = new Set();
  const m = rd(`ref/madge-${n}.json`);
  for (const [s, ds] of Object.entries(m)) { Mn.add(norm(s)); for (const d of ds) M.add(norm(s) + " -> " + norm(d)); }
  const D = new Set(), Dn = new Set(), Dtype = new Set();
  const d = rd(`ref/dc-${n}.json`);
  for (const mod of d.modules) {
    if (mod.coreModule || mod.couldNotResolve || mod.source.includes("node_modules")) continue;
    Dn.add(mod.source);
    for (const x of mod.dependencies) {
      if (x.coreModule || x.couldNotResolve || x.resolved.includes("node_modules") ) continue;
      D.add(mod.source + " -> " + x.resolved);
      if (x.dependencyTypes.includes("type-only")) Dtype.add(mod.source + " -> " + x.resolved);
    }
  }
  // restrict to nodes both in ours and reference scope
  const cmp = (A, B, label) => {
    const both = [...A].filter((x) => B.has(x)), oo = [...A].filter((x) => !B.has(x)), ro = [...B].filter((x) => !A.has(x));
    return { label, both: both.length, oursOnly: oo.length, refOnly: ro.length, jaccard: +(both.length / (A.size + B.size - both.length)).toFixed(3), oo, ro };
  };
  const r = { repo: n, ourNodes: nodeIds.size, madgeNodes: Mn.size, dcNodes: Dn.size, oursEdges: O.size, madgeEdges: M.size, dcEdges: D.size, typeOnlyOurs: Otype.size, typeOnlyDC: Dtype.size,
    vsMadge: cmp(O, M, "madge"), vsDC: cmp(O, D, "dc"), madgeVsDC: cmp(M, D, "m-d"),
    nodesOursNotDC: [...nodeIds].filter((x) => !Dn.has(x)), nodesDCNotOurs: [...Dn].filter((x) => !nodeIds.has(x)) };
  res.push(r);
  sets[n] = { O: [...O], M: [...M], D: [...D] };
}
fs.writeFileSync("imports-compare.json", JSON.stringify(res, null, 1));
for (const r of res) {
  console.log(r.repo, "nodes ours/madge/dc", r.ourNodes, r.madgeNodes, r.dcNodes, "edges", r.oursEdges, r.madgeEdges, r.dcEdges, "typeonly", r.typeOnlyOurs, r.typeOnlyDC);
  for (const k of ["vsMadge", "vsDC", "madgeVsDC"]) console.log("  ", k, r[k].both, r[k].oursOnly, r[k].refOnly, r[k].jaccard);
  console.log("  nodesOursNotDC", r.nodesOursNotDC.length, r.nodesOursNotDC.slice(0, 4), "dcNotOurs", r.nodesDCNotOurs.length, r.nodesDCNotOurs.slice(0, 4));
}
