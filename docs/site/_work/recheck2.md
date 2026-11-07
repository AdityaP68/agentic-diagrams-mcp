# Second re-check: five sentences

Check each against the code. Read only the files named. Do not write any file; return the verdicts (confirmed | wrong | unverifiable, file:line evidence, correct wording if wrong) in your final report.

1. overview/index.md, glossary "Sandbox": exceptions are (a) settings file and working folder's `.git` files read directly, (b) analyze_git writes a small private git folder (settings and checked branch list, not a copy of the history) in the system temp folder and deletes it. Code: src/config.ts, src/record.ts, src/gitlog/exec.ts, src/gitlog/analyze.ts.
2. architecture/concepts.md, first paragraph: the daily record reads `.git` files without the Sandbox, to note branch and commit, follows `gitdir:` only if it points to a folder under a `.git` segment that has a HEAD. Code: src/record.ts:300-400.
3. architecture/context.md, output-directory bullet: analyze_git "writes a small private git folder (a clean config, HEAD and the list of checked branches and tags; the history itself is read in place) in the system's temporary folder and deletes it afterwards". Code: src/gitlog/exec.ts, src/gitlog/analyze.ts.
4. parts/modules.md, front-door bullet: the program reads its own shipped files, the settings file and, for its daily record, the working folder's `.git` files directly. Code: src/record.ts, src/config.ts.
5. architecture/concepts.md: shipped files read directly: fonts, WebAssembly, syntax notes at src/render/index.ts:3 and src/authoring/guides.ts:3. Open those two files only.
