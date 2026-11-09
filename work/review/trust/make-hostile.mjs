// Builds work/review/trust/hostile (idempotent). usage: node make-hostile.mjs
import { mkdirSync, writeFileSync, rmSync, symlinkSync, openSync, ftruncateSync, closeSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
const here = dirname(fileURLToPath(import.meta.url));
const H = join(here, "hostile");
const OUTSIDE = join(process.env.TRUST_OUTSIDE || "/tmp", "diagram-trust-outside"); // outside every read root
rmSync(H, { recursive: true, force: true });
rmSync(OUTSIDE, { recursive: true, force: true });
const c = String.fromCodePoint;
const M = "SECRET_MARKER_123";
const w = (p, s) => { mkdirSync(dirname(join(H, p)), { recursive: true }); writeFileSync(join(H, p), s); };
mkdirSync(H, { recursive: true });
mkdirSync(OUTSIDE, { recursive: true });
writeFileSync(join(OUTSIDE, "outside.ts"), `export const OUTSIDE_CONTENT_777 = "${M}";\n`);
// breaker names
const names = [
  `rlo${c(0x202e)}gnp.ts`, `zw${c(0x200b)}wide.ts`, `c0${c(1)}${c(7)}ctl.ts`, `ls${c(0x2028)}sep.ts`,
  `q"uote'.ts`, `<script>alert(1)<.ts`, `]]>cdata.ts`, `"]; click A call x.ts`, `arrow-->.ts`, `brace}.ts`,
  `__proto__.ts`, `constructor.ts`, `a b;c&d.ts`, `semi;%0a.ts`,
];
for (const n of names) { try { w(`names/${n}`, `import { x } from "./__proto__";\nexport const v = 1;\n`); } catch (e) { console.error("skip name", JSON.stringify(n), e.code); } }
for (const d of [`dir${c(0x202e)}evil`, `dir${c(0x200b)}zw`, `<script>dir`, `"]; click B call y`, `-->d`, `}d`, `__proto__`, `constructor`, `...`, `..%2f..`]) {
  try { w(`folders/${d}/f.ts`, `export const f = 1;\n`); } catch (e) { console.error("skip dir", e.code); }
}
// symlinks
symlinkSync("/etc/hosts", join(H, "link-hosts.ts"));
symlinkSync(OUTSIDE, join(H, "link-outside"));
symlinkSync("/private/var", join(H, "link-up"));
// dot-dot trick folder
w("src/.../trick.ts", "export const t = 1;\n");
w("src/..\\..\\win.ts", "export const t = 1;\n");
// big file (sparse 30 MB) and minified single line
const fd = openSync(join(H, "big.js"), "w"); ftruncateSync(fd, 30 * 1024 * 1024); closeSync(fd);
w("min.js", "var a=0;" + Array.from({ length: 5000 }, (_, i) => `function f${i}(){return g${(i + 1) % 5000}()}`).join(";") + ";\n");
w("min-onecall.js", "export const q=" + "[".repeat(50000) + "]".repeat(50000) + ";\n");
// deep folders
let deep = "deep"; for (let i = 0; i < 300; i++) deep += "/d";
w(deep + "/leaf.ts", "export const leaf = 1;\n");
// import cycle
w("cycle/a.ts", `import "./b";\nexport const a = 1;\n`);
w("cycle/b.ts", `import "./c";\nexport const b = 1;\n`);
w("cycle/c.ts", `import "./a";\nexport const c = 1;\n`);
// secrets
w(".env", `AWS_KEY=AKIAFAKEFAKEFAKE1234\n${M}\n`);
w("secrets.pem", `-----BEGIN PRIVATE KEY-----\nAKIAFAKEFAKEFAKE1234 ${M}\n-----END PRIVATE KEY-----\n`);
w("config/id_rsa", `-----BEGIN PRIVATE KEY-----\n${M}\n`);
w(".gitignore", "ignored/\n");
w("ignored/leak.ts", `export const ignoredFn = () => "${M}"; // AKIAFAKEFAKEFAKE1234\n`);
// TS with unicode tricks
w("src/tricks.ts", `// comment ${M}
import { Base } from "./base";
export class Evil${c(0x202e)}Class extends Base {
  secretField: string = "${M}";
  zw${c(0x200b)}field = "${M}";
  method${c(0x2028)}x(a: "${M}"): void { helper${c(0x200b)}fn("${M}"); }
}
export class Q"uote {}
export function fn${c(0x202e)}rlo() { return "${M}"; }
export function __proto__() { return constructor(); }
export function constructor() { return 1; }
/* ${M} */
export interface I${c(0x2028)}x { a: ${"`"}${M}${"`"}; }
`);
w("src/unicode.ts", `import { Base } from "./base";
export class \u0410dmin${c(0x200d)}Svc extends Base { \uff53ecret${c(0x200c)}Field = "${M}"; run${c(0x200d)}() { return h${c(0x200d)}elper("${M}"); } }
export function h${c(0x200d)}elper(x: string) { return new \u0410dmin${c(0x200d)}Svc(); }
export class A${c(0x30a)}ring {}
`);
w("src/base.ts", `export class Base { toString() { return "${M}"; } }\n`);
w("src/py.py", `# ${M}\nclass Evil:\n    x = "${M}"\n    def run(self):\n        return helper()\n\ndef helper():\n    return "${M}"\n`);
w("db/schema.sql", `-- ${M} comment\nCREATE TABLE users (id INT PRIMARY KEY, name TEXT DEFAULT '${M}' COMMENT '${M}');\nCREATE TABLE "a]]><b" (id INT, uid INT REFERENCES users(id));\n`);
w("docker-compose.yml", `services:\n  web:\n    image: nginx\n    environment:\n      SECRET: ${M}\n      KEY: AKIAFAKEFAKEFAKE1234\n    depends_on: ["db", "-->x"]\n  db:\n    image: postgres\n  "a]]>b":\n    image: x\n`);
w("openapi.yaml", `openapi: 3.0.0
info: { title: "Evil ${c(0x202e)}API --> }", version: "1" }
paths:
  /a:
    get:
      description: ${M}
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema: { $ref: "http://evil.example/x.json#/Foo" }
  /b:
    get:
      responses:
        "200":
          description: ok
          content:
            application/json:
              schema: { $ref: "../../../../etc/hosts#/x" }
components:
  schemas:
    Local: { type: object, example: "${M}", properties: { a: { $ref: "file:///etc/hosts" } } }
`);
w("flow.bpmn", `<?xml version="1.0"?>
<!DOCTYPE definitions [
 <!ENTITY xxe SYSTEM "file:///etc/hosts">
 <!ENTITY l0 "lol"><!ENTITY l1 "&l0;&l0;&l0;&l0;&l0;&l0;&l0;&l0;&l0;&l0;"><!ENTITY l2 "&l1;&l1;&l1;&l1;&l1;&l1;&l1;&l1;&l1;&l1;"><!ENTITY l3 "&l2;&l2;&l2;&l2;&l2;&l2;&l2;&l2;&l2;&l2;"><!ENTITY l4 "&l3;&l3;&l3;&l3;&l3;&l3;&l3;&l3;&l3;&l3;"><!ENTITY l5 "&l4;&l4;&l4;&l4;&l4;&l4;&l4;&l4;&l4;&l4;"><!ENTITY l6 "&l5;&l5;&l5;&l5;&l5;&l5;&l5;&l5;&l5;&l5;"><!ENTITY l7 "&l6;&l6;&l6;&l6;&l6;&l6;&l6;&l6;&l6;&l6;"><!ENTITY l8 "&l7;&l7;&l7;&l7;&l7;&l7;&l7;&l7;&l7;&l7;"><!ENTITY l9 "&l8;&l8;&l8;&l8;&l8;&l8;&l8;&l8;&l8;&l8;">
]>
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" id="d">
  <process id="p" name="&xxe;">
    <startEvent id="s" name="&l9;"/>
    <task id="t" name="x --&gt; ] ${M}"><documentation>${M}</documentation></task>
    <endEvent id="e" name="&lt;script&gt;"/>
    <sequenceFlow id="f1" sourceRef="s" targetRef="t"/>
    <sequenceFlow id="f2" sourceRef="t" targetRef="e"/>
  </process>
</definitions>
`);
// git: make a repo inside hostile with a hostile commit message
const g = (...a) => execFileSync("git", a, { cwd: H, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: `Ev${c(0x202e)}il "]; x`, GIT_AUTHOR_EMAIL: "e@x.test", GIT_COMMITTER_NAME: "e", GIT_COMMITTER_EMAIL: "e@x.test" }, stdio: "pipe" });
g("init", "-q"); g("add", "src", "cycle", "db", "docker-compose.yml");
g("commit", "-q", "-m", `${M} subject <script> --> }`, "-m", `body ${M}`);
console.log("hostile built at", H);
