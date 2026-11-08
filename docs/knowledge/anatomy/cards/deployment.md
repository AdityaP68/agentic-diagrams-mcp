# Anatomy card: deployment

Kind id: `deployment`. Audiences: ops, engineer. Scenario: `auth-order-deployment`. Sources: README ids in brackets; "proposal" means ours.

## Question

What runs where (environments, regions, zones, clusters, hosts), how traffic gets in, and what happens when a part fails?

Pick another kind when:

- the reader needs what each part does and how parts talk: `architecture-containers`;
- the reader needs who publishes and consumes which events: `event-driven-map`;
- the reader needs the steps of an incident response: `business-process-lanes` or `org-chart-and-raci`.

## Elements

Required:

- The environment named (production, staging) in the title or a top boundary [6][1].
- Regions, zones and clusters or hosts as nested boundaries [6].
- Each deployed container mapped onto the node that runs it [6].
- The ingress path from the outside to the first service [proposal].
- Replication between stores or brokers, with direction [proposal].
- Replica counts and scaling notes on deployed containers [proposal].
- The failover path marked [proposal].
- A legend for shapes, line styles and icons used [2].

Recommended:

- Backups and their target location [proposal].
- Health checks or DNS failover rules as notes on the ingress [proposal].
- Vendor icons, only official and unaltered, supplied by the user [4][4c].
- Namespaces as an inner boundary level [proposal].

Forbidden:

- Business flows or event names as the main content (that is another kind) [6] (proposal).
- Altered vendor icons (cropped, flipped, rotated, recoloured) [4c].
- Secrets, IP addresses or hostnames copied from real config [proposal].
- More than one environment without a boundary per environment [proposal].

## Notation

| element or relation         | drawn as                                                        | source          |
| --------------------------- | --------------------------------------------------------------- | --------------- |
| region, zone, cluster, host | nested tinted enclosures with a label tab, darker when deeper   | [6][27b]        |
| deployed container          | box with name, `x3` replica badge and scaling note              | [6] (proposal)  |
| managed store               | cylinder with role tag (primary, replica)                       | proposal        |
| load balancer, CDN, DNS     | small rounded box with type tag, or user-supplied vendor icon   | [4] (proposal)  |
| traffic                     | solid arrow from ingress inward                                 | proposal        |
| replication                 | double-line or bold dashed arrow, label "streaming replication" | proposal        |
| failover                    | dashed arrow with a "failover" tag, not colour alone            | [30] (proposal) |

Reading direction: outside (users, CDN) at the top, regions side by side with the primary on the left; traffic flows downward [proposal].

## Title

Pattern: `<system> in <environment>: <what survives which failure>`. Example: "Order platform in production: eu-central takes over by DNS when eu-west fails".

## Density

| audience | max nodes | max edges | source                     |
| -------- | --------- | --------- | -------------------------- |
| ops      | 25        | 30        | proposal (profile default) |
| engineer | 20        | 25        | proposal (profile default) |

Nodes are non-boundary elements; boundary nesting depth is limited by `deployment-nesting-depth`.

## Content checks

- `deployment-container-on-node`: every deployed element sits inside at least one boundary of type region, zone, cluster or host.
- `deployment-environment-named`: the title or a top-level boundary names an environment.
- `deployment-failover-marked`: when the spec has more than one region, at least one relation has mode `failover`.
- `deployment-ingress-present`: at least one relation starts outside every region boundary and ends inside one.
- `deployment-nesting-depth`: boundary nesting depth is at most 4.
- `deployment-replication-directed`: every relation with mode `replication` is one-directional and joins two elements of the same type.
- `deployment-scaling-stated`: every element of type service or app has a `replicas` attribute (warning).

## Good example

```text
title: "Order platform in production: eu-central takes over by DNS when eu-west fails"
audience: ops
outside: CDN -> DNS health check
boundary eu-west (primary) > cluster > zones a,b,c (one band) > namespaces orders, platform
  orders: Order service x3 (CPU autoscale), Payment service x3, Inventory service x3
  platform: Workflow engine x2, Event broker 3 nodes
  PostgreSQL primary
boundary eu-central (standby): same layout, PostgreSQL replica
relations:
  CDN -> eu-west load balancer "traffic"
  CDN -> eu-central load balancer "failover" (dashed, tagged)
  PostgreSQL primary -> PostgreSQL replica "streaming replication"
  Event broker eu-west -> Event broker eu-central "bridge, messages replicated"
  both PostgreSQL -> Object storage (third region) "nightly snapshot"
```

## Bad example

```text
title: "Infrastructure"
nodes: 40 boxes, one per pod, no regions; AWS icons recoloured to match the theme
relations: none between regions
```

Wrong: no environment or regions; pods instead of deployed containers with replica counts; failover and replication missing; altered vendor icons; 40 nodes exceed the ops limit.

## What today's renderer cannot draw

- Replica and scaling badges on nodes.
- Replication and failover line styles (only one solid edge style).
- Cylinder for stores and small shapes for load balancer, CDN, DNS.
- Boundary tint by depth with a label tab (nesting itself works with ELK).
- A legend built from the types used.
- An action-title bar.

## Machine-readable

```json
{
  "kind": "deployment",
  "question": "What runs where, how does traffic get in, and what happens when a part fails?",
  "required": [
    "environment-named",
    "nested-regions-zones-clusters",
    "containers-mapped-to-nodes",
    "ingress-path",
    "replication-with-direction",
    "replicas-and-scaling",
    "failover-path",
    "legend"
  ],
  "recommended": ["backups", "health-check-notes", "official-unaltered-vendor-icons", "namespaces"],
  "forbidden": [
    "business-flows-as-content",
    "altered-vendor-icons",
    "real-secrets-or-addresses",
    "environments-without-boundaries"
  ],
  "density": {
    "engineer": { "maxNodes": 20, "maxEdges": 25, "source": "proposal" },
    "ops": { "maxNodes": 25, "maxEdges": 30, "source": "proposal" }
  },
  "checks": [
    {
      "id": "deployment-container-on-node",
      "rule": "every deployed element sits inside at least one boundary of type region, zone, cluster or host"
    },
    {
      "id": "deployment-environment-named",
      "rule": "the title or a top-level boundary names an environment"
    },
    {
      "id": "deployment-failover-marked",
      "rule": "with more than one region, at least one relation has mode failover"
    },
    {
      "id": "deployment-ingress-present",
      "rule": "at least one relation starts outside every region boundary and ends inside one"
    },
    { "id": "deployment-nesting-depth", "rule": "boundary nesting depth is at most 4" },
    {
      "id": "deployment-replication-directed",
      "rule": "every replication relation is one-directional and joins two elements of the same type"
    },
    {
      "id": "deployment-scaling-stated",
      "rule": "every service or app element has a replicas attribute (warning)"
    }
  ]
}
```
