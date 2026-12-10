import { expect, test, type Page } from "@playwright/test";

import type { MapModeConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import { touchGesture } from "./touch";

/**
 * A zone lets go when the mouse button is released off the map. Runs in Chromium and WebKit with
 * real mouse input (playwright.config.ts), and with touch input (`touch.ts`: real in Chromium, WebKit's
 * own touch and pointer events dispatched from script in WebKit). Before the fix a zone dragged off the card and released there stayed grabbed:
 * coming back over the map with no button pressed carried it along with the pointer.
 */

const CARD = "better-xiaomi-vacuum-map-card";

interface HarnessWindow {
    visualHarness: {
        ready: boolean;
        mount: (config: XiaomiVacuumMapCardConfig) => Promise<boolean>;
    };
}

type Point = { x: number; y: number };

function config(selectionType: string): XiaomiVacuumMapCardConfig {
    return {
        type: "custom:better-xiaomi-vacuum-map-card",
        entity: "vacuum.roborock_s7",
        map_source: { camera: "camera.vacuum_map" },
        calibration_source: { camera: true },
        vacuum_platform: "Xiaomi Miio",
        map_modes: [
            {
                name: "Zone",
                icon: "mdi:select-drag",
                selection_type: selectionType,
                repeats_type: "NONE",
                service_call_schema: { service: "vacuum.send_command", service_data: { params: "[[selection]]" } },
            } as unknown as MapModeConfig,
        ],
        tiles: [],
        icons: [],
        persist_map_view: false,
    } as XiaomiVacuumMapCardConfig;
}

async function mount(page: Page, selectionType: string): Promise<void> {
    await page.goto("/");
    await page.waitForFunction(() => (window as unknown as HarnessWindow).visualHarness?.ready);
    await page.evaluate(
        input => (window as unknown as HarnessWindow).visualHarness.mount(input),
        config(selectionType),
    );
    await expect(page.locator(CARD)).toBeVisible();
    await expect(page.locator(CARD).locator("polygon.manual-rectangle")).toHaveCount(1);
}

const zone = (page: Page): Promise<number[]> =>
    page.locator(CARD).evaluate((card: any) => card.selectedManualRectangles[0].toVacuum());

const grabbed = (page: Page): Promise<number> =>
    page.locator(CARD).locator(".manual-rectangle-wrapper.selected").count();

async function centreOf(page: Page, selector: string): Promise<Point> {
    const box = await page.locator(CARD).locator(selector).first().boundingBox();
    if (!box) throw new Error(`${selector} is not on screen`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A point beside the card at the height of `from`. */
async function besideTheCard(page: Page, from: Point): Promise<Point> {
    const card = (await page.locator(CARD).boundingBox())!;
    const outside = { x: card.x + card.width + 20, y: from.y };
    expect(outside.x, "the page has room beside the card").toBeLessThan(page.viewportSize()!.width);
    return outside;
}

/** A point on the map well clear of the zone: the map corner farthest from it. */
async function onTheMap(page: Page): Promise<Point> {
    const map = (await page.locator(CARD).locator("#map-image").boundingBox())!;
    const zoneBox = (await page.locator(CARD).locator("polygon.manual-rectangle").boundingBox())!;
    return {
        x: zoneBox.x - map.x > map.x + map.width - (zoneBox.x + zoneBox.width) ? map.x + 15 : map.x + map.width - 15,
        y: zoneBox.y - map.y > map.y + map.height - (zoneBox.y + zoneBox.height) ? map.y + 15 : map.y + map.height - 15,
    };
}

for (const selectionType of ["MANUAL_RECTANGLE", "MANUAL_ROTATABLE_RECTANGLE"]) {
    for (const handle of ["polygon.manual-rectangle", ".manual-rectangle-resize-circle"]) {
        test(`${selectionType}: ${handle} dragged off the card and released there lets go`, async ({ page }) => {
            await mount(page, selectionType);
            const before = await zone(page);
            const start = await centreOf(page, handle);
            const outside = await besideTheCard(page, start);

            await page.mouse.move(start.x, start.y);
            await page.mouse.down();
            await page.mouse.move(start.x + 15, start.y + 10, { steps: 4 });
            expect(await zone(page), "the zone follows the pressed mouse").not.toEqual(before);
            expect(await grabbed(page)).toBe(1);
            await page.mouse.move(outside.x, outside.y, { steps: 8 });
            await page.mouse.up();
            await expect.poll(() => grabbed(page), { message: "released off the card, the zone is let go" }).toBe(0);
            const released = await zone(page);
            const onMap = await onTheMap(page);

            // Back over the map with no button pressed: the zone stays where it was let go.
            await page.mouse.move(onMap.x, onMap.y, { steps: 10 });
            await page.mouse.move(onMap.x - 20, onMap.y - 20, { steps: 4 });
            expect(await zone(page)).toEqual(released);
            expect(await grabbed(page)).toBe(0);

            // And it can still be dragged again.
            const again = await centreOf(page, "polygon.manual-rectangle");
            await page.mouse.move(again.x, again.y);
            await page.mouse.down();
            await page.mouse.move(again.x + 10, again.y + 10, { steps: 4 });
            await page.mouse.up();
            expect(await zone(page)).not.toEqual(released);
            expect(await grabbed(page)).toBe(0);
        });
    }

    test(`${selectionType}: released over the map beside the zone, the zone lets go`, async ({ page }) => {
        await mount(page, selectionType);
        const start = await centreOf(page, "polygon.manual-rectangle");
        const onMap = await onTheMap(page);
        await page.mouse.move(start.x, start.y);
        await page.mouse.down();
        await page.mouse.move(start.x + 15, start.y + 10, { steps: 4 });
        // A jump faster than the zone can follow: the release lands on the map, not on the zone.
        await page.mouse.move(onMap.x, onMap.y);
        await page.mouse.up();
        await expect.poll(() => grabbed(page)).toBe(0);
        const released = await zone(page);
        await page.mouse.move(onMap.x - 30, onMap.y - 30, { steps: 6 });
        expect(await zone(page)).toEqual(released);
    });
}

test.describe("touch", () => {
    test.use({ hasTouch: true });

    test("a touch drag moves the zone and lets go when the finger lifts off the card", async ({
        page,
        browserName,
    }) => {
        await mount(page, "MANUAL_RECTANGLE");
        const before = await zone(page);
        const start = await centreOf(page, "polygon.manual-rectangle");
        const outside = await besideTheCard(page, start);
        const frames = [1, 2, 3, 4, 5, 6].map(step => [{ x: start.x + 4 * step, y: start.y + 3 * step }]);
        // Stop over the zone first, to read that it followed the finger, then go on off the card.
        await touchGesture(page, browserName, [[start], ...frames, [outside]], {
            beforeFrame: async index => {
                if (index === frames.length + 1) {
                    expect(await zone(page), "the zone follows the finger").not.toEqual(before);
                }
            },
        });
        await expect.poll(() => grabbed(page)).toBe(0);
        const released = await zone(page);

        // A later mouse move over the map does not carry the zone.
        const again = await centreOf(page, "polygon.manual-rectangle");
        await page.mouse.move(again.x + 40, again.y + 40, { steps: 4 });
        expect(await zone(page)).toEqual(released);
    });

    test("a touch drag on the resize handle resizes the zone", async ({ page, browserName }) => {
        await mount(page, "MANUAL_RECTANGLE");
        const [x1, y1, x2, y2] = await zone(page);
        const start = await centreOf(page, "circle.manual-rectangle-resize-circle");
        await touchGesture(page, browserName, [
            [start],
            ...[1, 2, 3, 4, 5, 6].map(step => [{ x: start.x + 5 * step, y: start.y + 4 * step }]),
        ]);
        await expect.poll(() => grabbed(page)).toBe(0);
        const [rx1, ry1, rx2, ry2] = await zone(page);
        // One corner stays, the zone grows: by area, whatever the vacuum axes' directions are.
        expect([rx1, ry1, rx2, ry2]).not.toEqual([x1, y1, x2, y2]);
        expect(Math.abs((rx2 - rx1) * (ry2 - ry1))).toBeGreaterThan(Math.abs((x2 - x1) * (y2 - y1)));
    });
});
