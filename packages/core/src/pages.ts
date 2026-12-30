import { escapeHtml, page } from "./http.ts";

export function supportPage(appName: string): string {
  return page(
    `${appName} support`,
    `<h1>${escapeHtml(appName)} support</h1>
     <p>Carver helps local businesses answer inquiries, track bookings, dates and payments, and write follow-ups for the owner to approve.</p>
     <p>Email <a href="mailto:sascha@meetcarver.com">sascha@meetcarver.com</a> or visit <a href="https://meetcarver.com">meetcarver.com</a>.</p>`,
  );
}

export function privacyPage(appName: string): string {
  return page(
    `${appName} privacy`,
    `<h1>${escapeHtml(appName)} privacy</h1>
     <p>This integration connects a local business account to Carver. It uses the customer names, contact details, dates, and payment status needed to sync bookings and draft replies for the owner to approve.</p>
     <p>The full Carver privacy notice is at <a href="https://meetcarver.com/privacy">meetcarver.com/privacy</a>.</p>
     <p>Sample records in this repository are fictional. They use example.com addresses and invented businesses.</p>`,
  );
}

export function termsPage(appName: string): string {
  return page(
    `${appName} terms`,
    `<h1>${escapeHtml(appName)} terms</h1>
     <p>Use this integration only for a business you are authorized to represent. Carver drafts replies and syncs records. The owner remains responsible for approving customer messages and for the connected account.</p>
     <p>The Carver terms of service are at <a href="https://meetcarver.com/terms">meetcarver.com/terms</a>.</p>`,
  );
}
