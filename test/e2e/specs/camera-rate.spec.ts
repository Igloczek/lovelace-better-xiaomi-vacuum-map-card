import {
    expect,
    openDashboard,
    card,
    bumpCamera,
    cameraRequests,
    resetCamera,
    resetCameraRequests,
    serviceCall,
    shot,
    test,
    waitForCard,
} from "./helpers";

/**
 * Camera request rate on the real instance with a controllable camera.
 *
 * The fixture camera counts every image request, so this measures what the card actually asks the
 * backend for while entity state changes, on a camera update, and while the tab is hidden.
 */
test("camera requests follow the refresh policy on a real instance", async ({ loggedIn: page }) => {
    await openDashboard(page, "/e2e-map/map");
    await waitForCard(page);
    const target = await card(page);
    await expect
        .poll(async () =>
            target.evaluate(element => {
                const image = element.shadowRoot.getElementById("map-image-source") as HTMLImageElement;
                return image?.complete && image.naturalWidth > 0;
            }),
        )
        .toBe(true);

    await resetCamera(page);
    await resetCameraRequests(page);

    const vacuum = "vacuum.demo_vacuum_0_ground_floor";
    // Alternates the demo vacuum between cleaning and idle, and waits until the card has the state.
    const updateVacuum = async (index: number): Promise<void> => {
        const start = index % 2 === 0;
        await serviceCall("vacuum", start ? "start" : "stop", { entity_id: vacuum });
        await expect
            .poll(() => target.evaluate((element, entity) => element.hass.states[entity]?.state, vacuum))
            .toBe(start ? "cleaning" : "idle");
        await target.evaluate(element => element.updateComplete);
    };

    // Real vacuum state changes re-render the card; they must not ask for a new snapshot. Each one
    // is waited for until the card has it, not for a fixed time.
    for (let index = 0; index < 6; index++) await updateVacuum(index);
    // The policy reloads on a camera change or once per 5 s window, so a burst of ordinary entity
    // updates must not request anything inside the window. Allow the one interval refresh that may
    // land if the window happened to turn over during the burst. Time is under test from here on:
    // the card's 5 s window runs on real timers in Home Assistant's live frontend, whose own timers
    // a page clock would stop too.
    await page.waitForTimeout(1200);
    const duringUpdates = (await cameraRequests(page)).total ?? 0;
    expect(duringUpdates).toBeLessThanOrEqual(1);

    // The interval: twelve seconds of vacuum updates with no camera change must produce one refresh
    // per interval (about two), never one per update. One update reaches the card every 500 ms.
    await resetCameraRequests(page);
    for (let index = 0; index < 24; index++) {
        const slot = Date.now();
        await updateVacuum(index);
        await page.waitForTimeout(Math.max(0, 500 - (Date.now() - slot)));
    }
    const intervalCount = (await cameraRequests(page)).total ?? 0;
    expect(intervalCount, "the interval must refresh, and only once per window").toBeGreaterThanOrEqual(1);
    expect(intervalCount, "vacuum updates must not trigger a request each").toBeLessThanOrEqual(4);

    // A camera state change is a real new map: exactly one new request, measured from a fresh count.
    await resetCameraRequests(page);
    await bumpCamera(page);
    await expect.poll(async () => (await cameraRequests(page)).total ?? 0, { timeout: 10_000 }).toBe(1);
    const beforeInterval = (await cameraRequests(page)).total ?? 0;
    // One whole 5 s window, and a little more, must bring at most the one interval refresh.
    await page.waitForTimeout(6000);
    expect((await cameraRequests(page)).total ?? 0).toBeLessThanOrEqual(beforeInterval + 1);

    // A hidden tab must not request snapshots, even when the camera changes.
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    const hiddenBefore = (await cameraRequests(page)).total ?? 0;
    await bumpCamera(page);
    await bumpCamera(page);
    // An absence over time: a hidden tab that did load would have asked by now.
    await page.waitForTimeout(2500);
    expect((await cameraRequests(page)).total ?? 0).toBe(hiddenBefore);

    // Becoming visible again applies one refresh for the changes that were held back.
    await page.evaluate(() => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
        document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect
        .poll(async () => ((await cameraRequests(page)).total ?? 0) - hiddenBefore, { timeout: 10_000 })
        .toBe(1);

    await shot(page, "11-camera-rate");
});
