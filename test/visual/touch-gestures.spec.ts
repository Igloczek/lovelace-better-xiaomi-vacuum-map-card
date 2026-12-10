import { expect, test, type Page } from "@playwright/test";
import { settled } from "./support";

import {
    CARD,
    cardConfig,
    cardState,
    expectCentre,
    livingRoomAlignmentError,
    mount,
    setContainerWidth,
    setZoom,
    storedEntryCount,
    viewCentre,
    type VisualWindow,
} from "./map-view-helpers";
import { drag, pinch, touchGesture, twist, type TouchPoint } from "./touch";

/**
 * Touch gestures on the map, in Chromium and WebKit (Safari and the Home Assistant iOS and macOS
 * apps): pinch-zoom, the two-finger twist that rotates the map, one- and two-finger pans, the map
 * lock, and room taps on a zoomed and rotated map. `touch.ts` says which input is real in each
 * engine: taps are real in both, moving gestures are real in Chromium and dispatched as WebKit's
 * own pointer and touch events in WebKit.
 *
 * Screenshot-free: the assertions read the transform the browser renders, the overlay's laid-out
 * box against the room in the rendered image, and the card's selection.
 */

const pageErrors = new WeakMap<Page, string[]>();

test.use({ hasTouch: true });

test.beforeEach(async ({ page }) => {
    const errors: string[] = [];
    pageErrors.set(page, errors);
    page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
    page.on("console", message => {
        if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
    });
    await page.goto("/");
    await page.waitForFunction(() => (window as unknown as VisualWindow).visualHarness?.ready === true, undefined, {
        timeout: 15_000,
    });
    await setContainerWidth(page, 400);
});

test.afterEach(async ({ page }) => {
    expect(pageErrors.get(page) ?? []).toEqual([]);
});

async function mapCentre(page: Page): Promise<TouchPoint> {
    const box = await page.locator(`${CARD} #map-zoomer`).boundingBox();
    expect(box).not.toBeNull();
    return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

function transformOf(page: Page): Promise<string> {
    return page.evaluate(() => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
        return getComputedStyle(card.shadowRoot?.getElementById("map-zoomer-content") as HTMLElement).transform;
    });
}

function selectedRooms(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as unknown as {
            selectedRooms: Array<{ toVacuum: () => unknown }>;
        };
        return (card.selectedRooms ?? []).map(room => String(room.toVacuum()));
    });
}

/**
 * Where a point of the fixture image (200 × 150 px) is on screen now, through the transform the
 * browser renders, so it follows any zoom, pan and rotation.
 */
function imagePointOnScreen(page: Page, x: number, y: number): Promise<TouchPoint> {
    return page.evaluate(
        input => {
            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
            const root = card.shadowRoot as ShadowRoot;
            const image = root.getElementById("map-image") as HTMLElement;
            const content = root.getElementById("map-zoomer-content") as HTMLElement;
            const zoomer = (root.getElementById("map-zoomer") as HTMLElement).getBoundingClientRect();
            const matrix = new DOMMatrix(getComputedStyle(content).transform);
            const point = matrix.transformPoint(
                new DOMPoint((image.offsetWidth * input.x) / 200, (image.offsetHeight * input.y) / 150),
            );
            return { x: point.x + zoomer.x, y: point.y + zoomer.y };
        },
        { x, y },
    );
}

/** The living room (room 1) is 100..170 × 20..70 of the fixture image; its middle and a corner. */
const LIVING_ROOM = { x: 135, y: 45 };

