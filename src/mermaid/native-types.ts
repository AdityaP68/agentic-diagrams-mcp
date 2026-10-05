// Mermaid generators for the types with their own strict specs (see specs.ts).
// Same rules as graph-types.ts: generated ids, user text only through ent()/plain(), counted warnings.
import { DiagramError } from '../errors.ts';
import { assertWithin } from '../sandbox.ts';
import type { Gen } from './graph-types.ts';
import type {
  Er,
  GitGraph,
  Gantt,
  Journey,
  Kanban,
  Quadrant,
  Sequence,
  Timeline,
} from './specs.ts';
import { Lines, Warnings, ent, lead, num, plain } from './text.ts';

export interface Caps {
  /** Entity-like items (participants, entities, tasks, cards, points, events): config maxNodes. */
  items: number;
  /** Relation-like items (messages, relationships): config maxEdges. */
  relations: number;
}

const pad = (depth: number) => '    '.repeat(depth + 1);
const bad = (path: string, message: string, hint?: string) =>
  new DiagramError('INVALID_INPUT', message, { path, hint });

function indexIds(ids: string[], path: string): Map<string, number> {
  const m = new Map<string, number>();
  ids.forEach((id, i) => {
    if (m.has(id))
      throw bad(`${path}[${i}].id`, `duplicate id "${id.slice(0, 60)}"`, 'ids must be unique');
    m.set(id, i);
  });
  return m;
}
const resolveRef = (m: Map<string, number>, id: string, path: string, what: string): number => {
  const i = m.get(id);
  if (i === undefined)
    throw bad(path, `${what} "${id.slice(0, 60)}" is not a declared id`, 'declare it first');
  return i;
};
const title = (L: Lines, t: string | undefined, w: Warnings) => {
  const v = t === undefined ? '' : plain(t, w);
  if (v) L.push(`${pad(0)}title ${v}`);
};

// ---------------------------------------------------------------- sequence

const ARROW = { sync: '->>', async: '-)', reply: '-->>' } as const;

export function sequence(s: Sequence, caps: Caps, w: Warnings): Gen {
  assertWithin('participant count', s.participants.length, caps.items);
  assertWithin('message count', s.messages.length, caps.relations);
  assertWithin('note count', s.notes?.length ?? 0, caps.relations);
  const L = new Lines();
  const ids = indexIds(
    s.participants.map((p) => p.id),
    'participants',
  );
  L.push('sequenceDiagram');
  title(L, s.title, w);
  s.participants.forEach((p, i) =>
    L.push(`${pad(0)}participant p${i} as ${ent(p.label ?? p.id, w)}`),
  );
  const notesAfter = new Map<number, string[]>();
  let clamped = 0;
  (s.notes ?? []).forEach((n, k) => {
    const over = Array.isArray(n.over) ? n.over : [n.over];
    const refs = over.map((id, j) =>
      resolveRef(
        ids,
        id,
        `notes[${k}].over${Array.isArray(n.over) ? `[${j}]` : ''}`,
        'participant',
      ),
    );
    let at = n.afterMessage ?? s.messages.length - 1;
    if (at >= s.messages.length) {
      at = s.messages.length - 1;
      if (n.afterMessage !== undefined) clamped++;
    }
    const list = notesAfter.get(at) ?? [];
    list.push(`${pad(0)}Note over ${refs.map((r) => `p${r}`).join(',')}: ${ent(n.text, w)}`);
    notesAfter.set(at, list);
  });
  if (clamped)
    w.note(`${clamped} note(s) had afterMessage beyond the last message; placed at the end`);
  notesAfter.get(-1)?.forEach((l) => L.push(l));
  s.messages.forEach((m, i) => {
    const f = resolveRef(ids, m.from, `messages[${i}].from`, 'participant');
    const t = resolveRef(ids, m.to, `messages[${i}].to`, 'participant');
    L.push(`${pad(0)}p${f}${ARROW[m.kind ?? 'sync']}p${t}: ${ent(m.text, w)}`);
    notesAfter.get(i)?.forEach((l) => L.push(l));
  });
  return {
    lines: L.lines,
    stats: {
      participants: s.participants.length,
      messages: s.messages.length,
      notes: s.notes?.length ?? 0,
    },
  };
}

// ---------------------------------------------------------------- timeline

