# Carver marketplace integrations

Open-source apps that connect [Carver](https://meetcarver.com) with the Microsoft 365 and Copilot store, the QuickBooks App Store, the Square App Marketplace, and the HighLevel marketplace.

Carver is the all-in-one platform local businesses run on. It drafts answers to customer inquiries for the owner to approve, tracks bookings, dates and payments, writes follow-ups, and is building a way for local owners to work together. It launches in early 2027.

This repository does not create developer accounts or submit listings. Each package has setup notes and a `SUBMISSION.md` with the human steps.

## Packages

| Package | What it does |
| --- | --- |
| [`packages/core`](packages/core) | Shared Carver data model: inquiry, booking, hold, and payment terms. Sample businesses are fictional and cover salons, trades, studios, photographers, caterers, venues, repair shops, and alterations shops. |
| [`packages/microsoft365`](packages/microsoft365) | Microsoft 365 Copilot declarative agent with an API plugin and an MCP plugin. A local owner can ask Copilot about inquiries, open dates, and follow-ups. |
| [`packages/quickbooks`](packages/quickbooks) | QuickBooks Online app. A confirmed Carver booking becomes a customer, an invoice with a deposit, and a remaining balance. Payment status syncs back from webhooks. Sandbox by default. |
| [`packages/square`](packages/square) | Square app. Syncs confirmed Carver bookings with Square Appointments and creates deposit invoices. Sandbox by default. |
| [`packages/highlevel`](packages/highlevel) | HighLevel Marketplace app. Pushes inquiries into contacts and opportunities, syncs calendar availability, and offers the workflow action Draft reply with Carver. |

Public building blocks reused in spirit and, where useful, by URL:

- [venue-booking-mcp](https://github.com/saschawitaseck/venue-booking-mcp), live at `https://venue-booking-mcp.sascha-ab7.workers.dev/mcp`
- [meetcarver-js](https://github.com/saschawitaseck/meetcarver-js)
- [carver-agent-tools](https://github.com/saschawitaseck/carver-agent-tools)

## Develop

Needs Node.js 22.12 or later.

```sh
npm ci
npm run typecheck
npm run lint
npm test
```

Each integration is a Cloudflare Worker. Copy `.dev.vars.example` to `.dev.vars` in that package, fill in the values from your own developer account, then run `npx wrangler dev` from the package directory. No secrets are committed.

## License

Apache License 2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).
