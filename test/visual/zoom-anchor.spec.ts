import { expect, test, type Page } from "@playwright/test";

import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import { pinch, touchGesture } from "./touch";

/**
 * Zooming keeps the map point where the user zooms: under the mouse wheel, between two pinching
 * fingers, and at the middle of the map for the zoom buttons. At every rotation, including the
 * right angles where the non-square map's rotated box is not where its translation starts.
 *
 * The point is a probe element laid out inside the transformed map content, so the browser's own
 * layout reports where it lands; nothing here recomputes the card's transform. Screenshot-free, so
 * it runs on any host and in WebKit (Safari, the Home Assistant iOS and macOS apps).
 */

const CARD = "better-xiaomi-vacuum-map-card";
const ROTATIONS = [0, 90, 180, 270, 30];
/** Where the probe sits inside the untransformed map content, as fractions of its size. */
const PROBE = { x: 0.35, y: 0.62 };
/** Zoom-in factor for a -100 px wheel step. */
const WHEEL_STEP = 4 / 3;
const TOLERANCE = 1.5;

interface Point {
    x: number;
    y: number;
}

type HarnessWindow = Window & {
    visualHarness: { ready: boolean; mount: (config: XiaomiVacuumMapCardConfig) => Promise<boolean> };
};

const pageErrors = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
    const errors: string[] = [];
    pageErrors.set(page, errors);
    page.on("pageerror", error => errors.push(`pageerror: ${error.message}`));
    page.on("console", message => {
        if (message.type() === "error") errors.push(`console.error: ${message.text()}`);
    });
});

test.afterEach(async ({ page }) => {
    expect(pageErrors.get(page) ?? []).toEqual([]);
});

async function mount(page: Page, rotation: number): Promise<void> {
    await page.goto("/");
    await page.waitForFunction(() => (window as unknown as HarnessWindow).visualHarness?.ready === true);
    await page.evaluate(input => (window as unknown as HarnessWindow).visualHarness.mount(input), {
        type: "custom:better-xiaomi-vacuum-map-card",
        entity: "vacuum.roborock_s7",
        map_source: { camera: "camera.apartment_map" },
        calibration_source: { camera: true },
        vacuum_platform: "Xiaomi Miio",
        map_modes: [{ template: "vacuum_clean_segment" }],
        map_rotation: rotation,
        tiles: [],
        icons: [],
        persist_map_view: false,
    } as XiaomiVacuumMapCardConfig);
    await expect(page.locator(CARD)).toBeVisible();
    // the probe: a zero-size element at a fixed point of the map content, moved by its transform
    await page.evaluate(probe => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
        const content = card.shadowRoot?.getElementById("map-zoomer-content") as HTMLElement;
        const marker = document.createElement("div");
        marker.id = "zoom-anchor-probe";
        marker.style.cssText = `position:absolute;left:${probe.x * 100}%;top:${probe.y * 100}%;width:0;height:0;pointer-events:none`;
        content.appendChild(marker);
    }, PROBE);
    await nextLayout(page);
}

function nextLayout(page: Page): Promise<void> {
    return page.evaluate(
        () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
}

function probe(page: Page): Promise<Point> {
    return page.evaluate(() => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
        const rect = (card.shadowRoot?.getElementById("zoom-anchor-probe") as HTMLElement).getBoundingClientRect();
        return { x: rect.left, y: rect.top };
    });
}

/**
 * Waits until the content's transform has finished its transition (the zoom buttons animate it),
 * by condition rather than time: a loaded WebKit on CI starts the 200 ms transition late.
 */
async function transformSettled(page: Page): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(
                    () =>
                        new Promise<boolean>(resolve => {
                            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
                            const content = card.shadowRoot?.getElementById("map-zoomer-content") as HTMLElement;
                            const probe = card.shadowRoot?.getElementById("zoom-anchor-probe") as HTMLElement;
                            const before = probe.getBoundingClientRect();
                            requestAnimationFrame(() =>
                                requestAnimationFrame(() => {
                                    const after = probe.getBoundingClientRect();
                                    resolve(
                                        content.style.transitionDuration === "0s" &&
                                            content.getAnimations().length === 0 &&
                                            before.left === after.left &&
                                            before.top === after.top,
                                    );
                                }),
                            );
                        }),
                ),
            { message: "the zoom transition has finished", intervals: [50] },
        )
        .toBe(true);
}

function scale(page: Page): Promise<number> {
    return page.evaluate(() => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
        return (card.shadowRoot?.getElementById("map-zoomer") as unknown as { scale: number }).scale;
    });
}

