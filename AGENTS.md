# Leaflow release workflow

- Start feature and fix branches from the latest `test`. Target `test` for integration PRs.
- Merge into `test` first. Wait for Leaflow checks on that exact push and deploy the resulting artifact to the isolated `leaflow-test` Worker and D1 database. Never use production credentials, routes or data in test.
- Verify sign-in, the changed workflow and persisted state on the deployed test site. Record the tested commit and outcome. Fix failures on test and repeat.
- Only promote a tested revision from `test` to `main` after acceptance and release authorization. Never merge a feature branch directly into `main`. Keep `main` unchanged for test-only requests.
