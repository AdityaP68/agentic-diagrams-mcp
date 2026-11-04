// Prompts and inputs per task: owner messages, agent-to-agent prompts, skill args and tool inputs, in their own records.
// This is the only place input text is kept. Write/Edit bodies, results and Grep patterns are never copied.
import { scan, sha12, stageForRole } from './read.ts';
import type { PromptKind, PromptRecord, Stage, SubagentInput } from './types.ts';

export interface PromptOptions {
  /** `mcp` (default): MCP tool inputs. `all`: also Bash commands and Write/Edit paths with sizes. */
  inputs?: 'mcp' | 'all';
  task?: string;
  stage?: Stage;
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

export function readPrompts(
  mainText: string,
  subs: SubagentInput[],
  opts: PromptOptions = {},
): PromptRecord[] {
  const s = scan(mainText, subs);
  const all = opts.inputs === 'all';
  const task = opts.task ?? null;
  const out: { rec: PromptRecord; order: number }[] = [];
  let order = 0;
  const push = (
    kind: PromptKind,
    from: string,
    to: string,
    stage: Stage,
    callHash: string | null,
    ts: string | null,
    text: string,
  ): void => {
    out.push({
      order: order++,
      rec: {
        kind,
        from,
        to,
        stage: opts.stage ?? stage,
        task,
        callHash,
        ts,
        hash: sha12(text),
        chars: text.length,
        text,
      },
    });
  };
  const mainStage: Stage = 'generate';
  // owner messages and main-thread calls keep their order in the main file
  const mainCalls = s.calls.filter((c) => c.call.role === 'main');
  const events: { line: number; run: () => void }[] = [];
  for (const o of s.owners)
    events.push({
      line: o.line,
      run: () => push('user', 'owner', 'main', mainStage, null, o.ts, o.text),
    });
  const callEvent = (sc: (typeof s.calls)[number]): { line: number; run: () => void } => ({
    line: sc.line,
    run: () => {
      const c = sc.call;
      const stage = c.stage ?? stageForRole(c.role);
      const input = sc.input;
      const emit = (kind: PromptKind, to: string, text: string): void =>
        push(kind, c.role, to, stage, c.argHash, sc.ts, text);
      switch (c.tool) {
        case 'Agent':
        case 'Task': {
          const p = str(input.prompt);
          if (p !== null) emit('agent-task', str(input.description) ?? 'subagent', p);
          return;
        }
        case 'SendMessage': {
          const m = str(input.message);
          if (m !== null) emit('agent-message', str(input.to) ?? 'agent', m);
          return;
        }
        case 'Skill': {
          const a = str(input.args);
          if (a !== null && a.length > 0) emit('skill-args', str(input.skill) ?? 'skill', a);
          return;
        }
        case 'Bash':
          if (all && str(input.command) !== null)
            emit('tool-input', 'Bash', input.command as string);
          return;
        case 'Edit':
        case 'Write': {
          if (!all) return;
          const body = c.tool === 'Write' ? str(input.content) : str(input.new_string);
          emit(
            'tool-input',
            c.tool,
            JSON.stringify({ file_path: str(input.file_path), chars: body?.length ?? 0 }),
          );
          return;
        }
        default:
          if (c.tool.startsWith('mcp__')) emit('tool-input', c.tool, JSON.stringify(input));
      }
    },
  });
  for (const c of mainCalls) events.push(callEvent(c));
  events.sort((a, b) => a.line - b.line);
  for (const e of events) e.run();
  for (const c of s.calls) if (c.call.role !== 'main') callEvent(c).run();
  return out.sort((a, b) => a.order - b.order).map((x) => x.rec);
}
