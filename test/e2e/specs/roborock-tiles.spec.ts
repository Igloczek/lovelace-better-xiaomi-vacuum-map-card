import { expect, openDashboard, shot, test, waitForCard } from "./helpers";

/**
 * The tiles a core Roborock card generates on a real instance (issue #53). Core publishes the
 * vacuum's status and battery as sensors; the fake (custom_components/roborock) has them with the
 * unique ids core gives them, next to binary sensors and a total whose ids contain the same words.
 *
 * Real Home Assistant matters twice: it translates the status, and it draws the battery's level.
 */

const tileOf = (id: string) => `better-xvmc-tile[data-tile-id="${id}"]`;

test("a core Roborock card shows its status and battery", async ({ loggedIn: page }, info) => {
    await openDashboard(page, "/e2e-renames/roborock");
    await waitForCard(page);

    const status = page.locator(tileOf("status"));
    await expect(status).toHaveAttribute("data-entity", "sensor.fake_roborock_status");
    await expect(status.locator(".tile-title")).toHaveText("Status");
    await expect(status.locator(".tile-value")).toHaveText("Segment cleaning");

    const battery = page.locator(tileOf("battery_level"));
    await expect(battery).toHaveAttribute("data-entity", "sensor.fake_roborock_battery");
    await expect(battery.locator(".tile-title")).toHaveText("Battery");
    await expect(battery.locator(".tile-value")).toHaveText(/^81\s?%$/);
    // Home Assistant's icon for 81 %, not a fixed battery.
    await expect(battery.locator("ha-state-icon ha-icon")).toHaveJSProperty("icon", "mdi:battery-80");
    const icon = await battery.locator("ha-state-icon").boundingBox();
    expect(icon?.width).toBeGreaterThan(0);
    expect(icon?.height).toBeGreaterThan(0);

    await expect(page.locator(`${tileOf("cleaned_area")} .tile-value`)).toHaveText("17.50 m²");
    await shot(page, `roborock-tiles-${info.project.name}`);
});
