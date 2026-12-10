import { expect, test, type Page } from "@playwright/test";

import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";

/**
 * A runtime calibration source the card cannot build a mapping from. The Valetudo RE template
 * documents an MQTT sensor as its calibration source, and that sensor is `unavailable` after every
 * Home Assistant restart until its retained message arrives: `JSON.parse("unavailable")` threw inside
 * `render()` and the card was blank. It now draws the map with the invalid-calibration warning, and
 * the map controls return as soon as the sensor reports its points.
 *
 * The warning is proven by its pixels, in Chromium and WebKit: hiding it must change its box. No
 * baselines.
 */

const CARD = "better-xiaomi-vacuum-map-card";
const SENSOR = "sensor.vacuum_calibration";
const WARNING = "Invalid calibration, please check your configuration";

/** The synthetic camera's own calibration, as the sensor publishes it. */
const POINTS = [
    { map: { x: 0, y: 0 }, vacuum: { x: 0, y: 0 } },
    { map: { x: 200, y: 0 }, vacuum: { x: 2000, y: 0 } },
    { map: { x: 0, y: 150 }, vacuum: { x: 0, y: 1500 } },
];

interface VisualWindow {
    visualHarness: {
        ready: boolean;
        hass: { states: Record<string, unknown> };
        mount: (config: XiaomiVacuumMapCardConfig) => Promise<boolean>;
    };
}

const config: XiaomiVacuumMapCardConfig = {
    type: "custom:better-xiaomi-vacuum-map-card",
    entity: "vacuum.roborock_s7",
    map_source: { camera: "camera.vacuum_map" },
    calibration_source: { entity: SENSOR },
    vacuum_platform: "Xiaomi Miio",
    map_modes: [{ template: "vacuum_clean_zone" }, { template: "vacuum_goto" }],
    tiles: [],
    icons: [],
    persist_map_view: false,
};

function sensorState(state: string): Record<string, unknown> {
    return {
        entity_id: SENSOR,
        state,
        attributes: { friendly_name: "Vacuum calibration" },
        last_changed: "2026-01-01T00:00:00.000Z",
        last_updated: "2026-01-01T00:00:00.000Z",
        context: { id: "visual-calibration", parent_id: null, user_id: null },
    };
}

/** Sets the sensor in the harness's hass, before the mount or on the mounted card as HA would. */
async function setSensor(page: Page, state: string): Promise<void> {
    await page.evaluate(
        async ({ entity }) => {
            const harness = (window as unknown as VisualWindow).visualHarness;
            harness.hass = {
                ...harness.hass,
                states: { ...harness.hass.states, [entity.entity_id as string]: entity },
            };
            const card = document.querySelector("better-xiaomi-vacuum-map-card") as
                | (HTMLElement & { hass: unknown; updateComplete: Promise<unknown> })
                | null;
            if (card) {
                card.hass = harness.hass;
                await card.updateComplete;
            }
        },
        { entity: sensorState(state) },
    );
}

function warning(page: Page) {
    return page.locator(CARD).locator("hui-warning", { hasText: WARNING });
}

/** Hiding the warning must change the pixels of its box: it is painted where it is laid out. */
async function expectPainted(page: Page): Promise<void> {
    const target = warning(page);
    await expect(target).toBeVisible();
    const box = (await target.boundingBox())!;
    expect(box.width).toBeGreaterThan(50);
    expect(box.height).toBeGreaterThan(5);
    const shown = await page.screenshot({ clip: box, animations: "disabled" });
    await target.evaluate(element => ((element as HTMLElement).style.visibility = "hidden"));
    const hidden = await page.screenshot({ clip: box, animations: "disabled" });
    await target.evaluate(element => ((element as HTMLElement).style.visibility = ""));
    expect(shown.equals(hidden), "the warning must be painted in its box").toBe(false);
}

test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.waitForFunction(() => (window as unknown as VisualWindow).visualHarness?.ready === true, undefined, {
        timeout: 15_000,
    });
});

test("an unavailable calibration sensor shows the warning and recovers when it reports", async ({ page }) => {
    await setSensor(page, "unavailable");
    await page.evaluate(input => (window as unknown as VisualWindow).visualHarness.mount(input), config);

    const card = page.locator(CARD);
    await expect(card.locator("#map-image")).toBeVisible();
    await expectPainted(page);
    await expect(card.locator(".map-controls-wrapper")).toHaveCount(0);

    // The retained MQTT message arrives: the map controls come back and the warning goes.
    await setSensor(page, JSON.stringify(POINTS));
    await expect(warning(page)).toHaveCount(0);
    await expect(card.locator(".map-controls-wrapper")).toBeVisible();

    // The broker drops again: the warning, not a blank card.
    await setSensor(page, "unknown");
    await expect(card.locator("#map-image")).toBeVisible();
    await expectPainted(page);
    await expect(card.locator(".map-controls-wrapper")).toHaveCount(0);
});
