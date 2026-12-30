# HighLevel Marketplace submission

Human steps for the HighLevel Marketplace. This repository does not create a HighLevel developer account or submit the listing.

## Developer account

1. Open the [HighLevel Marketplace](https://marketplace.gohighlevel.com/).
2. Create a developer account.
3. Create an app. Start with Private while you test, then switch to Public for the listing.
4. Set Target User to Sub-Account so the install is location-level.

## Auth and webhooks

| Setting | Value |
| --- | --- |
| Redirect URL | `https://<worker-host>/oauth/callback` |
| Webhook URL | `https://<worker-host>/webhooks` |
| Scopes | contacts.write, opportunities.write, calendars.readonly, oauth.readonly, oauth.write (the last two turn an Agency View install into per-sub-account tokens) |

Enable the INSTALL and UNINSTALL events. Verify `x-ghl-signature` with the current Ed25519 public key.

## Workflow action

Create an action with these values:

| Field | Value |
| --- | --- |
| Name | Draft reply with Carver |
| Key | `draft_reply_with_carver` |
| Short description | Draft a reply to a Carver inquiry for the owner to approve. |
| Execution URL | `https://<worker-host>/workflow/draft-reply` |
| Field | `inquiry_id`, string, required |

Sample response data:

```json
{
  "inquiry_id": "inq_cater_01",
  "subject": "Re: Private dinner at Cedar Table Catering",
  "draft": "Hi Liam, thank you for writing to Cedar Table Catering.",
  "needs_owner_approval": true
}
```

Submit the action for review after a successful test.

## Listing copy

| Field | Value |
| --- | --- |
| Name | Carver |
| Short description | Push inquiries into HighLevel and draft replies for the owner to approve. |
| Website | https://meetcarver.com |
| Privacy | https://meetcarver.com/privacy |
| Terms | https://meetcarver.com/terms |
| Logo | `logo.png` |

Long description:

Carver is the all-in-one platform local businesses run on. This app sends a Carver inquiry to a HighLevel contact and opportunity, reads calendar free slots next to Carver open dates, and adds the workflow action Draft reply with Carver. The draft waits for the owner to approve it. Sample inquiries in the open-source package are fictional and cover salons, trades, photographers, caterers, venues, and studios.

## Screenshots

Capture the location install screen, a contact created from a sample inquiry, and the workflow action returning a draft. Do not use real customer data.

## Submit

1. Install the private app on a test location.
2. Finish OAuth, inquiry sync, availability sync, the workflow action, and webhook checks.
3. Switch the app to Public and submit it for Marketplace review.

Do not submit from this repository.
