# Order handling process

1. A customer places an order (step "Place order").
2. The system validates the order (step "Validate order").
3. If validation fails, the order is rejected ("Reject order") and the customer is notified ("Notify customer"). The process ends.
4. If validation passes, payment is taken ("Take payment").
5. If payment fails, the order is cancelled ("Cancel order") and the customer is notified ("Notify customer"). The process ends.
6. If payment succeeds, the warehouse picks the items ("Pick items"), then the order is shipped ("Ship order"), then the customer is notified ("Notify customer").
