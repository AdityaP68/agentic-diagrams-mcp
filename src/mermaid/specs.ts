// Strict input specs for the Mermaid types that are not Graph IR based. Unknown keys are rejected.
// `sequence`, `timeline` and `gantt` are a SHARED CONTRACT with the custom SVG renderers (M6): same JSON shapes.
import { z } from 'zod';

const MAX_ITEMS = 200_000;
const noControl = (v: string) =>
  ![...v].some((c) => {
    const k = c.codePointAt(0)!;
    return k < 0x20 || k === 0x7f || k === 0x2028 || k === 0x2029;
  });
const Id = z
  .string()
  .min(1)
  .max(128)
  .refine(noControl, { message: 'id must not contain control characters' });
const Text = z.string().max(2_000);
const Name = z.string().min(1).max(2_000);

const dateOk = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === v && Number(m[1]) >= 1;
};
const IsoDate = z.string().refine(dateOk, { message: 'expected a real date, YYYY-MM-DD' });

export const SequenceSpec = z.strictObject({
  title: Text.optional(),
  participants: z
    .array(z.strictObject({ id: Id, label: Text.optional() }))
    .min(1)
    .max(MAX_ITEMS),
  messages: z
    .array(
      z.strictObject({
        from: Id,
        to: Id,
        text: Text,
        kind: z.enum(['sync', 'async', 'reply']).optional(),
      }),
    )
    .max(MAX_ITEMS),
  notes: z
    .array(
      z.strictObject({
        over: z.union([Id, z.tuple([Id, Id])]),
        text: Text,
        /** Extra (optional): 0-based message index the note follows; default after the last message. */
        afterMessage: z.number().int().min(0).optional(),
      }),
    )
    .max(MAX_ITEMS)
    .optional(),
});

export const TimelineSpec = z.strictObject({
  title: Text.optional(),
  events: z
    .array(z.strictObject({ label: Text, text: Text }))
    .min(1)
    .max(MAX_ITEMS),
});

export const GanttSpec = z.strictObject({
  title: Text.optional(),
  sections: z
    .array(
      z.strictObject({
        name: Name,
        tasks: z
          .array(
            z.strictObject({
              id: Id,
              label: Text,
              start: IsoDate,
              end: IsoDate.optional(),
              days: z.number().int().min(1).max(36_500).optional(),
            }),
          )
          .max(MAX_ITEMS),
      }),
    )
    .min(1)
    .max(MAX_ITEMS),
});

export const RoadmapSpec = z.union([GanttSpec, TimelineSpec]);

const Card = z.enum(['one', 'zero-or-one', 'zero-or-more', 'one-or-more']);
export const ErSpec = z.strictObject({
  entities: z
    .array(
      z.strictObject({
        id: Id,
        label: Text.optional(),
        attributes: z
          .array(
            z.strictObject({
              type: z.string().min(1).max(128),
              name: z.string().min(1).max(128),
              keys: z
                .array(z.enum(['PK', 'FK', 'UK']))
                .max(3)
                .optional(),
              comment: Text.optional(),
            }),
          )
          .max(500)
          .optional(),
      }),
    )
    .min(1)
    .max(MAX_ITEMS),
  relationships: z
    .array(
      z.strictObject({
        from: Id,
        to: Id,
        fromCardinality: Card,
        toCardinality: Card,
        identifying: z.boolean().optional(),
        label: Text.optional(),
      }),
    )
    .max(MAX_ITEMS)
    .default([]),
});

export const KanbanSpec = z.strictObject({
  columns: z
    .array(
      z.strictObject({
        title: Name,
        cards: z
          .array(
            z.strictObject({
              text: Text,
              assigned: z.string().max(200).optional(),
              ticket: z.string().max(200).optional(),
              priority: z.enum(['Very High', 'High', 'Low', 'Very Low']).optional(),
            }),
          )
          .max(MAX_ITEMS),
      }),
    )
    .min(1)
    .max(MAX_ITEMS),
});

const Unit = z.number().min(0).max(1);
const Axis = z.strictObject({ low: Name, high: Name.optional() });
export const QuadrantSpec = z.strictObject({
  title: Text.optional(),
  xAxis: Axis.optional(),
  yAxis: Axis.optional(),
  /** q1 top-right, q2 top-left, q3 bottom-left, q4 bottom-right (Mermaid numbering). */
  quadrants: z
    .strictObject({
      topRight: Text.optional(),
      topLeft: Text.optional(),
      bottomLeft: Text.optional(),
      bottomRight: Text.optional(),
    })
    .optional(),
  points: z
    .array(z.strictObject({ label: Name, x: Unit, y: Unit }))
    .min(1)
    .max(MAX_ITEMS),
});

export const JourneySpec = z.strictObject({
  title: Text.optional(),
  sections: z
    .array(
      z.strictObject({
        name: Name,
        tasks: z
          .array(
            z.strictObject({
              name: Name,
              score: z.number().int().min(1).max(5),
              actors: z.array(Name).min(1).max(50),
            }),
          )
          .max(MAX_ITEMS),
      }),
    )
    .min(1)
    .max(MAX_ITEMS),
});

// Branch names are identifiers in gitGraph, so they cannot be escaped: strict pattern instead.
export const BRANCH_NAME = /^[A-Za-z][A-Za-z0-9_-]{0,47}$/;
const Branch = z.string().regex(BRANCH_NAME, {
  message: 'branch names must match ^[A-Za-z][A-Za-z0-9_-]{0,47}$ (they are Mermaid identifiers)',
});
const CommitType = z.enum(['NORMAL', 'REVERSE', 'HIGHLIGHT']);
export const GitGraphSpec = z.strictObject({
  steps: z
    .array(
      z.discriminatedUnion('op', [
        z.strictObject({
          op: z.literal('commit'),
          id: Id.optional(),
          tag: z.string().max(200).optional(),
          type: CommitType.optional(),
        }),
        z.strictObject({ op: z.literal('branch'), name: Branch }),
        z.strictObject({ op: z.literal('checkout'), name: Branch }),
        z.strictObject({
          op: z.literal('merge'),
          branch: Branch,
          id: Id.optional(),
          tag: z.string().max(200).optional(),
        }),
        z.strictObject({ op: z.literal('cherry-pick'), id: Id }),
      ]),
    )
    .min(1)
    .max(MAX_ITEMS),
});

export type Sequence = z.infer<typeof SequenceSpec>;
export type Timeline = z.infer<typeof TimelineSpec>;
export type Gantt = z.infer<typeof GanttSpec>;
export type Er = z.infer<typeof ErSpec>;
export type Kanban = z.infer<typeof KanbanSpec>;
export type Quadrant = z.infer<typeof QuadrantSpec>;
export type Journey = z.infer<typeof JourneySpec>;
export type GitGraph = z.infer<typeof GitGraphSpec>;
