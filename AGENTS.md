# Leaflow release workflow

- Start feature and fix branches from the latest `test`. Target `test` for integration PRs.
- Merge into `test` first. Wait for Leaflow checks on that exact push and deploy the resulting artifact to the isolated `leaflow-test` Worker and D1 database. Never use production credentials, routes or data in test.
- Verify sign-in, the changed workflow and persisted state on the deployed test site. Record the tested commit and outcome. Fix failures on test and repeat.
- Only promote a tested revision from `test` to `main` after acceptance and release authorization. Never merge a feature branch directly into `main`. Keep `main` unchanged for test-only requests.

## Versioned releases

- For every version upgrade, bump the package and lockfile versions together and add `releases/vX.Y.Z.md` with matching user-facing notes under `## 简体中文` and `## English`. Keep previous notes.
- After authorized promotion, successful Cloudflare deployment and production verification, publish a GitHub Release at `/releases` with tag `vX.Y.Z` targeting the exact verified main SHA. Use the matching Markdown file as the release body. Verify the published tag, commit and both languages.
