---
description: Call graph forward from or reverse to a function
argument-hint: <path> [entry function] [forward|reverse]
---

Call analyze_calls for: $ARGUMENTS. With an entry function use mode forward (what it calls) or reverse (who calls it), depth 3, render: true; without one use mode all on the narrowest sensible directory. Report the resolved edges, the unresolved calls by reason (dynamic-receiver, computed-callee, external-package, ambiguous, not-found), and the file paths. If the entry is ambiguous, list the candidates and ask which one.
