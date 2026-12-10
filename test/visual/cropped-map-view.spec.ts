import { expect, test, type Page } from "@playwright/test";
import { PNG } from "pngjs";

import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import { CROP, croppedMapConfig } from "./cropped-map";

/**
 * The view maths on a cropped map (`map_source.crop`): a configured `map_view`, the reset control
 * and the rotation pivot land where the documentation says, measured from the cropped map the user
 * sees rather than from the uncropped image.
 *
 * The neutral view (scale 1, no offset, no rotation) shows the crop's window. The map point it shows
 * in the middle of the viewport is marked with a small green square laid out inside the map
 * content, so it moves with the content's transform. `map_view: {scale}` zooms about the middle of
 * the map area, exactly like the zoom control, so that point stays in the middle; `x`/`y` move it
 * by those screen pixels; rotation, by the configured angle or by a rotation step, pivots on the
 * middle of the map area. The square is found by its pixels, in Chromium and WebKit, and its layout
 * box must agree. No baselines.
 */

const CARD = "better-xiaomi-vacuum-map-card";
const MARKER_ID = "cropped-view-marker";
const MARKER_SIZE = 12;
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
    await page.goto("/");
    await page.waitForFunction(() => (window as unknown as HarnessWindow).visualHarness?.ready === true, undefined, {
        timeout: 15_000,
    });
});

test.afterEach(async ({ page }) => {
    expect(pageErrors.get(page) ?? []).toEqual([]);
});

/**
 * Mounts the cropped map and lays the marker out at the content point the neutral view shows in
 * the middle of the viewport: the viewport's middle, plus the crop's left and top margins.
 */
async function mount(page: Page, overrides: Partial<XiaomiVacuumMapCardConfig> = {}): Promise<void> {
    await page.evaluate(
        input => (window as unknown as HarnessWindow).visualHarness.mount(input),
        croppedMapConfig(overrides),
    );
    await expect(page.locator(CARD)).toBeVisible();
    await page.evaluate(
        ({ id, size, crop }) => {
            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
            const zoomer = card.shadowRoot?.getElementById("map-zoomer") as HTMLElement;
            const content = card.shadowRoot?.getElementById("map-zoomer-content") as HTMLElement;
            const marker = document.createElement("div");
            marker.id = id;
            // the layout box, not clientWidth/clientHeight, which round a fractional height
            const viewport = zoomer.getBoundingClientRect();
            const left = viewport.width / 2 + crop.left;
            const top = viewport.height / 2 + crop.top;
            marker.style.cssText =
                `position:absolute;left:${left - size / 2}px;top:${top - size / 2}px;width:${size}px;` +
                `height:${size}px;background:#00ff00;z-index:10;pointer-events:none`;
            content.appendChild(marker);
        },
        { id: MARKER_ID, size: MARKER_SIZE, crop: CROP },
    );
    await settled(page);
}

/** The middle of the map area, in client pixels. */
async function viewportCentre(page: Page): Promise<Point> {
    const box = await page.locator(`${CARD} #map-zoomer`).boundingBox();
    expect(box).not.toBeNull();
    return { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 };
}

/** Where the marker is laid out, from its layout box. */
function markerLayout(page: Page): Promise<Point> {
    return page.evaluate(id => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
        const rect = (card.shadowRoot?.getElementById(id) as HTMLElement).getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }, MARKER_ID);
}

function isMarkerGreen(png: PNG, index: number): boolean {
    return png.data[index + 1] > 200 && png.data[index] < 80 && png.data[index + 2] < 80;
}

/** Where the marker is painted: the centroid of its green pixels in the map area, in client pixels. */
async function markerPainted(page: Page): Promise<Point> {
    const box = await page.locator(`${CARD} #map-zoomer`).boundingBox();
    expect(box).not.toBeNull();
    const png = PNG.sync.read(await page.screenshot({ clip: box!, animations: "disabled", caret: "hide" }));
    let count = 0;
    let sumX = 0;
    let sumY = 0;
    for (let y = 0; y < png.height; y++) {
        for (let x = 0; x < png.width; x++) {
            if (isMarkerGreen(png, (y * png.width + x) * 4)) {
                count++;
                sumX += x + 0.5;
                sumY += y + 0.5;
            }
        }
    }
    expect(count, "the marker is painted inside the map area").toBeGreaterThan(MARKER_SIZE * MARKER_SIZE * 0.5);
    return { x: box!.x + sumX / count, y: box!.y + sumY / count };
}

