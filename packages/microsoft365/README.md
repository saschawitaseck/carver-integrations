# Carver for Microsoft 365 Copilot

A Microsoft 365 Copilot declarative agent with an API plugin and an MCP plugin. A local business owner can ask Copilot about inquiries, open dates, bookings, and follow-ups. Draft replies wait for the owner to approve them.

The Worker serves:

- `/api/*` for the OpenAPI plugin
- `/mcp` for the MCP plugin
- `/openapi.json`
- `/privacy`, `/terms`, `/support`

Sample data is fictional. The public venue booking MCP at `https://venue-booking-mcp.sascha-ab7.workers.dev/mcp` remains available as a separate demo.

## Setup

1. Deploy the Worker: `npx wrangler deploy` from this directory, after `npm ci` at the repository root.
2. Replace `carver-microsoft365.example.workers.dev` in `appPackage/api-plugin.json`, `appPackage/mcp-plugin.json`, and `appPackage/manifest.json` with the deployed host.
3. Build the app package: `npm run pack`.
4. Sideload `dist/carver-microsoft365.zip` with Microsoft 365 Agents Toolkit or the Teams admin center.

The Agents Toolkit layout is `m365agents.yml`, `appPackage/`, and `env/`.

## Icons

- `appPackage/color.png` is 192x192.
- `appPackage/outline.png` is 32x32 with transparency.

## Checks

```sh
npm test --workspace=@carver/microsoft365
```

Human listing steps are in [SUBMISSION.md](SUBMISSION.md). This package does not submit the app.
