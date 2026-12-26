# 0004 child. Razorpay payment webhook

## Summary

`docs/BACKEND_HANDOFF.md` promises a Razorpay webhook at `/api/sera/payment/webhook`, but it was never built: the live server answers 404. Today a payment counts only when the candidate's browser calls `/verify`, or later when the server asks Razorpay about unverified orders. This adds the webhook, so Razorpay itself tells the server when a payment succeeds or fails. It is signed, safe to receive twice, and writes into the same order record `/verify` uses.

## Requirements

- **W-1**: `POST /api/sera/payment/webhook` with a valid `X-Razorpay-Signature` (hex HMAC SHA256 of the raw request body with `RAZORPAY_WEBHOOK_SECRET`, compared in constant time) for `payment.authorized`, `payment.captured` or `order.paid` on an order this server created, with `amount` equal to the order's `amountPaise` and `currency` equal to its `currency`, saves `{ paymentId, status: 'verified', used: false, verifiedVia: 'webhook', webhookAt }` when the order is not yet `verified`, and answers 200.
- **W-2**: the same event again, or an event for an order `/verify` already marked `verified` with the same payment id, changes nothing but `webhookAt` and never resets `used`. A paid event carrying a different payment id on an already verified order appends that id to `extraPaymentIds` (a double charge, for a refund under feature 8) and logs it.
- **W-3**: `payment.failed` on a not yet verified order saves `lastFailure: { code, reason, at }` (Razorpay's `error_code` and `error_reason`) and `webhookAt`, and leaves `status` at `created` so the existing reconcile (`ordersToReconcile`) still checks it.
- **W-4**: a missing or wrong signature answers 400; an unset `RAZORPAY_WEBHOOK_SECRET` answers 503; an order this server did not create, a wrong amount or currency, or any other event answers 200 and is ignored with a log line (so Razorpay does not retry). A failed store write answers 500 (so Razorpay retries).
- **W-5**: log lines carry the event name, the order id and the outcome only; never the payer's email, phone, card or VPA.
- **W-6**: `GET /api/sera/diagnostics` adds `razorpayWebhook: true|false` (whether the secret is set).

## Design

- **Pure module** (`netlify/lib/seraPayment/index.js`, new exports, unit tested in `netlify/lib/seraPayment/webhook.test.js`):
  - `verifyWebhookSignature(rawBody, signature, secret) → boolean`
  - `applyPaymentEvent(order, event, now) → { update: object | null, outcome }`, where `outcome` is one of `verified`, `already_verified`, `second_payment`, `failure_recorded`, `ignored_unknown_order`, `ignored_amount`, `ignored_event`
- **Route** (`server/index.js`, after `/api/sera/payment/verify`):
  1. Reads the `rawBody` string the handler already keeps, and checks the signature before using the parsed `body`.
  2. Takes `payload.payment.entity` (`id`, `order_id`, `amount`, `currency`, `status`, `error_code`, `error_reason`) and loads the order with `store.getOrder(order_id)`.
  3. Calls `applyPaymentEvent` and saves the update under a per order lock (a `Map` of promises keyed by order id, like `mutateSession`), so `/verify` and the webhook never overwrite each other's fields.
  4. Leaves sessions alone: the credit is picked up by `findPaymentCredit` at start call, as reconciled payments already are.
- **Dashboard** (live mode):
  - URL `https://yziworks.com/api/sera/payment/webhook`
  - events `payment.authorized`, `payment.captured`, `payment.failed`, `order.paid`
  - a random secret of at least 32 characters, also written to `RAZORPAY_WEBHOOK_SECRET` in `/home/yzi/yzi-backend/.env` on the server (mode 600 kept)
- **Deploy**: `bash scripts/deploy-yzivps.sh` (backend only; it already ships `netlify/lib` and respects the live interview guard). `docs/BACKEND_HANDOFF.md` already lists the route and secret, and `/sync` adds the route to `server/AGENTS.md`.

## Tests

- **Unit**: good and bad signatures; captured on a `created` order gives `verified`; a repeat gives `already_verified` with `used` untouched; a different payment id on a verified order gives `second_payment`; failed gives `failure_recorded` with `status` still `created`; wrong amount gives `ignored_amount`; unknown order and other events are ignored.
- **Server** (fake Razorpay, in the style of `server/edgeCases.test.js`):
  - a signed `payment.captured` lets a New User start the call without the browser's verify;
  - `/verify` followed by the webhook leaves one verified, unused order;
  - an unsigned POST gives 400, and an unset secret gives 503.

## Rationale (short)

The owner chose to build this inside feature 12 rather than leave it to feature 8, so the plan's "callbacks and webhooks" item can be proven before 1 Dec. The design reuses the existing order record and credit lookup instead of adding a payment state machine. That keeps the change to one route and one pure module, with no change to the cost control rules (one interview per email, reserve before the call).

The main risk is new payment code three days before launch. It is contained in three ways: the webhook can only move an order to `verified` (never back), it never touches sessions, and the browser's `/verify` path is unchanged.