/** The map itself paints no marker green, so every green pixel the check counts is the marker. */
async function expectNoGreenWithoutMarker(page: Page): Promise<void> {
    await page.evaluate(id => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
        (card.shadowRoot?.getElementById(id) as HTMLElement).style.visibility = "hidden";
    }, MARKER_ID);
    const box = await page.locator(`${CARD} #map-zoomer`).boundingBox();
    const png = PNG.sync.read(await page.screenshot({ clip: box!, animations: "disabled", caret: "hide" }));
    let count = 0;
    for (let index = 0; index < png.data.length; index += 4) if (isMarkerGreen(png, index)) count++;
    expect(count, "green pixels with the marker hidden").toBe(0);
    await page.evaluate(id => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
        (card.shadowRoot?.getElementById(id) as HTMLElement).style.visibility = "";
    }, MARKER_ID);
}

function expectAt(actual: Point, expected: Point, label: string): void {
    const distance = Math.hypot(actual.x - expected.x, actual.y - expected.y);
    expect(
        distance,
        `${label}: at (${actual.x.toFixed(1)}, ${actual.y.toFixed(1)}), expected (${expected.x.toFixed(1)}, ${expected.y.toFixed(1)})`,
    ).toBeLessThanOrEqual(TOLERANCE);
}

/** The marker is painted, and laid out, at `expected`. */
async function expectMarkerAt(page: Page, expected: Point, label: string): Promise<void> {
    expectAt(await markerPainted(page), expected, `${label} (painted)`);
    expectAt(await markerLayout(page), expected, `${label} (laid out)`);
}

/** Waits until the content's transform has finished any transition, by condition, not by time. */
async function settled(page: Page): Promise<void> {
    await expect
        .poll(
            () =>
                page.evaluate(
                    id =>
                        new Promise<boolean>(resolve => {
                            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
                            const content = card.shadowRoot?.getElementById("map-zoomer-content") as HTMLElement;
                            const marker = card.shadowRoot?.getElementById(id) as HTMLElement | null;
                            const before = marker?.getBoundingClientRect();
                            requestAnimationFrame(() =>
                                requestAnimationFrame(() => {
                                    const after = marker?.getBoundingClientRect();
                                    resolve(
                                        (content.style.transitionDuration || "0s") === "0s" &&
                                            content.getAnimations().length === 0 &&
                                            before?.left === after?.left &&
                                            before?.top === after?.top,
                                    );
                                }),
                            );
                        }),
                    MARKER_ID,
                ),
            { message: "the map transform has settled", intervals: [50] },
        )
        .toBe(true);
}

/** One 90° rotation step, the path the rotation gesture snaps through. */
async function rotateStep(page: Page): Promise<void> {
    await page.evaluate(() => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as unknown as { _rotateMap: () => void };
        card._rotateMap();
    });
    await settled(page);
}

/** A free rotation by `angle`, delivered as the pinch-zoom's rotation gesture event. */
async function rotateGesture(page: Page, angle: number): Promise<void> {
    await page.evaluate(angleDiff => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
        const zoomer = card.shadowRoot?.getElementById("map-zoomer") as HTMLElement;
        zoomer.dispatchEvent(new CustomEvent("pinch-rotate", { bubbles: true, detail: { angleDiff } }));
    }, angle);
    await settled(page);
}

function rotate(offset: Point, degrees: number): Point {
    const radians = (degrees * Math.PI) / 180;
    return {
        x: offset.x * Math.cos(radians) - offset.y * Math.sin(radians),
        y: offset.x * Math.sin(radians) + offset.y * Math.cos(radians),
    };
}

function plus(a: Point, b: Point): Point {
    return { x: a.x + b.x, y: a.y + b.y };
}

test("the neutral view shows the crop's window, with the marker in the middle", async ({ page }) => {
    await mount(page);
    await expectNoGreenWithoutMarker(page);
    await expectMarkerAt(page, await viewportCentre(page), "neutral view");
});

