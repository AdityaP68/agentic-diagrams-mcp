import fs from "node:fs"; import path from "node:path";
const H = process.env.HOME + "/trial-repos";
const R = path.resolve("../../../..");
const base = { axios: H + "/axios/lib", express: H + "/review/express", nest: H + "/review/nest/packages/core", self: R + "/src" };
const outRows = [];
const exts = ["", ".ts", ".js", ".mjs", ".cjs", ".tsx", ".json", "/index.ts", "/index.js"];
for (const n of Object.keys(base)) {
  const f = fs.readdirSync("out").find((x) => x.startsWith(`imp-${n}-imports`));
  const g = JSON.parse(fs.readFileSync("out/" + f));
  const es = g.edges.filter((e) => !e.unresolved).map((e) => e).sort((a, b) => (a.source + "\0" + a.target < b.source + "\0" + b.target ? -1 : 1));
  const k = Math.floor(es.length / 50);
  const sample = []; for (let i = 0; i < 50; i++) sample.push(es[i * k + Math.floor(k / 2)]);
  let ok = 0; const bad = [];
  for (const e of sample) {
    const lines = fs.readFileSync(path.join(base[n], e.source), "utf8").split("\n");
    const line = lines[e.attrs.line - 1] ?? "";
    // statement may span lines: search from line up to +6 lines for quoted spec
    const chunk = lines.slice(e.attrs.line - 1, e.attrs.line + 8).join("\n");
    const specs = [...chunk.matchAll(/["'`]([^"'`\n]+)["'`]/g)].map((m) => m[1]);
    let verdict = "unverified";
    const tgt = e.target;
    for (const s of specs) {
      if (e.target.startsWith("ext:")) { const name = e.target.slice(4); if (s === name || s === "node:" + name || s.startsWith(name + "/")) { verdict = "ok"; break; } continue; }
      if (s.startsWith(".")) {
        const abs = path.resolve(path.dirname(path.join(base[n], e.source)), s);
        const cand = [abs, abs.replace(/\.(m|c)?js$/, ".ts"), abs.replace(/\.js$/, ".tsx")];
        for (const c of cand) for (const x of exts) { if (path.join(base[n], tgt) === c + x) verdict = "ok"; }
        if (verdict === "ok") break;
      }
    }
    if (verdict === "ok") ok++; else bad.push({ src: e.source, line: e.attrs.line, target: tgt, specs: specs.slice(0, 3), l: line.trim().slice(0, 100) });
    outRows.push({ repo: n, source: e.source, line: e.attrs.line, target: tgt, verdict });
  }
  console.log(n, "edges", es.length, "k", k, "auto-ok", ok, "/50");
  for (const b of bad) console.log("  CHECK", JSON.stringify(b));
}
fs.writeFileSync("imports-precision-sample.json", JSON.stringify(outRows, null, 1));