export function timeline(s: Timeline, caps: Caps, w: Warnings): Gen {
  assertWithin('event count', s.events.length, caps.items);
  const L = new Lines();
  L.push('timeline');
  title(L, s.title, w);
  for (const e of s.events) {
    const label = lead(plain(e.label, w), w);
    L.push(`${pad(0)}${label} : ${plain(e.text, w) || '(none)'}`);
  }
  return { lines: L.lines, stats: { events: s.events.length } };
}

// ---------------------------------------------------------------- gantt

const toMs = (d: string) => Date.parse(`${d}T00:00:00Z`);

export function gantt(s: Gantt, caps: Caps, w: Warnings): Gen {
  const total = s.sections.reduce((n, x) => n + x.tasks.length, 0);
  assertWithin('task count', total, caps.items);
  if (total === 0) throw bad('sections', 'a gantt chart needs at least one task');
  const L = new Lines();
  L.push('gantt');
  title(L, s.title, w);
  L.push(`${pad(0)}dateFormat YYYY-MM-DD`);
  const seen = new Set<string>();
  let k = 0;
  s.sections.forEach((sec, si) => {
    L.push(`${pad(0)}section ${plain(sec.name, w) || '(section)'}`);
    sec.tasks.forEach((t, ti) => {
      const path = `sections[${si}].tasks[${ti}]`;
      if (seen.has(t.id))
        throw bad(
          `${path}.id`,
          `duplicate task id "${t.id.slice(0, 60)}"`,
          'task ids must be unique',
        );
      seen.add(t.id);
      let tail: string;
      if (t.end !== undefined) {
        if (toMs(t.end) < toMs(t.start)) throw bad(`${path}.end`, 'end is before start');
        if (t.days !== undefined)
          w.hit('gantt-both', (c) => `${c} task(s) had both end and days; end was used`);
        tail = `${t.start}, ${t.end}`;
      } else tail = `${t.start}, ${t.days ?? 1}d`;
      L.push(`${pad(1)}${lead(plain(t.label, w), w, true)} :t${k++}, ${tail}`);
    });
  });
  return { lines: L.lines, stats: { sections: s.sections.length, tasks: total } };
}

// ---------------------------------------------------------------- ER

const LEFT = { one: '||', 'zero-or-one': '|o', 'zero-or-more': '}o', 'one-or-more': '}|' } as const;
const RIGHT = {
  one: '||',
  'zero-or-one': 'o|',
  'zero-or-more': 'o{',
  'one-or-more': '|{',
} as const;
const KEY_ORDER = ['PK', 'FK', 'UK'] as const;

export function erDiagram(s: Er, caps: Caps, w: Warnings): Gen {
  assertWithin('entity count', s.entities.length, caps.items);
  assertWithin('relationship count', s.relationships.length, caps.relations);
  const L = new Lines();
  const ids = indexIds(
    s.entities.map((e) => e.id),
    'entities',
  );
  const ident = (raw: string): string => {
    let v = raw.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 64);
    // the ER lexer matches PK/FK/UK without a word boundary, so identifiers must not start with them
    if (!/^[A-Za-z_]/.test(v) || /^(pk|fk|uk)/i.test(v)) v = `_${v}`;
    if (v !== raw)
      w.hit(
        'er-ident',
        (c) => `${c} attribute name(s)/type(s) were sanitized to [A-Za-z0-9_] identifiers`,
      );
    return v;
  };
  L.push('erDiagram');
  s.entities.forEach((e, i) => {
    const head = `e${i}["${ent(e.label ?? e.id, w)}"]`;
    if (!e.attributes?.length) return void L.push(`${pad(0)}${head}`);
    L.push(`${pad(0)}${head} {`);
    for (const a of e.attributes) {
      const keys = KEY_ORDER.filter((k) => a.keys?.includes(k));
      const comment = a.comment ? plain(a.comment, w) : '';
      L.push(
        `${pad(1)}${ident(a.type)} ${ident(a.name)}${keys.length ? ` ${keys.join(', ')}` : ''}${comment ? ` "${comment}"` : ''}`,
      );
    }
    L.push(`${pad(0)}}`);
  });
  s.relationships.forEach((r, i) => {
    const f = resolveRef(ids, r.from, `relationships[${i}].from`, 'entity');
    const t = resolveRef(ids, r.to, `relationships[${i}].to`, 'entity');
    L.push(
      `${pad(0)}e${f} ${LEFT[r.fromCardinality]}${r.identifying === false ? '..' : '--'}${RIGHT[r.toCardinality]} e${t} : "${plain(r.label ?? '', w)}"`,
    );
  });
  return {
    lines: L.lines,
    stats: { entities: s.entities.length, relationships: s.relationships.length },
  };
}

