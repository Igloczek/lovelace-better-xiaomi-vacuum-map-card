import type { Page } from "@playwright/test";

import { freshAccessToken } from "../support/ha-websocket";
import { card, expect, openDashboard, shot, test, waitForCard, type CardHandle } from "./helpers";

/**
 * A calibration read from an entity's state (`calibration_source.entity`, the Valetudo RE template's
 * documented MQTT sensor) on a real dashboard (`e2e-calibration`). After a Home Assistant restart the
 * sensor is `unavailable` until its retained message arrives: the card used to throw inside its render
 * and stay blank. It now draws the map with the invalid-calibration warning, and the frontend's next
 * update with the points brings the map controls back.
 */

const SENSOR = "sensor.e2e_calibration";
const WARNING = "Invalid calibration, please check your configuration";
/** The fixture camera's calibration (1 image px = 10 vacuum units), as the sensor publishes it. */
const POINTS = [
    { map: { x: 0, y: 0 }, vacuum: { x: 0, y: 0 } },
    { map: { x: 200, y: 0 }, vacuum: { x: 2000, y: 0 } },
    { map: { x: 0, y: 150 }, vacuum: { x: 0, y: 1500 } },
];

async function setSensor(page: Page, state: string): Promise<void> {
    const token = await freshAccessToken();
    const response = await page.request.post(`/api/states/${SENSOR}`, {
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        data: { state, attributes: { friendly_name: "E2E calibration" } },
    });
    if (!response.ok()) throw new Error(`calibration update failed: ${response.status()}`);
    await expect
        .poll(() =>
            page.evaluate(id => (document.querySelector("home-assistant") as any)?.hass?.states[id]?.state, SENSOR),
        )
        .toBe(state);
}

function warning(target: CardHandle) {
    return target.locator.locator("hui-warning", { hasText: WARNING });
}

async function expectWarned(target: CardHandle): Promise<void> {
    await expect(warning(target)).toBeVisible();
    await expect(target.locator.locator("#map-image")).toBeVisible();
    await expect(target.locator.locator(".map-controls-wrapper")).toHaveCount(0);
}

test("an unavailable calibration entity shows the warning, and the map controls return with its points", async ({
    loggedIn: page,
}) => {
    await setSensor(page, "unavailable");
    await openDashboard(page, "/e2e-calibration/entity");
    await waitForCard(page);
    const target = await card(page);
    await expectWarned(target);
    await shot(page, "runtime-calibration-unavailable");

    await setSensor(page, JSON.stringify(POINTS));
    await expect(warning(target)).toHaveCount(0);
    await expect(target.locator.locator(".map-controls-wrapper")).toBeVisible();

    await setSensor(page, "unknown");
    await expectWarned(target);
});
