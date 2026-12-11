# WebKit e2e runs landing on the login page: refresh token tied to the address

Recorded: 2026-12-11.

Home Assistant ties a refresh token to the client id it was issued to, and the client id is the address the frontend uses. The host reaches the e2e instance at `http://localhost:<port>`, but WebKit runs from the Playwright Docker image at `http://127.0.0.1:8123`. Global setup used to keep the host's session because its access token still worked; in the browser every `/auth/token` refresh was then refused, and 16 to 25 specs per WebKit run landed on the login page, a different set each time.

Fix (#202): `ensureSession` keeps a saved session only if its refresh token is accepted at this address, otherwise signs in again there, and `login()` checks the same before seeding. Red-first test: `harness.spec.ts`, "the browser's token refresh at login is accepted at this address". If WebKit specs land on the login page again, check the address and client id first. Details: [test/e2e/README.md](../../test/e2e/README.md#stale-state-and-sessions).

Sources: [PR #202](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/202).
