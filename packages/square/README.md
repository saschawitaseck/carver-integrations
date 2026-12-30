# Carver for Square

A Square app that syncs a confirmed Carver booking with Square Appointments and creates a deposit invoice with the remaining balance.

OAuth uses seller-level Appointments, Customers, Orders, and Invoices scopes. Sandbox mode is the default (`SQUARE_ENV=sandbox`).

## What the Worker serves

| Path | Purpose |
| --- | --- |
| `/launch` | Connect Square or disconnect a seller. |
| `/oauth/start` | Starts Square OAuth with a state value. |
| `/oauth/callback` | Exchanges the code and stores encrypted tokens. |
| `/disconnect` | Revokes the access token. |
| `/sync/booking` | Creates the customer, booking, order, and deposit invoice. Send `Authorization: Bearer` with `SYNC_SECRET` when that secret is set. |
| `/webhooks` | Verifies `x-square-hmacsha256-signature`. |

Tokens refresh when they are within seven days of expiry. `oauth.authorization.revoked` clears the stored token.

## Setup

1. Create a Square application in the Developer Console.
2. Copy `.dev.vars.example` to `.dev.vars` and fill in the sandbox application id, secret, webhook signature key, encryption key, and sync secret.
3. Create a KV namespace and put its id in `wrangler.toml`.
4. Register the HTTPS redirect URL and webhook URL.
5. Run `npx wrangler dev` or `npx wrangler deploy`.

The seller needs Square Appointments, and online booking turned on, before booking sync can succeed. Bookings are made at buyer level, the way a customer books, so the free Appointments plan is enough. Square checks the customer's email on a booking and refuses reserved test domains such as example.com, so test with a real address.

## Checks

```sh
npm test --workspace=@carver/square
```

Human listing steps are in [SUBMISSION.md](SUBMISSION.md). This package does not submit the app.
