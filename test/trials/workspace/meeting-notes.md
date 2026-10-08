# Design review: payment retries (Tuesday 14 October)

Attendees: Asha (backend lead), Ben (SRE), Chen (frontend), Dana (product).

## Discussion

Payments fail with a timeout about 2 percent of the time and customers are charged twice when they retry by hand. Ben showed the incident of last week. Dana wants one retry that the customer never sees. Asha proposed idempotency keys on the payment call first, because without them any automatic retry is unsafe. Chen said the checkout page needs a "still working" state so nobody clicks twice.

## Decisions

- D1: Add idempotency keys to every payment call before any retry logic ships.
- D2: Retry automatically once, after 2 seconds, only for timeouts (never for declines).
- D3: Show a "still working" state in checkout after 3 seconds.

## Action items

| Id  | Action                                                  | Owner | Due        |
| --- | ------------------------------------------------------- | ----- | ---------- |
| A1  | Write the idempotency key design and review it with Ben | Asha  | 17 October |
| A2  | Implement idempotency keys in the payment service       | Asha  | 24 October |
| A3  | Add timeout and retry metrics and a dashboard           | Ben   | 22 October |
| A4  | Build the "still working" state in checkout             | Chen  | 28 October |
| A5  | Write the customer message for a delayed payment        | Dana  | 21 October |
| A6  | Roll out retries to 10 percent of traffic               | Ben   | 31 October |
