---
description: Commit graph and churn of a repository
argument-hint: [path] [max commits]
---

Call analyze_git on: $ARGUMENTS (default: current directory, maxCommits 200, authors name). Report the most-changed files, the busiest authors and the truncation flags (partial clone, shallow history), and the file paths. Author emails are never shown.
