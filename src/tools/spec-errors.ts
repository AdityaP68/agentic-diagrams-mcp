// Structured INVALID_INPUT for spec issues; its own file so the render tools of single kinds can use it without a cycle.
import type { Issue } from '../diagrams/index.ts';
import { DiagramError } from '../errors.ts';

const specPath = (p: string): string =>
  p === '(root)' ? 'spec' : p === 'kind' ? 'kind' : 'spec.' + p;

/** Structured INVALID_INPUT from spec issues (path, expected, got per issue; the first one is the headline). */
export function invalidSpec(kind: string, issues: Issue[]): DiagramError {
  const first = issues[0];
  return new DiagramError(
    'INVALID_INPUT',
    'Invalid ' +
      kind +
      ' spec: ' +
      issues.length +
      ' issue(s); first at ' +
      first?.path +
      ': ' +
      (first?.hint ?? first?.expected),
    first
      ? {
          path: specPath(first.path),
          expected: first.expected,
          got: first.got,
          ...(first.hint ? { hint: first.hint } : {}),
        }
      : {},
    issues.map((i) => ({
      path: specPath(i.path),
      expected: i.expected,
      got: i.got,
      ...(i.hint ? { hint: i.hint } : {}),
    })),
  );
}
