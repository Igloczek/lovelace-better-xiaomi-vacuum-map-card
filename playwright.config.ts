import { defineConfig } from "@playwright/test";

/**
 * Visual regression harness for the built card bundle.
 *
 * Kept out of the Vitest run and out of the main Build gate: `npm test` stays fast, and this suite
 * only runs on `workflow_dispatch` or on every push to a pull request labelled `visual` (see
 * .github/workflows/visual.yml).
 *
 * Every spec runs in Chromium and WebKit. Baselines are Chromium-only and must be regenerated inside the same Playwright image the workflow
 * uses, never on macOS. Install, build and test all run in the container, as your own user so the
 * bind-mounted checkout does not end up root-owned; `--platform linux/amd64` is required on Apple
 * Silicon because the committed baselines come from CI's amd64 runner:
 *
 *   docker run --rm --platform linux/amd64 -v "$PWD":/work -w /work -e HOME=/tmp \
 *       --user "$(id -u):$(id -g)" mcr.microsoft.com/playwright:v1.66.1-jammy \
 *       bash -lc 'npm ci && npm run build && npx playwright test --update-snapshots'
 *
 * Bumping @playwright/test means bumping the image tag and PLAYWRIGHT_VERSION in the workflow, then
 * regenerating every baseline. The workflow does not run `playwright install`, so a mismatch fails
 * instead of silently using a different Chromium.
 */
/**
 * The harness server's port. Override with VISUAL_PORT when another checkout's server already holds
 * the default: `reuseExistingServer` would otherwise test that checkout's bundle.
 */
const VISUAL_PORT = process.env.VISUAL_PORT ?? "4173";

/**
 * Specs that cannot run in WebKit, each with its reason; every other spec runs in both engines.
 * Empty today: touch gestures run in WebKit through `touch.ts`, and screenshot baselines are
 * compared in Chromium only (`expectBaseline` in `support.ts`) while WebKit runs the same assertions.
 */
const WEBKIT_EXCLUDED: Array<{ spec: string; reason: string }> = [];

export default defineConfig({
    testDir: "test/visual",
    testMatch: "**/*.spec.ts",
    outputDir: "test-results",
    snapshotPathTemplate: "{testDir}/__screenshots__/{testFileName}/{arg}{ext}",
    fullyParallel: false,
    workers: 1,
    forbidOnly: !!process.env.CI,
    retries: 0,
    timeout: 30_000,
    reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
    use: {
        baseURL: `http://127.0.0.1:${VISUAL_PORT}`,
        browserName: "chromium",
        viewport: { width: 800, height: 700 },
        deviceScaleFactor: 1,
        colorScheme: "light",
        locale: "en-US",
        timezoneId: "UTC",
        trace: "retain-on-failure",
        screenshot: "only-on-failure",
    },
    expect: {
        toHaveScreenshot: {
            // About 0.1 % of the pixels may differ, and only where the colour distance is small
            // enough to be antialiasing rather than a moved overlay.
            maxDiffPixelRatio: 0.001,
            animations: "disabled",
            caret: "hide",
        },
    },
    projects: [
        { name: "chromium" },
        // WebKit (Safari, the Home Assistant iOS and macOS apps) paints HTML in an SVG foreignObject
        // differently from Chromium, so every spec runs here too and proves its overlays by their
        // pixels. Screenshot baselines are Chromium's: `expectBaseline` compares them in Chromium only,
        // and WebKit runs the same tests' geometry and pixel assertions. A spec (or a test inside one)
        // that cannot run in WebKit is excluded by name with its reason, never left out by default.
        {
            name: "webkit",
            use: { browserName: "webkit" },
            testIgnore: WEBKIT_EXCLUDED.map(entry => entry.spec),
        },
    ],
    webServer: {
        command: "node test/visual/server.cjs",
        url: `http://127.0.0.1:${VISUAL_PORT}/`,
        reuseExistingServer: !process.env.CI && !process.env.VISUAL_OWN_SERVER,
        timeout: 30_000,
        env: { VISUAL_PORT },
    },
});
