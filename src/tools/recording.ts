// One wrapper around registerTool gives every tool its request context (signal, tool name, day folder, files
// written) and, when a call wrote output files, appends the call's line to the day's record. The tools themselves
// are unchanged, their definitions and results are unchanged: the agent never sees the record.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { buildRecord, repoRef } from '../record.ts';
import { requestStore, runRequest } from '../request-context.ts';
import type { Sandbox } from '../sandbox.ts';

interface Extra {
  signal?: AbortSignal;
}
type Callback = (...a: unknown[]) => Promise<unknown>;
type Register = (name: string, config: unknown, cb: Callback) => unknown;

const errorCode = (r: unknown): string | undefined => {
  const e = (r as { structuredContent?: { error?: { code?: unknown } } } | undefined)
    ?.structuredContent?.error?.code;
  return typeof e === 'string' ? e : undefined;
};

export function withRecording(server: McpServer, sandbox: Sandbox): McpServer {
  const original = server.registerTool.bind(server) as unknown as Register;
  (server as unknown as { registerTool: Register }).registerTool = (name, config, cb) => {
    // the SDK calls a handler as (args, extra) when the tool has an input schema and as (extra) when it has none
    const hasArgs = !!(config as { inputSchema?: unknown } | undefined)?.inputSchema;
    return original(name, config, (...a: unknown[]) => {
      const args = hasArgs ? a[0] : undefined;
      const extra = (hasArgs ? a[1] : a[0]) as Extra | undefined;
      return runRequest({ signal: extra?.signal, tool: name }, async () => {
        const t0 = Date.now();
        const result = await cb(...a);
        if (sandbox.recording) record(server, sandbox, name, args, result, Date.now() - t0);
        return result;
      });
    });
  };
  return server;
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
        }),
      ),
    );
  } catch {
    // dropped
  }
}
