# Picture comprehension grades

Judge produced 19 sets (not 20); all 19 matched a question set by scenario/audience. 95 questions, 2 = full, 1 = partial/inferred, 0 = wrong or cannot tell.
Share answered = answers scored 2 / 5. Target 85% (needs 5 of 5 in a 5-question set, so only a perfect set passes).

## Compose keys derived (review/spring-petclinic-microservices/docker-compose.yml)
- Services (11): config-server, discovery-server, customers-service, visits-service, vets-service, genai-service, api-gateway, tracing-server, admin-server, grafana-server, prometheus-server.
- Published ports (all 11 publish one): 8888, 8761, 8081, 8082, 8083, 8084, api-gateway 8080:8080, 9411, admin 9090:9090, grafana 3030:3000, prometheus 9091:9090. Entry point: api-gateway 8080.
- depends_on: config-server (service_healthy) for discovery and 7 others (customers, visits, vets, genai, gateway, admin); discovery-server too for those 6 (not discovery itself). No database service, so "depends on the database" has no target.
- Volumes / persistent data: none declared. Not reachable from outside: none.
- Secrets: no values; genai-service lists OPENAI/AZURE key variable names only, picture shows none.

## Per set
| Set | Score /10 | Answered (2s) | Share | Meets 85% |
|---|---|---|---|---|
| grocery-context/exec | 9 | 4/5 | 80% | no |
| grocery-context/engineer | 9 | 4/5 | 80% | no |
| order-service/engineer | 8 | 3/5 | 60% | no |
| checkout-sequence/engineer | 9 | 4/5 | 80% | no |
| purchase-approval/business | 9 | 4/5 | 80% | no |
| purchase-approval/ops | 8 | 4/5 | 80% | no |
| event-mesh/engineer | 8 | 3/5 | 60% | no |
| event-mesh/ops | 6 | 2/5 | 40% | no |
| order-lifecycle/external | 10 | 5/5 | 100% | yes |
| discount-rules/business | 10 | 5/5 | 100% | yes |
| discount-rules/engineer | 7 | 3/5 | 60% | no |
| request-path/newcomer | 7 | 3/5 | 60% | no |
| class-model/newcomer | 3 | 0/5 | 0% | no |
| class-model/engineer | 2 | 0/5 | 0% | no |
| compose-stack/engineer | 8 | 4/5 | 80% | no |
| compose-stack/ops | 6 | 3/5 | 60% | no |
| edit-distance/learner | 8 | 3/5 | 60% | no |
| revenue-regions/exec | 9 | 4/5 | 80% | no |
| revenue-regions/business | 10 | 5/5 | 100% | yes |

## Overall
63 of 95 answers scored 2 = **66.3%** (target 85%). Points: 146/190 (76.8%). Sets at or above 85%: 3 of 19.

## Counts by cause (32 non-2 answers)
- missing-in-picture 23
- unreadable 7
- wrong-in-picture 2
- judge-error 0, key-ambiguous 0 (compose DB/volume questions rest on a false premise; the judge's "none shown" counted as correct)

## Five most common failure reasons
1. Class diagrams show no fields, types or multiplicity/association kind (class-model newcomer and engineer; 8 questions).
2. Port, exposure and entry-point facts absent from the compose picture (compose-stack engineer and ops; 3 questions).
3. Explanatory detail missing that the key expects: who gets the escalation, which topic stops what, no on-call watch list, no unresolved-call counts (purchase-approval, event-mesh ops, request-path).
4. Tangled routing makes consumers/producers only inferable (event-mesh engineer and ops, order-service engineer, class-model engineer).
5. Takeaway or value details not stated: no action title (revenue exec), tier values (discount engineer), the "why" of boundary cells (edit-distance), owner of the inventory system (grocery exec).
Also: order-service picture numbers 8 steps vs 7 in the spec, and class-model engineer draws controllers/repositories in the main picture (wrong-in-picture).
