# Shop platform

Components: Web app, API gateway, Auth service, Catalog service, Order service, Payment service, Notification service, Orders DB, Catalog DB, Message queue.

- The Web app calls the API gateway.
- The API gateway calls the Auth service, the Catalog service and the Order service.
- The Catalog service reads the Catalog DB.
- The Order service reads and writes the Orders DB, calls the Payment service, and publishes order events to the Message queue.
- The Message queue delivers order events to the Notification service.
