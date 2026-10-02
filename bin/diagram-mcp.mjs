#!/usr/bin/env node
// Launcher. Installs the zero-egress guard BEFORE any dependency is loaded, so enforcement does not depend
// on how Claude Code (or anything else) starts the server. Escape hatch intentionally does not exist.
import { createRequire } from 'node:module';

createRequire(import.meta.url)('../scripts/no-network.cjs');
await import('../dist/index.js');
