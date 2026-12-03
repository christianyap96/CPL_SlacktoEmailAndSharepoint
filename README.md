# Slack List → Power Automate Weekly Email Guide

Automate the export of any Slack List to a weekly email (and optionally SharePoint) using Power Automate — no code required. Includes a web configurator that connects to Slack via OAuth, reads your list, maps your fields, and generates a ready-to-import flow JSON.

---

## How it works

1. **Connect with Slack** — Click "Sign in with Slack" on the configurator page. You authorize the app with your own account; Slack enforces your existing list permissions.
2. **Pick your list** — Paste a list ID or browse all your lists.
3. **Map fields** — The configurator auto-detects your workspace's opaque field IDs (e.g. `Col0A7FKQ1BCK`) and option IDs (e.g. `OptE0MOASMI`) and lets you assign them to semantic roles (Title, Status, Owner, etc.).
4. **Configure** — Set your email recipient, schedule, and optional SharePoint/Dynatrace targets.
5. **Download** — Get a ready-to-import flow JSON.

---

## Quick start (Netlify)

### Step 1 — Fork & deploy to Netlify

1. Fork this repo
2. Connect it to [Netlify](https://app.netlify.com) → "Import an existing project"
3. Build settings: publish directory = `.` (root), no build command needed
4. Deploy

### Step 2 — Set up your Slack app

1. Go to [api.slack.com/apps](https://api.slack.com/apps) → **Create New App → From scratch**
2. Under **OAuth & Permissions**, add **User Token Scopes** (not Bot Token Scopes):
   - `lists:read`
   - `files:read`
3. Under **OAuth & Permissions → Redirect URLs**, add: `https://YOUR-NETLIFY-SITE.netlify.app/.netlify/functions/slack-callback`
4. Submit an install request to your Slack admin (see `Slack_Admin_Request_Email.md` for a template)
5. Once approved, each teammate completes a one-time OAuth consent — no bulk grant, Slack enforces per-user permissions

> **Why user tokens, not bot tokens?** A bot token (`xoxb-`) acts as the app and can read any list the app has access to. A user token (`xoxp-`) enforces Slack's own access controls — users can only pull lists they already have access to. User tokens are the right model for multi-user rollouts where each person should only see their own data.

### Step 3 — Add Netlify environment variables

In Netlify → Site settings → Environment variables, add:

| Variable | Value |
|---|---|
| `SLACK_CLIENT_ID` | Your app's Client ID from api.slack.com/apps |
| `SLACK_CLIENT_SECRET` | Your app's Client Secret (never commit this) |
| `SITE_URL` | Your Netlify site URL, e.g. `https://your-site.netlify.app` |

Netlify Functions automatically inject these at runtime — they are never exposed to the browser.

### Step 4 — Set the client ID in index.html

In `index.html`, find this line near the top of the `<script>`:
```js
var clientId = window.SLACK_CLIENT_ID || 'YOUR_CLIENT_ID_HERE';
```
Replace `YOUR_CLIENT_ID_HERE` with your actual Slack app Client ID. This value is public (it's in the OAuth URL) — do **not** put the client secret here.

### Step 5 — Use the configurator

Open your Netlify URL, sign in with Slack, follow the 5-step wizard, and download your flow JSON.

### Step 6 — Import to Power Automate

1. Go to [make.powerautomate.com](https://make.powerautomate.com)
2. **My Flows → Import → Import Package (Legacy)** — upload the JSON, OR
3. Open any flow → **Edit → ⋯ → Advanced editor** and paste the JSON
4. Connect Office 365 Outlook and SharePoint when prompted
5. Replace the token rotation placeholder with real refresh-token steps (see `docs/build-your-flow.md`)
6. Run a manual test, then enable the schedule

---

## Repo structure

```
/
├── index.html                  ← The configurator (Netlify)
├── netlify.toml                ← Netlify build + redirect config
├── netlify/
│   └── functions/
│       └── slack-callback.js   ← OAuth callback (exchanges code for token)
├── docs/
│   └── build-your-flow.md      ← Full step-by-step PA flow build guide
└── README.md
```

---

## Token security model

The OAuth callback function (`netlify/functions/slack-callback.js`):
- Runs server-side (Netlify Functions), so the `client_secret` is never exposed to the browser
- Returns the token via the URL **fragment** (`#token=...`), not the query string — fragments are never logged by servers or proxies
- The token lives only in browser memory for the duration of the session

For the Power Automate flow, store the `xoxp-` token in Azure Key Vault or use the token rotation pattern (SharePoint + `oauth.v2.access`) described in `docs/build-your-flow.md`.

---

## Multi-user rollout

Since the Slack app is already workspace-approved, teammates just need to click "Sign in with Slack" on the configurator — no new installs, no admin involvement per person. Each person:
1. Opens the configurator
2. Clicks "Sign in with Slack" and approves the OAuth consent
3. Picks their list, maps their fields, downloads their flow JSON
4. Imports to their own Power Automate account

---

## Full flow build guide

See [`docs/build-your-flow.md`](./docs/build-your-flow.md) for a comprehensive step-by-step guide covering:
- Token rotation setup
- All 12 action sections
- XPath field extraction pattern
- Status option ID mapping
- AI Builder integration
- HTML email template
- SharePoint archiving
- Dynatrace bizevents
- Security checklist
- Troubleshooting

---

## License

MIT
