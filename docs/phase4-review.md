# Phase 4 · Checkout and payment integrity

## Release candidate

- Shop checkout supports Indian INR orders with Razorpay and cash on delivery for physical-only products. PayPal and direct card routes respond as unavailable. Reconcile outstanding PayPal payments from the provider dashboard before re-enabling them.
- Shop webhooks authenticate the original request bytes. Subscribe to the capture and paid events. The callback and webhook both fetch payment status from Razorpay and compare the payment ID, order ID, amount and currency against the order before completing it. Failed attempts leave the order eligible for a later capture. [Razorpay webhook guidance](https://razorpay.com/blog/payment-gateway-webhooks-india)
- A transaction locks the shop order and commits its payment, inventory, coupon usage, enrollments and one dispatch row. If physical stock ran out, the paid order is placed on hold for resolution. The worker retries receipt delivery. Existing program notices are best effort and still need per-channel delivery tracking.
- Checkout recalculates a server quote and presents its total and breakdown for confirmation. The server recalculates again at order creation, checks the acknowledged quote and stores the quote with the purchase terms version. Draft cart estimates remain available before checkout.
- Course, demo and expert booking callbacks also verify a captured payment. Expert bookings created before buyer and slot binding need manual reconciliation. Demo simulation requires the explicit local setting and is unavailable in production.

## Operating checks

Run the [read-only exception query](../scripts/phase4-reconciliation.sql) daily alongside the settlement and COD remittance files. Review stale payments, paid stock holds, delivered COD outstanding and queued notifications. Resolve provider settlement mismatches before adjustments. A duplicate notification is possible if a mail provider accepts a receipt just before the worker loses its connection.

The existing refund request workflow remains in place. Finance and support still need to approve per-SKU tax, invoice, shipping and refund rules, build and verify item-level refunds and entitlement reversal, and confirm required courier label fields. Keep privacy requests independent of refund requests. Verify gift fulfilment, discounts, shipping estimates, COD settlement and the invoice/receipt comparison on each enabled SKU in staging.

Use sandbox Razorpay and synthetic accounts to run the full payment matrix including delayed capture, failed attempt followed by successful capture, duplicate callbacks and events, and a refunded payment. Local tests exercise signatures and payment matching. The disposable database smoke test checks migration, rollback and duplicate dispatch rows. Staging providers, gateway delivery and carrier reconciliation remain unverified.
