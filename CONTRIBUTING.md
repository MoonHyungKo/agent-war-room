# Contributing to Agent War Room

Thanks for taking the time to contribute! Issues and pull requests are welcome — bug reports, documentation fixes, accessibility improvements, new providers/models and small focused features alike.

By participating in this project you agree to be respectful and constructive toward other contributors. By contributing, you agree that your contributions will be licensed under the project's [MIT License](LICENSE).

## Ways to contribute

| You want to… | Do this |
|---|---|
| Report a bug | Open an issue using the **Bug report** template |
| Suggest a feature | Open an issue using the **Feature request** template |
| Report a security vulnerability | **Do not open a public issue.** Follow [SECURITY.md](SECURITY.md) |
| Send a code or docs change | Open a pull request against `main` (see below) |

Before opening a new issue, please search the existing issues to avoid duplicates.

## Development setup

Agent War Room is a static web app with **no build step and no runtime dependencies**. Any static file server works:

```bash
git clone https://github.com/MoonHyungKo/agent-war-room.git
cd agent-war-room
python3 -m http.server 8080      # or: npm run serve
# open http://localhost:8080
```

ES modules require HTTP; opening `index.html` via `file://` will not work.

### Running the tests

Node.js **>= 20** is required for tests only (CI uses Node 22).

```bash
npm install                        # dev-only dependencies: playwright, axe-core
npm test                           # 30 unit tests (node --test)
npx playwright install chromium    # first time only
npm run serve &                    # http://localhost:8080
npm run test:e2e                   # 98 browser checks (Playwright + axe-core)
```

- Unit tests live in `tests/unit/*.test.mjs` and need no browser.
- Browser verification lives in `tests/verify.cjs`; it starts its own contexts, mocks the three providers with intercepted requests, and expects a running static server at the URL passed as the first argument.
- `.github/workflows/ci.yml` runs both on every push and pull request.

## Pull request process

1. Fork the repository and create a topic branch from `main` (e.g. `feat/provider-x`, `fix/mobile-modal`).
2. Keep changes focused; avoid unrelated refactors in the same PR.
3. Add or update tests for the behavior you change.
4. Run `npm test` and, when the UI or engine changes, `npm run test:e2e`; paste the results in the PR description.
5. Update `README.md` (and `UPGRADE_REPORT.md` if it is an engineering/QA change) when behavior or setup changes.
6. Open the pull request against `main` and fill in the [PR template](.github/pull_request_template.md).

## Coding guidelines

- **No build tooling, no frameworks, no runtime dependencies.** Keep the app plain HTML/CSS/ES modules so it stays deployable to any static host.
- **Respect the CSP.** `index.html` sets `script-src 'self'`; never add inline `<script>`, `on*` attributes, `eval`, or third-party scripts. Small boot logic belongs in `js/boot.js`.
- **Keep the engine ↔ UI event contract.** `js/engine.js` (live) and `js/demo.js` (demo) must emit the same events (documented in the header of `engine.js` and in the README's Architecture section). Events carry `agentId` because several agents can stream at once.
- **Escape everything you render.** Model output, user input and stored values must go through the Markdown renderer or escaping helpers; colors are restricted to `#hex`; links to `http(s)`/`mailto` only with `rel="noopener noreferrer"`.
- **Keep persisted data compatible.** The localStorage key is `awr.v2` (schema `version: 2`). Add migrations in `js/store.js` rather than breaking existing saved data. If you change the default team in `js/config.js`, bump `TEAM_REV` and add legacy identity lines as needed. Never persist runtime-only (`_`-prefixed) fields or attachment raw text.
- **Model metadata.** New models go into both `MODELS` and `PRICING` in `js/config.js`, with `temp` / `json` flags reflecting what the provider actually accepts. Use official API model IDs.
- **Accessibility.** Target WCAG 2.2 AA: keep labels/roles intact, keyboard operability, focus management in dialogs, and check both dark and light themes. The CI browser check runs axe-core on four views × two themes and fails on any violation.
- **Mobile.** Verify at 390 px width; the browser check asserts no horizontal overflow.
- **Secrets and personal data.** Never commit API keys, tokens, personal data or real prompts/conversations.
- **Commit messages.** Conventional style is appreciated: `feat: …`, `fix: …`, `docs: …`, `test: …`, `chore: …`, `refactor: …`.
- **Language.** The UI is Korean; code comments, docs and commit messages may be in Korean or English, matching the surrounding file.

## Review

Maintainers review PRs for correctness, test coverage, security (CSP/XSS/key handling), accessibility and scope. A PR may be asked to add tests or split unrelated changes. Small, well-described PRs are merged fastest.

Thank you for helping make Agent War Room better!
