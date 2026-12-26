import { expect, test, type Page } from "@playwright/test";
import { PNG } from "pngjs";

import { apartment, floor, map, presets, secondFloor } from "../fixtures/apartment/presets";
import { settled } from "./support";

const card = "better-xiaomi-vacuum-map-card";

async function next(page: Page) {
    await page.locator(card).locator(".preset-selector-icon-wrapper").last().click();
    await settled(page);
}

// Mark one room's polygon so the screenshot identifies its footprint independently of the
// underlying snapshot (which can still be on screen while the next request is pending).
async function paint(page: Page) {
    const canvas = page.locator(card).locator("#map-image");
    const image = PNG.sync.read(await canvas.screenshot());
    let count = 0;
    let sumY = 0;
    for (let i = 0; i < image.data.length; i += 4) {
        if (image.data[i] === 255 && image.data[i + 1] === 0 && image.data[i + 2] === 255) {
            count++;
            sumY += Math.floor(i / 4 / image.width);
        }
    }
    return { count, y: sumY / count / image.height };
}

async function tapKitchen(page: Page, expected = ["11"]) {
    const box = (await page.locator(card).locator("#map-image").boundingBox())!;
    await page.mouse.click(box.x + (box.width * 30) / map.width, box.y + (box.height * 25) / map.height);
    await settled(page);
    expect(await page.evaluate(() => (window as any).visualHarness.selectedRoomIds())).toEqual(expected);
}

for (const swap of [true, false]) {
    const scenario = swap ? "swapped ids" : "equal bounds and a blank snapshot";
    test(`camera switch paints only the current floor with ${scenario}`, async ({ page }) => {
        let release!: () => void;
        const held = new Promise<void>(resolve => {
            release = resolve;
        });
        const snapshot = `**/camera_proxy/${floor}?*`;
        await page.route(snapshot, async route => {
            await held;
            const image = swap ? map : new PNG({ width: map.width, height: map.height });
            await route.fulfill({ contentType: "image/png", body: PNG.sync.write(image) });
        });
        await page.goto("/");
        await page.waitForFunction(() => (window as any).visualHarness?.ready);
        await page.evaluate(
            async ({ config, camera, id }) => {
                const harness = (window as any).visualHarness;
                harness.hass.states[camera.entity_id] = camera;
                await harness.mount(config);
                const style = document.createElement("style");
                style.textContent = `.room-outline { transition: none !important; fill: transparent !important; }
                .room-${id}-wrapper .room-outline { fill: #ff00ff !important; }`;
                harness.card.shadowRoot.append(style);
            },
            { config: presets(), camera: secondFloor(swap), id: swap ? 10 : 13 },
        );
        const first = await paint(page);
        expect(first.count).toBeGreaterThan(0);
        await next(page);
        expect.soft(await paint(page)).toEqual(first);
        const request = page.waitForRequest(snapshot);
        await next(page);
        await request;
        const pending = await paint(page);
        if (swap) {
            await tapKitchen(page);
            await tapKitchen(page, []);
        }
        release();
        await page
            .locator(card)
            .locator("#map-image-source")
            .evaluate((image: HTMLImageElement) => image.decode());
        await settled(page);
        const loaded = await paint(page);
        if (swap) {
            // Room 10 moves from the kitchen at the top to the living room below it.
            expect(first.y).toBeLessThan(0.25);
            expect.soft(pending.y).toBeGreaterThan(0.45);
            expect(loaded.y).toBeGreaterThan(0.45);
            await tapKitchen(page);
        } else {
            // The corridor's bounds include two small rooms cut out by colour detection.
            expect.soft(pending.count).toBeGreaterThan(first.count);
            expect(loaded.count).toBeGreaterThan(first.count);
        }
    });
}

test("two presets sharing a static image keep the painted room at the canvas scale", async ({ page }) => {
    const { x0, x1, y0, y1 } = apartment.attributes.rooms[10];
    const { additional_presets: _, ...base } = presets();
    const preset = {
        ...base,
        map_source: { image: "/fixtures/apartment/map.png" },
        calibration_source: { calibration_points: apartment.attributes.calibration_points },
        map_modes: [
            {
                template: "vacuum_clean_segment",
                predefined_selections: [
                    {
                        id: "10",
                        outline: [
                            [x0, y0],
                            [x1, y0],
                            [x1, y1],
                            [x0, y1],
                        ],
                    },
                ],
            },
        ],
    };
    await page.goto("/");
    await page.waitForFunction(() => (window as any).visualHarness?.ready);
    await page.evaluate(
        async config => {
            const harness = (window as any).visualHarness;
            await harness.mount(config);
            harness.card.style.setProperty("--map-card-room-outline-fill-color", "#ff00ff");
        },
        { ...preset, additional_presets: [{ ...preset, preset_name: "Same image" }] },
    );
    await settled(page);
    const first = await paint(page);
    expect(first.count).toBeGreaterThan(0);
    await next(page);
    expect(await paint(page)).toEqual(first);
});
