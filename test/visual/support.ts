import { expect, test, type Locator, type Page } from "@playwright/test";

/**
 * Waits for the condition a step needs instead of a fixed time: the mounted card idle (no pending
 * update, no delayed callback but the trailing map refresh, its preset generated), every finite
 * animation and transition finished, and both still true after two painted frames. See `settled()`
 * in `harness.js`. It returns as soon as that holds, so it is both faster and steadier than a sleep
 * long enough for a slow WebKit runner.
 */
export async function settled(page: Page): Promise<void> {
    await page.evaluate(() =>
        (window as unknown as { visualHarness: { settled: () => Promise<boolean> } }).visualHarness.settled(),
    );
}

/**
 * Takes screenshots of `clip` until two in a row are identical and returns that image, for a pixel
 * reading that must not catch a frame in between.
 */
export async function stableShot(
    page: Page,
    clip: { x: number; y: number; width: number; height: number },
    timeout = 5_000,
): Promise<Buffer> {
    const started = Date.now();
    let previous = await page.screenshot({ clip, animations: "disabled" });
    for (;;) {
        const next = await page.screenshot({ clip, animations: "disabled" });
        if (next.equals(previous)) return next;
        if (Date.now() - started > timeout) throw new Error("the screenshot did not hold still");
        previous = next;
    }
}

/**
 * Compares `locator` with its committed baseline in Chromium. The baselines are Chromium's (WebKit
 * rasterises text and antialiasing differently), so in WebKit the same test runs every geometry,
 * hit-test and colour assertion and skips only this comparison.
 */
export async function expectBaseline(locator: Locator, name: string): Promise<void> {
    if (test.info().project.name !== "chromium") return;
    await expect(locator).toHaveScreenshot(name);
}
