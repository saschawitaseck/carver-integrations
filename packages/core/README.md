# @carver/core

Shared Carver data model and Worker helpers for the marketplace packages.

## Model

- **Inquiry.** A customer message about a service and a requested date.
- **Hold.** A short hold on a date while the owner decides.
- **Booking.** A requested or confirmed job, with price and payment status.
- **Payment terms.** Deposit, balance, and when the balance is due.

Sample businesses are fictional. They sit in Portland, Toronto, Austin, Melbourne, Osaka, Lyon, and Vancouver, and they cover more than one trade.

## Use

```ts
import { listInquiries, draftReplyForInquiry, confirmedBookings } from "@carver/core";
```

The helpers for HMAC, AES-GCM, OAuth state, and HTML pages are also exported so each Worker can share the same checks.