for (const scale of [1, 2.5]) {
    test(`map_view {scale: ${scale}} keeps the cropped map centred`, async ({ page }) => {
        await mount(page, { map_view: { scale } });
        await expectMarkerAt(page, await viewportCentre(page), `map_view scale ${scale}`);
    });
}

test("map_view x/y are screen offsets from the centred cropped map", async ({ page }) => {
    await mount(page, { map_view: { scale: 2.5, x: 40, y: -30 } });
    await expectMarkerAt(page, plus(await viewportCentre(page), { x: 40, y: -30 }), "map_view scale 2.5, x 40, y -30");
});

for (const rotation of [0, 90, 180, 270]) {
    test(`map_view rotation ${rotation} pivots on the middle of the cropped map area`, async ({ page }) => {
        await mount(page, { map_view: { scale: 2, x: 40, y: -30, rotation } });
        // The configured offsets stay screen offsets at every angle; the map turns about the middle.
        await expectMarkerAt(
            page,
            plus(await viewportCentre(page), { x: 40, y: -30 }),
            `map_view scale 2, x 40, y -30, rotation ${rotation}`,
        );
        // The rest of the map turned with it: a second point, laid out to the right of the first.
        const spot = await page.evaluate(() => {
            const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
            const marker = card.shadowRoot?.getElementById("cropped-view-marker") as HTMLElement;
            const twin = marker.cloneNode() as HTMLElement;
            twin.id = "cropped-view-twin";
            twin.style.left = `${parseFloat(marker.style.left) + 20}px`;
            twin.style.background = "transparent";
            marker.parentElement!.appendChild(twin);
            const rect = twin.getBoundingClientRect();
            return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
        });
        const centre = plus(await viewportCentre(page), { x: 40, y: -30 });
        expectAt(spot, plus(centre, rotate({ x: 40, y: 0 }, rotation)), `a point 20 px to the right at ${rotation}°`);
    });
}

test("each rotation step pivots on the middle of the cropped map area", async ({ page }) => {
    await mount(page, { map_view: { scale: 2, x: 40, y: -30 } });
    const centre = await viewportCentre(page);
    for (const rotation of [90, 180, 270, 360]) {
        await rotateStep(page);
        await expectMarkerAt(page, plus(centre, rotate({ x: 40, y: -30 }, rotation)), `after rotating to ${rotation}°`);
    }
});

test("a rotation gesture pivots on the middle of the cropped map area", async ({ page }) => {
    await mount(page, { map_view: { scale: 2, x: 40, y: -30 } });
    const centre = await viewportCentre(page);
    await rotateGesture(page, 30);
    await expectMarkerAt(page, plus(centre, rotate({ x: 40, y: -30 }, 30)), "after a 30° twist");
});

test("a rotation step from the neutral view keeps the cropped map's middle in place", async ({ page }) => {
    await mount(page);
    const centre = await viewportCentre(page);
    for (const rotation of [90, 180, 270]) {
        await rotateStep(page);
        await expectMarkerAt(page, centre, `after rotating to ${rotation}°`);
    }
});

test("the reset control returns to the configured map_view on a cropped map", async ({ page }) => {
    await mount(page, { map_view: { scale: 2.5, x: 40, y: -30, rotation: 90 } });
    const centre = await viewportCentre(page);
    const expected = plus(centre, { x: 40, y: -30 });
    await expectMarkerAt(page, expected, "the configured view");

    // Move away: zoom, turn and pan.
    await page.locator(`${CARD} ha-icon[icon="mdi:magnify-plus"]`).click();
    await settled(page);
    await rotateStep(page);
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x - 35, centre.y + 25, { steps: 5 });
    await page.mouse.up();
    await settled(page);

    await page.locator(`${CARD} ha-icon[icon="mdi:image-filter-center-focus"]`).click();
    await settled(page);
    await expectMarkerAt(page, expected, "after the reset");
});

test("the reset control returns a cropped map without map_view to the neutral view", async ({ page }) => {
    await mount(page);
    const centre = await viewportCentre(page);
    await page.locator(`${CARD} ha-icon[icon="mdi:magnify-plus"]`).click();
    await settled(page);
    await rotateStep(page);
    await page.locator(`${CARD} ha-icon[icon="mdi:image-filter-center-focus"]`).click();
    await settled(page);
    await expectMarkerAt(page, centre, "after the reset");
});
