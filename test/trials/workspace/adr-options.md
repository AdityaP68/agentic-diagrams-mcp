# ADR 12: how to queue payment retries

Scores from 1 (poor) to 5 (excellent), agreed in the review.

| Criterion          | Database table | Message broker | In-memory timer |
| ------------------ | -------------- | -------------- | --------------- |
| Reliability        | 4              | 5              | 1               |
| Operational effort | 3              | 2              | 5               |
| Latency            | 2              | 4              | 5               |
| Cost               | 4              | 2              | 5               |

Decision: the database table (no new infrastructure, good enough reliability).
