# Carver for HighLevel

A HighLevel Marketplace app with OAuth v2 and a location-level install. It pushes Carver inquiries into HighLevel contacts and opportunities, syncs calendar availability, and offers the custom workflow action Draft reply with Carver.

## What the Worker serves

| Path | Purpose |
| --- | --- |
| `/launch` | Connect or disconnect a location. |
| `/oauth/start` | Starts location chooser OAuth with a state value. |
| `/oauth/callback` | Exchanges the code for a location token. |
| `/sync/inquiry` | Upserts a contact and an opportunity. Send `Authorization: Bearer` with `SYNC_SECRET` when that secret is set. |
| `/sync/availability` | Reads Carver open dates and HighLevel free slots. Send the same bearer token when `SYNC_SECRET` is set. |
| `/workflow/draft-reply` | Workflow action endpoint. Returns a draft for the owner to approve. |
| `/webhooks` | Verifies `x-ghl-signature` with Ed25519. |

## Setup

1. Create a Marketplace app. Set the target user to Sub-Account.
2. Copy `.dev.vars.example` to `.dev.vars` and fill in the client id, secret, webhook public key, encryption key, and sync secret.
3. Create a KV namespace and put its id in `wrangler.toml`.
4. Register the redirect URL and webhook URL.
5. Create the workflow action Draft reply with Carver. Point it at `/workflow/draft-reply`. Add a required `inquiry_id` field.
6. Run `npx wrangler dev` or `npx wrangler deploy`.

The default webhook public key is the HighLevel key used from 21 December 2026. Override it with `GHL_WEBHOOK_PUBLIC_KEY` if HighLevel rotates keys again.

## Checks

```sh
npm test --workspace=@carver/highlevel
```

Human listing steps are in [SUBMISSION.md](SUBMISSION.md). This package does not submit the app.
