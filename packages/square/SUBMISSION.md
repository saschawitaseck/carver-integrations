# Square App Marketplace submission

Human steps for the Square App Marketplace. This repository does not create a Square developer account or submit the listing.

## Developer account

1. Open the [Square Developer Console](https://developer.squareup.com/apps).
2. Create an application.
3. Use sandbox credentials until review is ready.
4. Do not ask sellers for a personal access token. Marketplace apps use OAuth.

## App settings

| Setting | Value |
| --- | --- |
| Redirect URL | `https://<worker-host>/oauth/callback` |
| Webhook URL | `https://<worker-host>/webhooks` |
| Privacy | https://meetcarver.com/privacy |
| Terms | https://meetcarver.com/terms |

Subscribe to `booking.created`, `booking.updated`, `invoice.payment_made`, and `oauth.authorization.revoked`.

## Marketplace requirements to check by hand

- OAuth only. No personal access tokens.
- State is checked on the callback.
- Tokens stay on the Worker and are encrypted with `TOKEN_ENCRYPTION_KEY`.
- Access tokens refresh on a 7 day window.
- The launch page shows whether the token is connected.
- The seller can disconnect from the app.
- Webhook signatures are verified with a constant-time compare.
- Only the scopes the app calls are requested.

## Listing copy

| Field | Value |
| --- | --- |
| Name | Carver |
| Short description | Sync confirmed bookings with Square Appointments and send a deposit invoice. |
| Website | https://meetcarver.com |
| Logo | `logo.png` |

Description for the review form:

Carver is the all-in-one platform local businesses run on. This app writes a confirmed Carver booking to Square Appointments, creates the customer if needed, and creates an invoice with a deposit and a remaining balance. Payment webhooks update the stored invoice status. Sample bookings in the open-source package are fictional.

Usage instructions:

1. Open the launch URL and choose Connect Square.
2. Approve the sandbox seller.
3. POST a confirmed sample booking to `/sync/booking` with the location, team member, and service variation ids from that seller.
4. Confirm the appointment and the draft invoice in the Square sandbox.

## Screenshots

Capture the launch page, the Square authorization screen, a sandbox appointment, and a deposit invoice. Do not use real customer data.

## Submit

1. Finish sandbox OAuth, booking sync, invoice, webhook, refresh, and disconnect tests.
2. Apply through Square Partnerships and complete the marketplace questionnaire.
3. Submit for technical and content review.

Do not submit from this repository.
