# Pitfalls

- Repo path contains spaces: always quote paths in scripts, hooks and NODE_OPTIONS.
- BSD sed (macOS) differs from GNU; prefer node/python for scripted edits.
- ESLint flat config: node globals are declared in eslint.config.js (no `globals` dep).
