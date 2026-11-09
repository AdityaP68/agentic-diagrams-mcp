## Compose keys derived (review/spring-petclinic-microservices/docker-compose.yml)
- Services (11): config-server, discovery-server, customers-service, visits-service, vets-service, genai-service, api-gateway, tracing-server, admin-server, grafana-server, prometheus-server.
- Published ports (all 11 publish one): 8888, 8761, 8081, 8082, 8083, 8084, api-gateway 8080:8080, 9411, admin 9090:9090, grafana 3030:3000, prometheus 9091:9090. Entry point: api-gateway 8080.
- depends_on: config-server (service_healthy) for discovery and 7 others (customers, visits, vets, genai, gateway, admin); discovery-server too for those 6 (not discovery itself). No database service, so "depends on the database" has no target.
- Volumes / persistent data: none declared. Not reachable from outside: none.
- Secrets: no values; genai-service lists OPENAI/AZURE key variable names only, picture shows none.