async function mapCentre(page: Page): Promise<Point> {
    const box = await page.locator(`${CARD} #map-zoomer`).boundingBox();
    expect(box).not.toBeNull();
    return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

function expectAt(actual: Point, expected: Point, label: string): void {
    const distance = Math.hypot(actual.x - expected.x, actual.y - expected.y);
    expect(
        distance,
        `${label}: at (${actual.x.toFixed(1)}, ${actual.y.toFixed(1)}), expected (${expected.x.toFixed(1)}, ${expected.y.toFixed(1)})`,
    ).toBeLessThanOrEqual(TOLERANCE);
}

test.describe("wheel zoom limits", () => {
    test("undoes a zoom-in step of the same size", async ({ page }) => {
        await mount(page, 0);
        const start = await probe(page);
        await page.mouse.move(start.x, start.y);
        await page.mouse.wheel(0, -100);
        await expect.poll(() => scale(page)).toBeCloseTo(WHEEL_STEP, 3);
        await page.mouse.wheel(0, 100);
        await expect.poll(() => scale(page)).toBeCloseTo(1, 3);
        await nextLayout(page);
        expectAt(await probe(page), start, "after zooming in and out");
    });

    // One step of a trackpad pinch (Control) or a fast wheel used to be ignored from 100 and 300 px.
    for (const { control, deltaY } of [
        { control: true, deltaY: 100 },
        { control: true, deltaY: 120 },
        { control: false, deltaY: 300 },
        { control: false, deltaY: 400 },
    ]) {
        test(`${control ? "Control + " : ""}${deltaY} px stops at the smallest scale`, async ({ page }) => {
            await mount(page, 0);
            const centre = await mapCentre(page);
            await page.mouse.move(centre.x, centre.y);
            if (control) await page.keyboard.down("Control");
            await page.mouse.wheel(0, deltaY);
            await expect.poll(() => scale(page)).toBe(0.5);
        });
    }

    test("ordinary steps reach the smallest scale", async ({ page }) => {
        await mount(page, 0);
        const centre = await mapCentre(page);
        await page.mouse.move(centre.x, centre.y);
        for (const expected of [0.75, 0.5625]) {
            await page.mouse.wheel(0, 100);
            await expect
                .configure({ soft: true })
                .poll(() => scale(page))
                .toBeCloseTo(expected, 3);
        }
        await page.mouse.wheel(0, 100);
        await expect.poll(() => scale(page)).toBe(0.5);
    });

    test("a 300 px step after 13 px reaches the floor at the pointer on a rotated map", async ({ page }) => {
        await mount(page, 30);
        const start = await probe(page);
        await page.mouse.move(start.x, start.y);
        await page.mouse.wheel(0, 13);
        await expect
            .configure({ soft: true })
            .poll(() => scale(page))
            .toBeCloseTo(300 / 313, 5);
        await page.mouse.wheel(0, 300);
        await expect.poll(() => scale(page)).toBe(0.5);
        await nextLayout(page);
        expectAt(await probe(page), start, "after reaching the minimum");
    });

    test("a -100 px step from 95× reaches the ceiling", async ({ page }) => {
        await mount(page, 0);
        const centre = await mapCentre(page);
        await page.mouse.move(centre.x, centre.y);
        await page.mouse.wheel(0, -28200);
        await expect.poll(() => scale(page)).toBe(95);
        await page.mouse.wheel(0, -100);
        await expect.poll(() => scale(page)).toBe(100);
    });
});

for (const rotation of ROTATIONS) {
    test.describe(`map rotated ${rotation}°`, () => {
        test("the mouse wheel zooms about the point under the pointer", async ({ page }) => {
            await mount(page, rotation);
            const start = await probe(page);
            await page.mouse.move(start.x, start.y);
            await page.mouse.wheel(0, -100);
            await expect.poll(() => scale(page)).toBeCloseTo(WHEEL_STEP, 3);
            await nextLayout(page);
            expectAt(await probe(page), start, "after one wheel step");

            await page.mouse.wheel(0, -100);
            await expect.poll(() => scale(page)).toBeCloseTo(WHEEL_STEP * WHEEL_STEP, 3);
            await nextLayout(page);
            expectAt(await probe(page), start, "after a second wheel step");
        });

        test.describe("on a touch screen", () => {
            test.use({ hasTouch: true });

            test("a pinch zooms about the point between the fingers", async ({ page, browserName }) => {
                await mount(page, rotation);
                const start = await probe(page);
                await touchGesture(page, browserName, pinch(start, 60, 150));
                await nextLayout(page);
                expect(await scale(page)).toBeGreaterThan(2);
                expectAt(await probe(page), start, "after the pinch");
            });
        });

        test("the zoom buttons zoom about the middle of the map", async ({ page }) => {
            await mount(page, rotation);
            const centre = await mapCentre(page);
            const start = await probe(page);
            for (const step of [1, 2]) {
                await page.locator(`${CARD} ha-icon[icon="mdi:magnify-plus"]`).click();
                await expect.poll(() => scale(page)).toBeCloseTo(1.5 ** step, 3);
                await transformSettled(page);
                const factor = 1.5 ** step;
                expectAt(
                    await probe(page),
                    { x: centre.x + factor * (start.x - centre.x), y: centre.y + factor * (start.y - centre.y) },
                    `after zoom-in ${step}`,
                );
            }
        });
    });
}
