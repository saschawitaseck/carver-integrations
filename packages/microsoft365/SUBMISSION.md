# Microsoft 365 and Copilot store submission

Human steps for Partner Center. This repository does not create a developer account, finish a Partner Center ID check, or submit the listing.

## Before you start

1. Finish the Microsoft Partner Center ID check for the publisher account. Microsoft needs that check before a store offer can go live.
2. Confirm `https://meetcarver.com/privacy` and `https://meetcarver.com/terms` load over HTTPS. The privacy notice must name the app or Carver as the service.
3. Deploy `packages/microsoft365` and put the live host in the plugin manifests and `validDomains`.
4. Run `npm run pack --workspace=@carver/microsoft365` and keep `dist/carver-microsoft365.zip`.

## Developer account

1. Open [Partner Center](https://partner.microsoft.com/dashboard).
2. Enroll in the Microsoft 365 and Copilot program if the account is not already enrolled.
3. Complete identity verification for Sascha Witaseck, or for the business name you want on the listing.

## App package

Upload `carver-microsoft365.zip`. The package uses Teams app manifest 1.19, a declarative agent, an API plugin, and an MCP plugin.

Proposed listing values:

| Field | Value |
| --- | --- |
| Name | Carver |
| Short description | Ask about inquiries, open dates, and follow-ups. |
| Website | https://meetcarver.com |
| Privacy | https://meetcarver.com/privacy |
| Terms | https://meetcarver.com/terms |
| Support | Use the deployed Worker `/support` URL, or https://meetcarver.com |
| Color icon | `appPackage/color.png` (192x192) |
| Outline icon | `appPackage/outline.png` (32x32) |

Long description:

Carver is the all-in-one platform local businesses run on. With this agent, a salon, trade, studio, photographer, caterer, venue, or other local owner can ask Microsoft 365 Copilot about customer inquiries, open dates, bookings, payments, and follow-ups. Carver drafts a reply for the owner to approve. Nothing is sent from the draft alone. The sample records in the open-source package are fictional.

## Screenshots and review notes

Capture at least one screenshot of Copilot answering a question such as "Which customer inquiries are still waiting for a reply?" Use the sample catalog. Do not include real customer data.

Review notes:

- The agent reads sample inquiries, dates, bookings, and follow-ups.
- `draft_reply` returns a draft and marks it as needing owner approval.
- The sample catalog is fictional. A live owner account is a later step.

## Submit

1. Create a Microsoft 365 app offer.
2. Upload the zip, icons, listing copy, privacy URL, terms URL, and support URL.
3. Add the screenshots.
4. Submit for certification only after the Partner Center ID check is finished.

Do not submit from this repository.
