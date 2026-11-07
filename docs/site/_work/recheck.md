# Re-check list (round 2): sentences corrected after the fact-check

Check each against the code. Pages are under docs/site/sections/. Read only the named folders and files; no whole-tree Glob or Grep.

1. architecture/ir.md, "Hard caps" bullet: analyze_calls and analyze_types default to 5,000 nodes; analyze_imports, query_graph and transform_graph use only the hard caps. (src/config.ts, the tool files under src/)
2. overview/index.md, "Settings" bullet: same node-limit sentence.
3. overview/index.md, glossary entry "Sandbox": exception for the analyze_git temporary copy.
4. architecture/concepts.md, first paragraph: direct reads of shipped files, the config file, and the git history reader reading `.git` files without the Sandbox (src/record.ts:320-398, `gitdir:` handling).
5. architecture/context.md, output-directory bullet and its claim-table row: two write paths (`writeOutFile`, `appendLine`) and the analyze_git temporary copy (src/gitlog/exec.ts:62-80).
6. parts/config-and-scripts.md, "Seven are read": the environment variable list (complete? each described correctly? includes DIAGRAM_MCP_GIT).
7. parts/modules.md: "about 26 sub-folders"; front-door bullet; the sentence about two folders with build-stage codes (src/m7a, src/render/m5).
8. architecture/blocks.md: the sentence naming the two folders with build-stage codes.

Output: docs/site/_reports/facts-recheck.json, same shape as facts-round2.json, one entry per claim: verdict (right | wrong | unverifiable), evidence as file:line, and for wrong ones the correct statement.