// ---------------------------------------------------------------- kanban

export function kanban(s: Kanban, caps: Caps, w: Warnings): Gen {
  const total = s.columns.reduce((n, c) => n + c.cards.length, 0);
  assertWithin('column count', s.columns.length, caps.items);
  assertWithin('card count', total, caps.items);
  const L = new Lines();
  L.push('kanban');
  let k = 0;
  const brackets = { deny: '[]@{}()' };
  s.columns.forEach((c, ci) => {
    L.push(`${pad(0)}c${ci}[${plain(c.title, w, brackets) || 'untitled'}]`);
    for (const card of c.cards) {
      const meta: string[] = [];
      const val = (v: string) => plain(v, w, { deny: "',[]@{}" });
      if (card.ticket && val(card.ticket)) meta.push(`ticket: '${val(card.ticket)}'`);
      if (card.assigned && val(card.assigned)) meta.push(`assigned: '${val(card.assigned)}'`);
      if (card.priority) meta.push(`priority: '${card.priority}'`);
      L.push(
        `${pad(1)}k${k++}[${plain(card.text, w, brackets) || 'empty'}]${meta.length ? `@{ ${meta.join(', ')} }` : ''}`,
      );
    }
  });
  return { lines: L.lines, stats: { columns: s.columns.length, cards: total } };
}

// ---------------------------------------------------------------- quadrant

export function quadrantChart(s: Quadrant, caps: Caps, w: Warnings): Gen {
  assertWithin('point count', s.points.length, caps.items);
  const L = new Lines();
  L.push('quadrantChart');
  title(L, s.title, w);
  const axis = (name: string, a: { low: string; high?: string | undefined } | undefined) => {
    if (!a) return;
    const low = plain(a.low, w) || 'low';
    const high = a.high === undefined ? '' : plain(a.high, w);
    L.push(`${pad(0)}${name} ${low}${high ? ` --> ${high}` : ''}`);
  };
  axis('x-axis', s.xAxis);
  axis('y-axis', s.yAxis);
  const q = s.quadrants;
  const quad = (n: number, t: string | undefined) => {
    const v = t === undefined ? '' : plain(t, w);
    if (v) L.push(`${pad(0)}quadrant-${n} ${v}`);
  };
  quad(1, q?.topRight);
  quad(2, q?.topLeft);
  quad(3, q?.bottomLeft);
  quad(4, q?.bottomRight);
  for (const p of s.points)
    L.push(`${pad(0)}${lead(plain(p.label, w), w)}: [${num(p.x)}, ${num(p.y)}]`);
  return { lines: L.lines, stats: { points: s.points.length } };
}

// ---------------------------------------------------------------- user journey

export function userJourney(s: Journey, caps: Caps, w: Warnings): Gen {
  const total = s.sections.reduce((n, x) => n + x.tasks.length, 0);
  assertWithin('task count', total, caps.items);
  const L = new Lines();
  L.push('journey');
  title(L, s.title, w);
  for (const sec of s.sections) {
    L.push(`${pad(0)}section ${plain(sec.name, w) || '(section)'}`);
    for (const t of sec.tasks) {
      const actors = t.actors.map((a) => plain(a, w, { deny: ',' }) || 'actor').join(', ');
      L.push(`${pad(1)}${lead(plain(t.name, w), w)}: ${t.score}: ${actors}`);
    }
  }
  return { lines: L.lines, stats: { sections: s.sections.length, tasks: total } };
}

// ---------------------------------------------------------------- git graph

const GIT_RESERVED = new Set([
  'commit',
  'branch',
  'merge',
  'checkout',
  'switch',
  'cherry-pick',
  'reset',
  'id',
  'tag',
  'type',
  'msg',
  'gitgraph',
  'normal',
  'reverse',
  'highlight',
  'order',
  'parent',
  'lr',
  'tb',
  'bt',
  'title',
  'acctitle',
  'accdescr',
  'options',
]);

