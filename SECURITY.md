# Security

Report a vulnerability to hello@meetcarver.com. Do not open a public issue for a live credential or a way to read another business's data.

OAuth tokens in these Workers are encrypted with `TOKEN_ENCRYPTION_KEY` and stored in Workers KV. Webhook handlers reject requests that fail signature checks.
