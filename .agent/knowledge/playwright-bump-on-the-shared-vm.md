# Bumping Playwright on the shared VM

Recorded: 2026-12-14.

- The host's e2e Chromium is Playwright's own download, not the image's. After a `@playwright/test`
  bump run `npx playwright install chromium chromium-headless-shell` before the e2e suite, or every
  Chromium test fails at `browserType.launch` ("Executable doesn't exist"). WebKit still runs only in
  the image ([webkit-only-in-playwright-image](webkit-only-in-playwright-image.md)).
- `scripts/verify --ci` runs four visual shards side by side. On the shared VM under other agents'
  load (load average above 30 on 6 cores), the 1.66.0 bump's first run failed 19 tests with no
  screenshot diff: card-feedback busy and success states (the element gone between two `evaluate`
  calls, contrast measured mid-transition), apartment taps, and WebKit `map_view` offsets 75 px off.
  The same files passed alone in the image with two workers, so they were timing, not the browser
  update. Rerun the failing files alone before you regenerate a baseline, and use
  `VERIFY_VISUAL_SHARDS=2` for the final `--ci` run when the VM is busy.
- A Playwright bump needs new baselines only where `toHaveScreenshot` reports a diff; 1.66.0
  (Chromium 160, WebKit 27.2) changed none, nor did 1.66.1 (2026-12-21).
- Four places move together: `@playwright/test` (exact), the job image tag with its digest and
  `PLAYWRIGHT_VERSION` in `visual.yml` (`docker buildx imagetools inspect <image>:<tag> --format '{{.Manifest.Digest}}'`), and the image named in `playwright.config.ts` and both READMEs. A missed
  `PLAYWRIGHT_VERSION` stops `scripts/verify --ci` in its visual leg ("the image and the baselines
  are pinned to …") before any test runs.

Sources: the 2026-12-14 and 2026-12-21 dependencies pull requests ("Dependencies: weekly update").
