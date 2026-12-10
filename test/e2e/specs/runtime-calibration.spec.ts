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

async function setSensor(
    page: Page,
    state: string,
    { entity = SENSOR, attributes = {} }: { entity?: string; attributes?: Record<string, unknown> } = {},
): Promise<void> {
    const token = await freshAccessToken();
    const response = await page.request.post(`/api/states/${entity}`, {
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        data: { state, attributes: { friendly_name: "E2E calibration", ...attributes } },
    });
    if (!response.ok()) throw new Error(`calibration update failed: ${response.status()}`);
    const expected = JSON.stringify({ state, attributes });
    await expect
        .poll(() =>
            page.evaluate(
                ([id, keys]) => {
                    const entity = (document.querySelector("home-assistant") as any)?.hass?.states[id];
                    const attributes = Object.fromEntries(keys.map(key => [key, entity?.attributes?.[key]]));
                    return JSON.stringify({ state: entity?.state, attributes });
                },
                [entity, Object.keys(attributes)] as const,
            ),
        )
        .toBe(expected);
}

function reason(target: CardHandle) {
    return target.locator.locator(".calibration-warning-reason");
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
    await expect(reason(target)).toHaveText(`${SENSOR} is unavailable`);
    await shot(page, "runtime-calibration-unavailable");

    await setSensor(page, JSON.stringify(POINTS));
    await expect(warning(target)).toHaveCount(0);
    await expect(target.locator.locator(".map-controls-wrapper")).toBeVisible();

    await setSensor(page, "unknown");
    await expectWarned(target);
});

/*
 * The points in an attribute as JSON text, with numbers written as text: Home Assistant hands the
 * attribute to the frontend as the string it was set to. The card used to reject the text and
 * map three text points wrong both ways; it now reads them as it reads the same text in a state.
 */
test("an attribute holding the points as JSON text calibrates the map, and a flat set names why it does not", async ({
    loggedIn: page,
}) => {
    const entity = "sensor.e2e_calibration_attribute";
    const asText = POINTS.map(p => ({
        map: { x: `${p.map.x}`, y: `${p.map.y}` },
        vacuum: { x: `${p.vacuum.x}`, y: `${p.vacuum.y}` },
    }));
    await setSensor(page, "ok", { entity, attributes: { calibration_points: JSON.stringify(asText) } });
    await openDashboard(page, "/e2e-calibration/attribute");
    await waitForCard(page);
    const target = await card(page);
    await expect(target.locator.locator(".map-controls-wrapper")).toBeVisible();
    await expect(warning(target)).toHaveCount(0);
    const mapped = await target.locator.evaluate(element => {
        const converter = (element as any).coordinatesConverter;
        return [converter.mapToVacuum(50, 30), converter.vacuumToMap(500, 300)];
    });
    expect(mapped[0][0]).toBeCloseTo(500, 6);
    expect(mapped[0][1]).toBeCloseTo(300, 6);
    expect(mapped[1][0]).toBeCloseTo(50, 6);
    expect(mapped[1][1]).toBeCloseTo(30, 6);

    const onALine = [POINTS[0], POINTS[1], { map: { x: 400, y: 0 }, vacuum: { x: 0, y: 1500 } }];
    await setSensor(page, "ok", { entity, attributes: { calibration_points: onALine } });
    await expectWarned(target);
    await expect(reason(target)).toHaveText("The map points lie on one line");
});
