# Carver for QuickBooks

A QuickBooks Online app that turns a confirmed Carver booking into a QuickBooks customer, an invoice with a deposit, and a remaining balance. Payment webhooks update the stored payment status.

OAuth 2.0 uses the accounting scope. Sandbox mode is the default (`QBO_ENV=sandbox`).

## What the Worker serves

| Path | Purpose |
| --- | --- |
| `/launch` | Launch URL. Shows Connect to QuickBooks, or Disconnect when a company is connected. |
| `/oauth/start` | Starts the Intuit authorization request. |
| `/oauth/callback` | Exchanges the code and stores encrypted tokens. |
| `/disconnect` | Disconnect URL. Static page after a company disconnects, with a way to reconnect. |
| `/sync/booking` | Creates the customer and invoice for a confirmed booking. Send `Authorization: Bearer` with `SYNC_SECRET` when that secret is set. |
| `/webhooks` | Verifies `intuit-signature` and reads Payment events. |

Access tokens refresh before they expire. Disconnect calls the Intuit revoke endpoint.

## Setup

1. Create a QuickBooks Online app in the Intuit developer portal. Choose the accounting scope.
2. Copy `.dev.vars.example` to `.dev.vars` and fill in the client id, secret, webhook verifier, encryption key, and sync secret.
3. Create a KV namespace and put its id in `wrangler.toml`.
4. Set the redirect URI, launch URL, and disconnect URL to the Worker host.
5. Run `npx wrangler dev` or `npx wrangler deploy`.

## Checks

```sh
npm test --workspace=@carver/quickbooks
```

Human listing steps are in [SUBMISSION.md](SUBMISSION.md). This package does not submit the app.
