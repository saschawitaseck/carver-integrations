# QuickBooks App Store submission

Human steps for the QuickBooks App Store. This repository does not create an Intuit developer account or submit the listing.

## Developer account

1. Open [Intuit Developer](https://developer.intuit.com/).
2. Create or sign in to a developer account.
3. Create an app for QuickBooks Online and select the accounting scope.
4. Keep sandbox keys for testing. Production keys come after review.

## App settings

Set these URLs to the deployed Worker:

| Setting | Path |
| --- | --- |
| Host domain | Worker host |
| Launch URL | `/launch` |
| Disconnect URL | `/disconnect` |
| Redirect URI | `/oauth/callback` |
| Webhook endpoint | `/webhooks` |

Use the sandbox webhook verifier while `QBO_ENV=sandbox`. Production webhooks need a separate endpoint and verifier.

## Technical requirements to check by hand

- The launch page shows Connect to QuickBooks before a connection, and Disconnect from QuickBooks after.
- Disconnect revokes the refresh token.
- Token refresh runs before API calls when the access token is near expiry.
- Failed OAuth and API calls show a readable error.
- Webhooks reject a request whose `intuit-signature` does not match.
- Spell Intuit and QuickBooks in full on the launch page.

## Listing copy

| Field | Value |
| --- | --- |
| Name | Carver |
| Short description | Turn a confirmed booking into a QuickBooks invoice with a deposit and a balance due. |
| Website | https://meetcarver.com |
| Privacy | https://meetcarver.com/privacy |
| Terms | https://meetcarver.com/terms |
| Logo | `logo.png` |

Long description:

Carver is the all-in-one platform local businesses run on. When a booking is confirmed, this app creates a QuickBooks customer and an invoice that records the deposit and the remaining balance. When QuickBooks reports a payment, Carver updates the payment status. The owner still approves customer messages in Carver. Sample bookings in the open-source package are fictional and cover more than one kind of local business.

## Screenshots

Capture the launch page, the Connect to QuickBooks step, and a sandbox invoice created from a sample booking. Do not use real customer data.

## Submit

1. Finish sandbox connect, invoice, webhook, refresh, and disconnect tests.
2. Complete the production keys and URLs.
3. Submit the app for technical review from the Intuit developer portal.

Do not submit from this repository.
