// M8 fixtures: one realistic spec per Mermaid type (shared by golden, determinism and e2e tests).
import type { MermaidTypeId } from '../../src/mermaid/index.ts';

const ir = (nodes: unknown[], edges: unknown[] = [], groups: unknown[] = [], meta = {}) => ({
  version: 1,
  directed: true,
  nodes,
  edges,
  groups,
  meta,
});

export const FIXTURES: Record<
  MermaidTypeId,
  { spec: unknown; direction?: 'TB' | 'LR' | 'BT' | 'RL' }
> = {
  flowchart: {
    direction: 'LR',
    spec: ir(
      [
        { id: 'start', label: 'Start', kind: 'start' },
        { id: 'check', label: 'Valid input?', kind: 'decision' },
        { id: 'db', label: 'Users DB', kind: 'database', group: 'backend' },
        { id: 'svc', label: 'Auth service', group: 'backend' },
        { id: 'ext', label: 'Third party', unresolved: true, reason: 'not analyzed' },
      ],
      [
        { source: 'start', target: 'check' },
        { source: 'check', target: 'svc', label: 'yes' },
        { source: 'check', target: 'start', label: 'no', kind: 'dotted' },
        { source: 'svc', target: 'db', kind: 'thick' },
        { source: 'svc', target: 'ext', unresolved: true },
      ],
      [{ id: 'backend', label: 'Backend' }],
    ),
  },
  'state-machine': {
    spec: ir(
      [
        { id: 'init', kind: 'start' },
        { id: 'idle', label: 'Idle' },
        { id: 'busy', label: 'Busy', group: 'work' },
        { id: 'fork', kind: 'fork', group: 'work' },
        { id: 'done', label: 'Done', group: 'work' },
        { id: 'fin', kind: 'end' },
      ],
      [
        { source: 'init', target: 'idle' },
        { source: 'idle', target: 'busy', label: 'start' },
        { source: 'busy', target: 'fork' },
        { source: 'fork', target: 'done', label: 'ok' },
        { source: 'done', target: 'idle', label: 'reset' },
        { source: 'idle', target: 'fin', label: 'shutdown' },
      ],
      [{ id: 'work', label: 'Working' }],
    ),
  },
  'class-diagram': {
    direction: 'LR',
    spec: ir(
      [
        {
          id: 'Animal',
          kind: 'abstract',
          attrs: {
            'field:-name': 'String',
            'method:+speak()': 'void',
            'method:+move(dist: int)': 'bool',
          },
        },
        {
          id: 'Dog',
          attrs: { 'field:+tricks': 'List<String>', 'method:+fetch()': '' },
          group: 'pets',
        },
        { id: 'Walker', kind: 'interface', group: 'pets' },
        { id: 'Owner' },
      ],
      [
        { source: 'Dog', target: 'Animal', kind: 'inherits' },
        { source: 'Dog', target: 'Walker', kind: 'implements' },
        { source: 'Owner', target: 'Dog', kind: 'aggregation', label: 'owns' },
        { source: 'Owner', target: 'Animal', kind: 'uses' },
      ],
      [{ id: 'pets', label: 'Pets' }],
    ),
  },
  'er-diagram': {
    spec: {
      entities: [
        {
          id: 'customer',
          label: 'Customer',
          attributes: [
            { type: 'int', name: 'id', keys: ['PK'] },
            { type: 'string', name: 'email', comment: 'unique login' },
          ],
        },
        {
          id: 'order',
          label: 'Order',
          attributes: [
            { type: 'int', name: 'id', keys: ['PK'] },
            { type: 'int', name: 'customer_id', keys: ['FK'] },
          ],
        },
        { id: 'item', label: 'Line item' },
      ],
      relationships: [
        {
          from: 'customer',
          to: 'order',
          fromCardinality: 'one',
          toCardinality: 'zero-or-more',
          label: 'places',
        },
        {
          from: 'order',
          to: 'item',
          fromCardinality: 'one',
          toCardinality: 'one-or-more',
          identifying: false,
          label: 'contains',
        },
      ],
    },
  },
  'c4-context': {
    spec: ir(
      [
        { id: 'user', label: 'Customer', kind: 'person', attrs: { description: 'Buys things' } },
        {
          id: 'shop',
          label: 'Shop',
          kind: 'system',
          attrs: { description: 'Online store' },
          group: 'co',
        },
        { id: 'pay', label: 'Payments', kind: 'system_ext' },
      ],
      [
        { source: 'user', target: 'shop', label: 'Uses' },
        { source: 'shop', target: 'pay', label: 'Charges', attrs: { technology: 'HTTPS' } },
      ],
      [{ id: 'co', label: 'Our company', attrs: { boundary: 'enterprise' } }],
      { title: 'Shop context' },
    ),
  },
  'c4-container': {
    spec: ir(
      [
        {
          id: 'web',
          label: 'Web app',
          kind: 'container',
          attrs: { technology: 'React', description: 'UI' },
        },
        { id: 'api', label: 'API', kind: 'container', attrs: { technology: 'Node' } },
        { id: 'db', label: 'Database', kind: 'container_db', attrs: { technology: 'Postgres' } },
      ],
      [
        { source: 'web', target: 'api', label: 'Calls', attrs: { technology: 'JSON/HTTPS' } },
        { source: 'api', target: 'db', label: 'Reads and writes' },
      ],
    ),
  },
  'c4-component': {
    spec: ir(
      [
        { id: 'ctl', label: 'Controller', kind: 'component', attrs: { technology: 'Express' } },
        { id: 'svc', label: 'Service', kind: 'component' },
        {
          id: 'mail',
          label: 'Mailer',
          kind: 'component_ext',
          attrs: { description: 'Sends email' },
        },
      ],
      [
        { source: 'ctl', target: 'svc', label: 'Delegates' },
        { source: 'svc', target: 'mail', label: 'Notifies', kind: 'bidirectional' },
      ],
    ),
  },
  sequence: {
    spec: {
      title: 'Login',
      participants: [{ id: 'u', label: 'User' }, { id: 'web', label: 'Web' }, { id: 'api' }],
      messages: [
        { from: 'u', to: 'web', text: 'Open login page' },
        { from: 'web', to: 'api', text: 'POST /login', kind: 'async' },
        { from: 'api', to: 'api', text: 'check password' },
        { from: 'api', to: 'web', text: '200 OK', kind: 'reply' },
      ],
      notes: [
        { over: ['web', 'api'], text: 'TLS enforced', afterMessage: 1 },
        { over: 'u', text: 'done' },
      ],
    },
  },
  timeline: {
    spec: {
      title: 'Company history',
      events: [
        { label: '2019', text: 'Founded' },
        { label: '2021 Q2', text: 'First product' },
        { label: '2023', text: 'Series A' },
      ],
    },
  },
  gantt: {
    spec: {
      title: 'Release plan',
      sections: [
        {
          name: 'Design',
          tasks: [
            { id: 'spec', label: 'Write spec', start: '2025-01-06', end: '2025-01-17' },
            { id: 'review', label: 'Review', start: '2025-01-20', days: 5 },
          ],
        },
        {
          name: 'Build',
          tasks: [{ id: 'impl', label: 'Implement', start: '2025-01-27', days: 20 }],
        },
      ],
    },
  },
  roadmap: {
    spec: {
      title: 'Roadmap',
      sections: [
        { name: 'Now', tasks: [{ id: 'a', label: 'Core export', start: '2025-03-01', days: 30 }] },
        {
          name: 'Next',
          tasks: [{ id: 'b', label: 'Chromium render', start: '2025-04-01', end: '2025-05-15' }],
        },
      ],
    },
  },
  kanban: {
    spec: {
      columns: [
        { title: 'To do', cards: [{ text: 'Write docs', priority: 'Low' }] },
        {
          title: 'Doing',
          cards: [
            { text: 'Build exporter', assigned: 'ana', ticket: 'M8-1', priority: 'Very High' },
            { text: 'Review' },
          ],
        },
        { title: 'Done', cards: [] },
      ],
    },
  },
  'quadrant-chart': {
    spec: {
      title: 'Reach and engagement',
      xAxis: { low: 'Low reach', high: 'High reach' },
      yAxis: { low: 'Low engagement', high: 'High engagement' },
      quadrants: {
        topRight: 'Expand',
        topLeft: 'Promote',
        bottomLeft: 'Re-evaluate',
        bottomRight: 'Improve',
      },
      points: [
        { label: 'Campaign A', x: 0.3, y: 0.6 },
        { label: 'Campaign B', x: 0.75, y: 0.8 },
        { label: 'Campaign C', x: 0, y: 1 },
      ],
    },
  },
  'user-journey': {
    spec: {
      title: 'Working day',
      sections: [
        {
          name: 'Go to work',
          tasks: [
            { name: 'Make tea', score: 5, actors: ['Me'] },
            { name: 'Commute', score: 2, actors: ['Me', 'Cat'] },
          ],
        },
        { name: 'Work', tasks: [{ name: 'Stand-up', score: 3, actors: ['Me'] }] },
      ],
    },
  },
  'mind-map': {
    spec: ir(
      [
        { id: 'root', label: 'Project' },
        { id: 'a', label: 'Plan' },
        { id: 'a1', label: 'Scope' },
        { id: 'a2', label: 'Budget' },
        { id: 'b', label: 'Build' },
      ],
      [
        { source: 'root', target: 'a' },
        { source: 'a', target: 'a1' },
        { source: 'a', target: 'a2' },
        { source: 'root', target: 'b' },
      ],
    ),
  },
  'git-graph': {
    spec: {
      steps: [
        { op: 'commit', id: 'init' },
        { op: 'branch', name: 'develop' },
        { op: 'commit', id: 'feat-1', tag: 'v0.1' },
        { op: 'checkout', name: 'main' },
        { op: 'commit', id: 'hotfix', type: 'HIGHLIGHT' },
        { op: 'checkout', name: 'develop' },
        { op: 'cherry-pick', id: 'hotfix' },
        { op: 'merge', branch: 'main', id: 'sync' },
      ],
    },
  },
};
