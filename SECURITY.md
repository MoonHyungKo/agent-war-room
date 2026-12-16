# Security Policy

Agent War Room is a client-side, bring-your-own-key (BYOK) web app. It has no backend of its own; API keys and conversations stay in the user's browser unless the user configures a proxy. This document explains how to report a vulnerability and the security properties you can rely on.

## Supported versions

| Version | Supported |
|---|---|
| 5.x (current, `main`) | ✅ Security fixes |
| < 5.0 | ❌ Not supported — please upgrade |

Only the latest release on `main` receives security fixes.

## Reporting a vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions or pull requests.**

Use GitHub's private vulnerability reporting on this repository:

➡️ **<https://github.com/MoonHyungKo/agent-war-room/security/advisories/new>**

(GitHub: the **Security** tab → **Advisories** → **Report a vulnerability**.)

Please include:

- a description of the vulnerability and its impact;
- the affected version / commit and, if relevant, the provider or proxy in use;
- step-by-step reproduction (a minimal proof of concept helps);
- any suggested mitigation or fix you have in mind.

Do **not** include real API keys, access tokens or other people's personal data in the report, screenshots or logs — redact them.

What to expect: this is a volunteer-maintained open-source project, so responses are best effort. You will get an acknowledgement and updates through the private advisory thread, and credit in the published advisory once a fix is released unless you prefer otherwise. There is no bug-bounty payment program.

## Security design

These are the properties the project intends to uphold, and where they live in the code:

### Keys and data stay in the user's browser

- There is no project backend, no telemetry and no analytics. Settings, conversations, artifacts and usage are stored in `localStorage` under `awr.v2`.
- Provider API keys are stored in `localStorage` by default. When the user selects **"this tab only"**, keys are kept in `sessionStorage` (`awr.keys`) and `awr.v2` is written without keys; closing the tab discards them.
- Keys are sent only to the provider endpoint (or the custom Base URL / proxy the user configured). They are never sent to any server operated by this project — there are none.
- Backup export excludes keys by default (including them requires an explicit opt-in). Importing a keyless backup keeps the keys already stored in the browser.
- Gemini keys are sent in the `x-goog-api-key` header, never in a URL query string.

### Content security

- `index.html` ships a strict Content Security Policy: `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'none'`, `worker-src 'self'`, and `connect-src` limited to `https:` plus localhost. Inline and third-party scripts cannot execute. The browser verification suite checks this by injecting an inline script that must not run.
- Markdown rendering HTML-escapes all input before formatting (`js/markdown.js`). Links are permitted only for `http(s)` and `mailto`, and open with `rel="noopener noreferrer"`.
- Agent colors are restricted to `#hex`; stored values such as names and emoji are escaped when rendered. This protects against prompt-injected HTML in model output.
- Text attachments are used for the current run only and their raw text is not persisted (only name and length metadata).
- The only external resource is the Pretendard web font stylesheet from `cdn.jsdelivr.net` (CSS and fonts only; scripts are blocked by CSP). Requests send no `Referer` (`referrer: no-referrer`).

### Optional security proxy (`proxy/worker.js`, Cloudflare Workers)

For shared deployments or when users do not want keys in the browser, the Worker keeps real keys in server-side secrets and gives the browser only an access token:

- origin allowlist (`ALLOWED_ORIGINS`);
- timing-safe comparison of the access token;
- path allowlist — only chat and model-list endpoints for the three providers;
- 2 MB request body limit;
- strips any `key=` query parameter;
- forwards streaming responses unchanged and sets `cache-control: no-store`;
- the access token can be rotated without touching the real keys.

### Known limitations

- Without the proxy, any script running on the same origin can read browser-stored keys. The strict CSP and the absence of third-party scripts mitigate this, but a key stored in a browser profile is also visible to anyone who can use that profile. Do not store keys on shared computers.
- Anthropic direct browser requests may be blocked by organization CORS settings; use the proxy in that case.
- The app has no accounts or server-side authorization; it is a single-user, local-first tool.

## Out of scope

- Vulnerabilities that require a compromised browser profile, malicious browser extensions, or physical access to an unlocked device.
- Denial of service against third-party provider APIs, or provider-side issues.
- Reports from automated scanners without a concrete, reproducible issue.
- Missing features that are not security bugs (please open a regular issue instead).

Thank you for helping keep Agent War Room and its users safe.
