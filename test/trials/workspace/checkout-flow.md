# Checkout flow (what happens when a customer pays)

Actors: Browser, API, Inventory, Payments, Email.

1. The Browser sends the order to the API.
2. The API asks Inventory to reserve the items.
3. Inventory confirms the reservation to the API.
4. The API asks Payments to charge the card.
5. Payments confirms the charge to the API.
6. The API tells Inventory to commit the reservation.
7. The API sends a receipt request to Email.
8. The API returns the order confirmation to the Browser.

If Payments declines the charge in step 5, the API tells Inventory to release the reservation and returns an error to the Browser (steps 6 to 8 do not happen).