test.describe("touch gestures", () => {
    test("a pinch zooms in and keeps the room overlay on its room", async ({ page, browserName }) => {
        await mount(page, cardConfig());
        const centre = await mapCentre(page);

        await touchGesture(page, browserName, pinch(centre, 60, 150));

        expect((await cardState(page)).mapScale).toBeGreaterThan(2);
        await expect.poll(() => livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);
        // Lifting two fingers after a pinch is not a room tap.
        expect(await selectedRooms(page)).toEqual([]);
    });

    test("a two-finger twist rotates the map, keeps the overlay aligned and is remembered", async ({
        page,
        browserName,
    }) => {
        await mount(page, cardConfig());
        const centre = await mapCentre(page);

        await touchGesture(page, browserName, twist(centre, 70, 40));
        const rotated = await cardState(page);
        // The deadzone eats the first few degrees; what remains is a clear, unsnapped rotation.
        expect(rotated.mapRotation).toBeGreaterThan(20);
        expect(rotated.mapRotation).toBeLessThan(45);
        await expect.poll(() => livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);
        // The fingers lifting over a room is the end of a rotation, not a room tap.
        expect(await selectedRooms(page)).toEqual([]);

        await expect.poll(() => storedEntryCount(page)).toBeGreaterThan(0);
        await settled(page);
        await mount(page, cardConfig());
        expect((await cardState(page)).mapRotation).toBeCloseTo(rotated.mapRotation, 5);
    });

    test("a twist that ends near a right angle snaps to it", async ({ page, browserName }) => {
        await mount(page, cardConfig());
        await touchGesture(page, browserName, twist(await mapCentre(page), 70, 95, 19));
        const rotation = (await cardState(page)).mapRotation;
        expect([90, 450, -270]).toContain(Math.round(rotation));
    });

    test("a one-finger drag pans a zoomed map", async ({ page, browserName }) => {
        await mount(page, cardConfig());
        await setZoom(page, 2, { x: 0.5, y: 0.5 });
        const before = await viewCentre(page);

        await touchGesture(page, browserName, drag([await mapCentre(page)], 60, 0));

        const after = await viewCentre(page);
        // Dragging right by 60 px at zoom 2 moves the view 30 content px left: 7.5 % of 400 px.
        expect(before.x - after.x).toBeGreaterThan(0.05);
        expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(0.01);
        await expect.poll(() => livingRoomAlignmentError(page)).toBeLessThanOrEqual(1.5);
        // Lifting the finger after a pan is not a room tap.
        expect(await selectedRooms(page)).toEqual([]);
    });

    test("a locked map ignores one-finger pans and two-finger twists", async ({ page, browserName }) => {
        await mount(page, cardConfig());
        await page.locator(`${CARD} ha-icon[icon="mdi:lock-open"]`).click();
        await expect(page.locator(`${CARD} ha-icon[icon="mdi:lock"]`)).toHaveCount(1);
        const before = await transformOf(page);
        const centre = await mapCentre(page);

        await touchGesture(page, browserName, drag([centre], 80, 40));
        await touchGesture(page, browserName, twist(centre, 70, 60));
        await touchGesture(page, browserName, pinch(centre, 60, 150));
        await touchGesture(
            page,
            browserName,
            drag(
                [
                    { x: centre.x - 40, y: centre.y },
                    { x: centre.x + 40, y: centre.y },
                ],
                60,
                0,
            ),
        );

        expect(await transformOf(page)).toBe(before);
        expect((await cardState(page)).mapRotation).toBe(0);
    });

    test("with two_finger_pan one finger leaves the map alone and two fingers pan it", async ({
        page,
        browserName,
    }) => {
        await mount(page, cardConfig({ two_finger_pan: true, map_rotation_gesture: false }));
        await setZoom(page, 2, { x: 0.5, y: 0.5 });
        const before = await viewCentre(page);
        const centre = await mapCentre(page);

        await touchGesture(page, browserName, drag([centre], 60, 0));
        expectCentre(await viewCentre(page), before, "after a one-finger drag");

        await touchGesture(
            page,
            browserName,
            drag(
                [
                    { x: centre.x - 40, y: centre.y },
                    { x: centre.x + 40, y: centre.y },
                ],
                60,
                0,
            ),
        );
        const after = await viewCentre(page);
        // Dragging right by 60 px at zoom 2 moves the view 30 content px left: 7.5 % of 400 px.
        expect(before.x - after.x).toBeGreaterThan(0.05);
        expect((await cardState(page)).mapRotation).toBe(0);
    });

    test("a one-finger tap on a room still selects it", async ({ page }) => {
        await mount(page, cardConfig());
        const point = await imagePointOnScreen(page, LIVING_ROOM.x, LIVING_ROOM.y);
        await page.touchscreen.tap(point.x, point.y);
        await expect.poll(() => selectedRooms(page)).toEqual(["1"]);
    });

    test("after a pinch and a twist, a tap selects the room under the finger", async ({ page, browserName }) => {
        await mount(page, cardConfig());
        const centre = await mapCentre(page);
        await touchGesture(page, browserName, pinch(centre, 60, 110));
        await touchGesture(page, browserName, twist(centre, 70, 40));
        const state = await cardState(page);
        expect(state.mapScale).toBeGreaterThan(1.3);
        expect(state.mapRotation).toBeGreaterThan(20);
        expect(await selectedRooms(page)).toEqual([]);

        // A corner of the living room, so a wrong hit-test lands on its neighbour or the floor.
        const point = await imagePointOnScreen(page, 108, 28);
        await page.touchscreen.tap(point.x, point.y);
        await expect.poll(() => selectedRooms(page)).toEqual(["1"]);
        await page.touchscreen.tap(point.x, point.y);
        await expect.poll(() => selectedRooms(page)).toEqual([]);
    });
});
