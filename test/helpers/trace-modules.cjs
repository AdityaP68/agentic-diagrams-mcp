'use strict';
// Test-only: logs every module specifier resolved (ESM and CJS) with its parent, to DIAGRAM_MCP_MODULE_LOG.
// Used to prove the stdio path never loads HTTP/auth/SSE packages.
const fs = require('node:fs');
const { registerHooks } = require('node:module');

const log = process.env.DIAGRAM_MCP_MODULE_LOG;
if (log && typeof registerHooks === 'function') {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        fs.appendFileSync(log, `${context.parentURL ?? ''}\t${specifier}\n`);
      } catch {
        /* ignore */
      }
      return nextResolve(specifier, context);
    },
  });
}
