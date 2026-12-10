import { expect, test, type Page } from "@playwright/test";

import type { MapModeConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";

/**
 * A manual point (go to) and a manual path stay on the map spot the user tapped when the card
 * changes width before Start: a sections-view resize, a window resize or a phone rotation. Runs in
 * Chromium and WebKit (playwright.config.ts), with no baselines. The taps are real mouse clicks on
 * the realistic floor plan. After the card grows from 400 to 700 px, the target sent to the vacuum
 * is unchanged, every marker sits at the same fraction of the map image as before, and it is
 * painted there (hiding it changes those pixels). At rotation 0 and 90, with and without
 * `coordinates_rounding`: the plan's calibration is one vacuum unit per 20 image pixels, so with
 * rounding the marker sits visibly on the rounded point the vacuum is sent to.
 */

const CARD = "better-xiaomi-vacuum-map-card";

interface HarnessWindow {
    visualHarness: {
        ready: boolean;
        mount: (config: XiaomiVacuumMapCardConfig) => Promise<boolean>;
    };
}

type Point = { x: number; y: number };

function config(selectionType: string, rotation: number, rounding: boolean): XiaomiVacuumMapCardConfig {
    return {
        type: "custom:better-xiaomi-vacuum-map-card",
        entity: "vacuum.roborock_s7",
        map_source: { camera: "camera.apartment_map" },
        calibration_source: { camera: true },
        vacuum_platform: "Xiaomi Miio",
        map_modes: [
            {
                name: selectionType,
                icon: "mdi:map-marker",
                selection_type: selectionType,
                repeats_type: "NONE",
                coordinates_rounding: rounding,
                service_call_schema: { service: "vacuum.send_command", service_data: { params: "[[selection]]" } },
            } as unknown as MapModeConfig,
        ],
        map_rotation: rotation,
        tiles: [],
        icons: [],
        persist_map_view: false,
    } as XiaomiVacuumMapCardConfig;
}

async function mount(page: Page, cardConfig: XiaomiVacuumMapCardConfig): Promise<void> {
    await page.setViewportSize({ width: 800, height: 1100 });
    await page.goto("/");
    await page.waitForFunction(() => (window as unknown as HarnessWindow).visualHarness?.ready);
    await page.evaluate(input => (window as unknown as HarnessWindow).visualHarness.mount(input), cardConfig);
    await expect(page.locator(CARD)).toBeVisible();
}

async function setCardWidth(page: Page, width: number): Promise<void> {
    await page.evaluate(cardWidth => {
        const root = document.getElementById("card-root");
        if (root) root.style.width = `${cardWidth}px`;
    }, width);
}

async function mapBox(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
    const box = await page.locator(CARD).locator("#map-image").boundingBox();
    if (!box) throw new Error("the map is not on screen");
    return box;
}

/** The marker circles: the point, or every point of the path. */
const MARKERS = "circle.manual-point, circle.manual-path-point";

/** Each marker's centre on screen, as a fraction of the map image's box. */
async function markerFractions(page: Page): Promise<Point[]> {
    const map = await mapBox(page);
    const markers = page.locator(CARD).locator(MARKERS);
    const result: Point[] = [];
    for (let i = 0; i < (await markers.count()); i++) {
        const box = (await markers.nth(i).boundingBox())!;
        result.push({
            x: (box.x + box.width / 2 - map.x) / map.width,
            y: (box.y + box.height / 2 - map.y) / map.height,
        });
    }
    return result;
}

/** Each marker's box on screen, grown by its stroke: the marker is a ring with a clear centre. */
async function markerBoxes(page: Page): Promise<Array<{ x: number; y: number; width: number; height: number }>> {
    const markers = page.locator(CARD).locator(MARKERS);
    const result = [];
    for (let i = 0; i < (await markers.count()); i++) {
        const box = (await markers.nth(i).boundingBox())!;
        result.push({ x: box.x - 2, y: box.y - 2, width: box.width + 4, height: box.height + 4 });
    }
    return result;
}

/** Whether hiding the selection overlay changes the pixels in `clip`. */
async function paintsAt(page: Page, clip: { x: number; y: number; width: number; height: number }): Promise<boolean> {
    const toggle = (hidden: boolean): Promise<void> =>
        page.locator(CARD).evaluate((card: Element, value: boolean) => {
            card.shadowRoot!.querySelectorAll(".manual-point-wrapper, .manual-path-wrapper").forEach(element => {
                (element as SVGElement).style.visibility = value ? "hidden" : "";
            });
        }, hidden);
    const shown = await page.screenshot({ clip, animations: "disabled" });
    await toggle(true);
    const hidden = await page.screenshot({ clip, animations: "disabled" });
    await toggle(false);
    return !shown.equals(hidden);
}

const target = (page: Page): Promise<unknown> =>
    page
        .locator(CARD)
        .evaluate((card: any) => JSON.parse(JSON.stringify(card._getSelection(card._getCurrentMode()).selection)));

/** Tap positions as fractions of the map image's box: inside the plan, away from each other. */
const TAPS: Record<string, Point[]> = {
    MANUAL_POINT: [{ x: 0.42, y: 0.55 }],
    MANUAL_PATH: [
        { x: 0.3, y: 0.35 },
        { x: 0.55, y: 0.45 },
        { x: 0.7, y: 0.65 },
    ],
};

/** The apartment calibration: one vacuum unit is 20 image pixels. */
const IMAGE_PIXELS_PER_UNIT = 20;

for (const selectionType of ["MANUAL_POINT", "MANUAL_PATH"]) {
    for (const rotation of [0, 90] as const) {
        for (const rounding of [false, true]) {
            test(`${selectionType} keeps its map spot through a card resize at map rotation ${rotation}${
                rounding ? " with coordinates_rounding" : ""
            }`, async ({ page }) => {
                await mount(page, config(selectionType, rotation, rounding));
                const taps = TAPS[selectionType];
                const before = await mapBox(page);
                for (const tap of taps) {
                    await page.mouse.click(before.x + tap.x * before.width, before.y + tap.y * before.height);
                }
                await expect(page.locator(CARD).locator(MARKERS)).toHaveCount(taps.length);
                const sent = await target(page);
                const fractions = await markerFractions(page);
                // Without rounding the marker is on the tap; with it, on the rounded point, at most
                // half a vacuum unit away along each axis.
                const natural = await page
                    .locator(CARD)
                    .evaluate((card: any) => [card.realImageWidth, card.realImageHeight] as [number, number]);
                const slack = rounding ? (0.5 * IMAGE_PIXELS_PER_UNIT) / Math.min(...natural) + 0.005 : 0.005;
                fractions.forEach((fraction, i) => {
                    expect(Math.abs(fraction.x - taps[i].x), `marker ${i} x at the tap`).toBeLessThan(slack);
                    expect(Math.abs(fraction.y - taps[i].y), `marker ${i} y at the tap`).toBeLessThan(slack);
                });

                // The card grows: the map is drawn larger, the markers must follow it.
                await setCardWidth(page, 700);
                await expect.poll(async () => (await mapBox(page)).width).toBeGreaterThan(before.width * 1.5);
                await expect
                    .poll(async () => (await markerFractions(page)).map(f => [f.x.toFixed(3), f.y.toFixed(3)]))
                    .toEqual(fractions.map(f => [f.x.toFixed(3), f.y.toFixed(3)]));
                expect(await target(page), "the target sent to the vacuum").toEqual(sent);
                for (const [i, box] of (await markerBoxes(page)).entries()) {
                    expect(await paintsAt(page, box), `marker ${i} is painted where it is laid out`).toBe(true);
                }
            });
        }
    }
}