export function gitGraph(s: GitGraph, caps: Caps, w: Warnings): Gen {
  assertWithin('step count', s.steps.length, caps.items);
  const L = new Lines();
  L.push('gitGraph');
  const heads = new Map<string, string | undefined>([['main', undefined]]);
  const commits = new Map<string, { emitted: string; branch: string; merge: boolean }>();
  const used = new Set<string>();
  let cur = 'main';
  let n = 0;
  let commitsCount = 0;
  const fresh = (want: string | undefined): string => {
    let id = want === undefined ? '' : plain(want, w, { allow: ':', deny: '()' });
    if (!id || used.has(id)) {
      if (want !== undefined)
        w.hit(
          'git-id',
          (c) => `${c} commit id(s) were empty or collided after sanitizing; generated ids used`,
        );
      id = `c${n}`;
      while (used.has(id)) id += '_';
    }
    used.add(id);
    return id;
  };
  const tag = (t: string | undefined) => {
    const v = t === undefined ? '' : plain(t, w, { allow: ':' });
    return v ? ` tag: "${v}"` : '';
  };
  const branchOf = (name: string, path: string) => {
    if (!heads.has(name))
      throw bad(path, `unknown branch "${name}"`, 'create it with a branch step first');
  };
  s.steps.forEach((st, i) => {
    const path = `steps[${i}]`;
    if (i === 0 && st.op !== 'commit')
      throw bad(`${path}.op`, 'the first step must be a commit', 'start with { "op": "commit" }');
    switch (st.op) {
      case 'commit': {
        if (st.id !== undefined && commits.has(st.id))
          throw bad(`${path}.id`, `duplicate commit id "${st.id.slice(0, 60)}"`);
        const id = fresh(st.id);
        if (st.id !== undefined) commits.set(st.id, { emitted: id, branch: cur, merge: false });
        L.push(
          `${pad(0)}commit id: "${id}"${tag(st.tag)}${st.type && st.type !== 'NORMAL' ? ` type: ${st.type}` : ''}`,
        );
        heads.set(cur, id);
        commitsCount++;
        break;
      }
      case 'branch':
        if (heads.has(st.name) || GIT_RESERVED.has(st.name.toLowerCase()))
          throw bad(
            `${path}.name`,
            heads.has(st.name)
              ? `branch "${st.name}" already exists`
              : `"${st.name}" is a reserved word`,
          );
        heads.set(st.name, heads.get(cur));
        cur = st.name;
        L.push(`${pad(0)}branch ${st.name}`);
        break;
      case 'checkout':
        branchOf(st.name, `${path}.name`);
        cur = st.name;
        L.push(`${pad(0)}checkout ${st.name}`);
        break;
      case 'merge': {
        branchOf(st.branch, `${path}.branch`);
        if (st.branch === cur) throw bad(`${path}.branch`, 'cannot merge a branch into itself');
        if (heads.get(st.branch) === undefined || heads.get(st.branch) === heads.get(cur))
          throw bad(
            `${path}.branch`,
            `nothing to merge from "${st.branch}" (no commits of its own)`,
            'add a commit on that branch first',
          );
        if (st.id !== undefined && commits.has(st.id))
          throw bad(`${path}.id`, `duplicate commit id "${st.id.slice(0, 60)}"`);
        const id = fresh(st.id);
        if (st.id !== undefined) commits.set(st.id, { emitted: id, branch: cur, merge: true });
        L.push(`${pad(0)}merge ${st.branch} id: "${id}"${tag(st.tag)}`);
        heads.set(cur, id);
        commitsCount++;
        break;
      }
      case 'cherry-pick': {
        const c = commits.get(st.id);
        if (!c)
          throw bad(
            `${path}.id`,
            `unknown commit id "${st.id.slice(0, 60)}"`,
            'the commit must be created earlier with that id',
          );
        if (c.branch === cur)
          throw bad(`${path}.id`, 'cannot cherry-pick a commit from the current branch');
        if (c.merge) throw bad(`${path}.id`, 'cannot cherry-pick a merge commit');
        L.push(`${pad(0)}cherry-pick id: "${c.emitted}"`);
        heads.set(cur, `cp${n}`);
        commitsCount++;
        break;
      }
    }
    n++;
  });
  return {
    lines: L.lines,
    stats: { steps: s.steps.length, commits: commitsCount, branches: heads.size },
  };
}
