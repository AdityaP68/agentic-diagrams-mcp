# Comprehension question bank (W13h)

Written from `test/scenarios/product-review.json` (keyQuestion, mustShow, brief) without seeing any picture.
19 audience sets over the 12 scenarios (grocery context, purchase approval, event mesh, discount rules, code-compose-stack split by audience; revenue split exec/business); 5 questions each, 95 in total.

Method:
- Each question is a lookup, a relation (who talks to whom, what follows what) or a takeaway/what-if question, and names the mustShow item it tests in `tests`.
- Authored scenarios: keys come from the brief only. Where the brief sets a count or threshold (5 external systems, 30 minutes, 5,000 EUR, 3 retries) a question asks for it, so general knowledge cannot answer.
- Data scenarios: keys computed from the input (edit-distance table recomputed; revenue total 208.1, top three 106.5 = 51%).
- Code scenarios: Flask keys cite `~/trial-repos/flask/src/flask/app.py` and `ctx.py` lines; petclinic keys cite `~/trial-repos/spring-petclinic/src/main/java/.../petclinic` (monolith, matching the scenario path). The microservices repo was not used.
- `code-compose-stack`: the sample is not pinned yet (W4), so keys are marked "structural" with what a correct answer must contain; fill the keys once the file is pinned.
- Note for scorers: `auth-order-service` Q5 and `code-request-path` Q5 accept the picture's own numbering/unresolved wording if consistent with the key.
