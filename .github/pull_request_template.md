## Summary

Briefly describe what this pull request changes and why.

## Related issue

Closes # (or "N/A")

## What changed

- 
- 

## How it was tested

- [ ] `npm test` (unit tests) — result:
- [ ] `npm run test:e2e` (browser verification, if the UI/engine changed) — result:
- [ ] Manual check in demo mode and/or live mode (describe briefly):

## Checklist

- [ ] Changes are focused on one topic; unrelated refactors are in a separate PR
- [ ] No inline scripts or third-party scripts were added (CSP `script-src 'self'`)
- [ ] Model output / user input is still escaped when rendered
- [ ] Persisted data stays compatible with `awr.v2` (migration added in `js/store.js` if needed); no `_` runtime fields or attachment text are saved
- [ ] `js/engine.js` and `js/demo.js` still emit the same event contract
- [ ] Tests were added or updated for the changed behavior
- [ ] Accessibility checked for both light and dark themes (axe-core passes in browser verification)
- [ ] Docs updated (`README.md`, and `UPGRADE_REPORT.md` if engineering/QA relevant)
- [ ] No API keys, tokens, personal data or real conversation content are included in the diff or screenshots
