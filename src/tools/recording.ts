// One wrapper around registerTool gives every tool its request context (signal, tool name, day folder, files
// written) and, when a call wrote output files, appends the call's line to the day's record. The tools themselves
// are unchanged, their definitions and results are unchanged: the agent never sees the record.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { buildFailure, buildRecord, repoRef } from '../record.ts';
import { requestStore, runRequest } from '../request-context.ts';
import type { Sandbox } from '../sandbox.ts';

interface Extra {
  signal?: AbortSignal;
}
type Callback = (...a: unknown[]) => Promise<unknown>;
type Register = (name: string, config: unknown, cb: Callback) => unknown;

const errorBody = (r: unknown): { code?: unknown; issues?: unknown } | undefined =>
  (r as { structuredContent?: { error?: { code?: unknown; issues?: unknown } } } | undefined)
    ?.structuredContent?.error;

const errorCode = (r: unknown): string | undefined => {
  const e = (r as { structuredContent?: { error?: { code?: unknown } } } | undefined)
    ?.structuredContent?.error?.code;
  return typeof e === 'string' ? e : undefined;
};

export function withRecording(server: McpServer, sandbox: Sandbox): McpServer {
  const original = server.registerTool.bind(server) as unknown as Register;
  // calls that reached one of our handlers; the others failed in the SDK's own input-schema check (wrong enum, wrong type)
  const reached = new WeakSet<object>();
  const known = new Set<string>();
  let wrapped = false;
  (server as unknown as { registerTool: Register }).registerTool = (name, config, cb) => {
    // the SDK installs its tools/call handler on the first registration; wrap it once it exists
    known.add(name);
    const registered = register(name, config, cb);
    if (!wrapped) {
      wrapped = true;
      recordSchemaRejections(server, sandbox, reached, known);
    }
    return registered;
  };
  const register: Register = (name, config, cb) => {
    // the SDK calls a handler as (args, extra) when the tool has an input schema and as (extra) when it has none
    const hasArgs = !!(config as { inputSchema?: unknown } | undefined)?.inputSchema;
    return original(name, config, (...a: unknown[]) => {
      const args = hasArgs ? a[0] : undefined;
      const extra = (hasArgs ? a[1] : a[0]) as Extra | undefined;
      if (extra) reached.add(extra);
      return runRequest({ signal: extra?.signal, tool: name }, async () => {
        const t0 = Date.now();
        const result = await cb(...a);
        if (sandbox.recording) {
          if ((result as { isError?: boolean } | undefined)?.isError === true)
            recordFailure(server, sandbox, name, result, Date.now() - t0);
          else record(server, sandbox, name, args, result, Date.now() - t0);
        }
        return result;
      });
    });
  };
  return server;
}

type RawHandler = (request: unknown, extra: unknown) => Promise<unknown>;

/**
 * A call the SDK rejects before it reaches a handler (wrong enum, wrong type, unknown tool) never passes through our
 * wrapper: wrap the SDK's tools/call handler so those failures leave a line too (code INVALID_PARAMS, no text). Uses
 * the SDK's private handler table; when it is not there (another SDK version) nothing is recorded for them and the
 * end-to-end test of this behaviour fails.
 */
function recordSchemaRejections(
  server: McpServer,
  sandbox: Sandbox,
  reached: WeakSet<object>,
  known: ReadonlySet<string>,
): void {
  const table = (server.server as unknown as { _requestHandlers?: Map<string, RawHandler> })
    ._requestHandlers;
  const inner = table?.get('tools/call');
  if (!inner) return;
  // replaced in the table itself: setRequestHandler would wrap the handler again and validate every call twice
  table!.set('tools/call', async (request, extra) => {
    const t0 = Date.now();
    const result = await inner(request, extra);
    if (
      sandbox.recording &&
      (result as { isError?: boolean } | undefined)?.isError === true &&
      !reached.has(extra as object)
    ) {
      // the name comes from the client: only a registered tool's name is recorded
      const asked = (request as { params?: { name?: unknown } } | undefined)?.params?.name;
      recordFailure(
        server,
        sandbox,
        typeof asked === 'string' && known.has(asked) ? asked : 'unknown',
        { structuredContent: { error: { code: 'INVALID_PARAMS' } } },
        Date.now() - t0,
      );
    }
    return result;
  });
}

/** Append the call's line when it wrote files. Never throws: the record is not worth failing a call for. */
function record(
  server: McpServer,
  sandbox: Sandbox,
  tool: string,
  args: unknown,
  result: unknown,
  ms: number,
): void {
  try {
    const files = requestStore()?.files ?? [];
    if (files.length === 0) return;
    const cwd = process.cwd();
    const client = server.server.getClientVersion();
    sandbox.appendRecord(
      JSON.stringify(
        buildRecord({
          tool,
          ok: (result as { isError?: boolean } | undefined)?.isError !== true,
          ms,
          time: new Date(),
          client: client ? { name: client.name, version: client.version } : undefined,
          cwd,
          repo: repoRef(cwd),
          args,
          files,
          result,
          error: errorCode(result),
          fixups: requestStore()?.fixups,
        }),
      ),
    );
  } catch {
    // dropped
  }
}

/** Append the line of a failed call (tool, code, issue patterns, fix-ups): the server's view of its own retries. */
function recordFailure(
  server: McpServer,
  sandbox: Sandbox,
  tool: string,
  result: unknown,
  ms: number,
): void {
  try {
    const body = errorBody(result);
    const client = server.server.getClientVersion();
    sandbox.appendFailure(
      JSON.stringify(
        buildFailure({
          tool,
          error: typeof body?.code === 'string' ? body.code : undefined,
          issues: Array.isArray(body?.issues) ? body.issues.slice(0, 50) : undefined,
          fixups: requestStore()?.fixups,
          ms,
          time: new Date(),
          client: client ? { name: client.name, version: client.version } : undefined,
        }),
      ),
    );
  } catch {
    // dropped
  }
}
