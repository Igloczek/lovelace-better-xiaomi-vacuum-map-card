# e2e: the frontend runs without its service worker

Recorded: 2026-12-01.

Home Assistant's frontend registers a service worker about 1 s after boot; it precaches about 1,200 files, takes control about 10 s into a fresh context, and the frontend then calls `location.reload()`. In WebKit a spec that opened a dashboard during the install was reloaded under it ("Execution context was destroyed"). Playwright's `serviceWorkers: "block"` was tried and rejected: its `register()` resolves to nothing and the frontend throws a page error. The fix hides the Service Worker API on the context in `login()`, so the frontend takes its own no-worker path as on plain http.

Sources: [PR #141](https://github.com/Igloczek/lovelace-better-xiaomi-vacuum-map-card/pull/141).
