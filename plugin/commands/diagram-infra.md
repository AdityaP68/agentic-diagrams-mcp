---
description: Docker Compose, Kubernetes, Helm, Terraform or CI topology
argument-hint: [path]
---

Call analyze_infra with render: "both" on: $ARGUMENTS (default: current directory). Report the services, workloads or jobs found and how they depend on each other, unresolved references (remote charts, modules, includes) by reason, and the file paths. Env values and secrets are never shown.
