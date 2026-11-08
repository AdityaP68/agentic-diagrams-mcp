// Review driver: calls the real server over stdio for each case and records what the model would get back.
// usage: node review-driver.mjs <repoRoot> <outDir> <cases.mjs> [style]
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  statSync,
} from "node:fs";
import { join, delimiter } from "node:path";
import { homedir } from "node:os";

const [root, outDir, casesPath, style = "classic"] = process.argv.slice(2);
const req = createRequire(join(root, "package.json"));
const { Client } = await import(
  pathToFileURL(req.resolve("@modelcontextprotocol/sdk/client/index.js")).href
);
const { StdioClientTransport } = await import(
  pathToFileURL(req.resolve("@modelcontextprotocol/sdk/client/stdio.js")).href
);
const cases = (await import(pathToFileURL(casesPath).href)).default;
mkdirSync(outDir, { recursive: true });

const env = {};
for (const [k, v] of Object.entries(process.env))
  if (v !== undefined && k !== "NODE_OPTIONS") env[k] = v;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(root, "bin/diagram-mcp.mjs")],
  env: {
    ...env,
    DIAGRAM_MCP_OUT_DIR: outDir,
    DIAGRAM_MCP_OUT_LAYOUT: "flat",
    DIAGRAM_MCP_READ_ROOTS: [root, join(homedir(), "trial-repos")].join(
      delimiter,
    ),
    DIAGRAM_MCP_STYLE: style,
  },
  cwd: root,
});
const client = new Client({ name: "review", version: "0.0.0" });
await client.connect(transport);

const pngSize = (p) => {
  const b = readFileSync(p);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};
const results = [];
for (const c of cases) {
  const before = new Set(readdirSync(outDir));
  const t0 = Date.now();
  let r,
    err = "";
  try {
    r = await client.callTool(
      { name: c.tool, arguments: { preview: false, ...c.args } },
      undefined,
      { timeout: 180_000 },
    );
  } catch (e) {
    err = "protocol: " + e.message.slice(0, 120);
  }
  const ms = Date.now() - t0;
  const sc = r?.structuredContent ?? {};
  if (r?.isError) err = (r?.content?.find?.((x) => x.type === 'text')?.text ?? JSON.stringify(sc)).slice(0, 400);
  const added = readdirSync(outDir).filter((f) => !before.has(f));
  const pngs = added
    .filter((f) => f.endsWith(".png"))
    .map((f) => {
      const [w, h] = pngSize(join(outDir, f));
      return { file: f, w, h };
    });
  const text = r?.content?.find?.((x) => x.type === "text")?.text ?? "";
  const render = sc.render ?? sc.renders ?? undefined;
  results.push({
    id: c.id,
    tool: c.tool,
    ok: !r?.isError && !err,
    err,
    ms,
    argBytes: JSON.stringify(c.args).length,
    textChars: text.length,
    files: added.filter((f) => !f.endsWith(".png")),
    pngs,
    status: render?.status ?? sc.status,
    warnings: sc.warnings ?? render?.warnings,
    truncated: sc.truncated,
    stats: sc.stats ?? render?.stats,
    summary: sc.summary,
    text: text.slice(0, 2500),
  });
  process.stderr.write(
    `${c.id}: ${err ? "ERR " + err.slice(0, 160) : "ok"} ${ms}ms ${pngs.map((p) => p.w + "x" + p.h).join(",")}\n`,
  );
}
writeFileSync(
  join(
    outDir,
    `results-${casesPath.split("/").pop().replace(".mjs", "")}.json`,
  ),
  JSON.stringify(results, null, 1),
);
await client.close();
