import { expect, test, type Page } from "@playwright/test";
import { PNG } from "pngjs";

import { deepenForWhite, type Rgb } from "../../src/model/room-pill-palette";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";

/**
 * Theme colours in any CSS syntax, by the pixels, in Chromium and WebKit. The card reads its theme
 * colours to keep the room pill and the run's failure pill readable; a colour written as `hsl()`, a
 * named colour or `color-mix()` was ignored, so a dark theme got the default white pill and a light
 * failure colour carried white words it could not hold. Each engine serialises these colours
 * differently (`color(srgb ...)`, `oklab(...)`), so both are checked. No baselines.
 */

const CARD = "better-xiaomi-vacuum-map-card";

interface HarnessWindow {
    visualHarness: {
        ready: boolean;
        hass: Record<string, unknown> & { callService: (...args: unknown[]) => Promise<unknown> };
        mount: (config: XiaomiVacuumMapCardConfig) => Promise<boolean>;
        roomPoint: (roomId: string, fractionX?: number, fractionY?: number) => { x: number; y: number };
        selectedRoomIds: () => string[];
    };
}

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** `hsl(210 20% 15%)`: a dark pill. */
const PILL: Rgb = [31, 38, 46];
/** `gold`: the room name, readable on that pill. */
const NAME: Rgb = [255, 215, 0];
/** `color-mix(in srgb, red 50%, blue)`: the badge, dark enough for its white glyph. */
const BADGE: Rgb = [128, 0, 128];
/** `hsl(0 100% 65%)`, too light for white words: the failure pill deepens it. */
const FAILURE: Rgb = [255, 77, 77];

const THEME = `${CARD} {
    --map-card-room-pill-background-color: hsl(210 20% 15%);
    --map-card-room-pill-text-color: gold;
    --map-card-room-pill-badge-color: color-mix(in srgb, red 50%, blue);
    --map-card-run-failure-color: hsl(0 100% 65%);
}`;

const css = ([r, g, b]: Rgb) => `rgb(${r}, ${g}, ${b})`;

function config(): XiaomiVacuumMapCardConfig {
    return {
        type: "custom:better-xiaomi-vacuum-map-card",
        entity: "vacuum.roborock_s7",
        map_source: { camera: "camera.vacuum_map", refresh_button: false },
        calibration_source: { camera: true },
        vacuum_platform: "Xiaomi Miio",
        map_modes: [{ template: "vacuum_clean_segment", cleaning_order: true }],
        tiles: [],
        icons: [],
        persist_map_view: false,
    } as XiaomiVacuumMapCardConfig;
}

async function mount(page: Page): Promise<void> {
    await page.goto("/");
    await page.waitForFunction(() => (window as unknown as HarnessWindow).visualHarness?.ready);
    await page.addStyleTag({ content: THEME });
    await page.evaluate(cfg => (window as unknown as HarnessWindow).visualHarness.mount(cfg), config());
    await expect(page.locator(CARD)).toBeVisible();
    await page.locator(CARD).evaluate((card: Element) => {
        (card as unknown as { actionFeedback: { durations: Record<string, number> } }).actionFeedback.durations = {
            result: 1e9,
            failure: 1e9,
            resume: 1e9,
        };
    });
}

async function boxOf(page: Page, selector: string): Promise<Box> {
    const box = await page.locator(CARD).evaluate((card: Element, sel: string) => {
        const rect = card.shadowRoot!.querySelector(sel)?.getBoundingClientRect();
        return rect ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null;
    }, selector);
    expect(box, `${selector} is rendered`).not.toBeNull();
    return box!;
}

async function shot(page: Page, selector: string): Promise<PNG> {
    const box = await boxOf(page, selector);
    return PNG.sync.read(await page.screenshot({ clip: box, animations: "disabled", caret: "hide" }));
}

/** The share of a shot's pixels that are the colour, within a small tolerance. */
function share(png: PNG, [r, g, b]: Rgb, tolerance = 6): number {
    let count = 0;
    for (let i = 0; i < png.data.length; i += 4) {
        if (
            Math.abs(png.data[i] - r) <= tolerance &&
            Math.abs(png.data[i + 1] - g) <= tolerance &&
            Math.abs(png.data[i + 2] - b) <= tolerance
        )
            count++;
    }
    return count / (png.width * png.height);
}

/** A computed `rgb()` colour within `tolerance` of `expected` in every channel. */
function expectNear(value: string, expected: Rgb, label: string, tolerance = 2): void {
    const channels = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(value);
    expect(channels, `${label}: ${value} is an sRGB colour`).not.toBeNull();
    channels!
        .slice(1)
        .forEach((channel, i) =>
            expect(
                Math.abs(Number(channel) - expected[i]),
                `${label}: ${value} near ${css(expected)}`,
            ).toBeLessThanOrEqual(tolerance),
        );
}

async function computed(page: Page, selector: string, property: "color" | "backgroundColor"): Promise<string> {
    return page
        .locator(CARD)
        .evaluate(
            (card: Element, input: { selector: string; property: "color" | "backgroundColor" }) =>
                getComputedStyle(card.shadowRoot!.querySelector(input.selector)!)[input.property],
            { selector, property },
        );
}

test("a room pill follows a theme written in hsl(), a named colour and color-mix()", async ({ page }) => {
    await mount(page);
    const point = await page.evaluate(() =>
        (window as unknown as HarnessWindow).visualHarness.roomPoint("1", 0.25, 0.5),
    );
    await page.mouse.click(point.x, point.y);
    await expect
        .poll(() => page.evaluate(() => (window as unknown as HarnessWindow).visualHarness.selectedRoomIds()))
        .toEqual(["1"]);

    const pill = ".room-1-wrapper .room-pill";
    const badge = `${pill} .room-pill-badge`;
    await expect(page.locator(`${CARD} ${pill}`)).toBeVisible();
    expectNear(await computed(page, pill, "backgroundColor"), PILL, "the pill");
    expectNear(await computed(page, pill, "color"), NAME, "the name");
    // color-mix() halves 255; an engine may round 127.5 either way.
    expectNear(await computed(page, badge, "backgroundColor"), BADGE, "the badge");
    expect(await computed(page, badge, "color")).toBe("rgb(255, 255, 255)");

    // Painted: the pill's body in the theme's dark colour, the badge purple, the name gold.
    const pixels = await shot(page, pill);
    expect(share(pixels, PILL), "the pill body").toBeGreaterThan(0.3);
    expect(share(pixels, BADGE), "the badge").toBeGreaterThan(0.04);
    expect(share(pixels, NAME, 24), "the name").toBeGreaterThan(0.01);
    expect(share(pixels, [255, 255, 255], 6), "no default white pill").toBeLessThan(0.1);
});

test("the run's failure pill deepens a theme failure colour written in hsl()", async ({ page }) => {
    await mount(page);
    await page.evaluate(() => {
        (window as unknown as HarnessWindow).visualHarness.hass.callService = () =>
            Promise.reject({ code: "home_assistant_error", message: "Refused" });
    });
    await page.locator(CARD).evaluate((card: Element) => {
        (card as unknown as { selectableRooms: Array<{ click(): void }> }).selectableRooms[0].click();
        card.shadowRoot!.querySelector(".map-actions-item.main")!.dispatchEvent(
            new CustomEvent("action", { detail: { action: "tap" } }),
        );
    });
    const message = ".floating-feedback";
    await expect
        .poll(() =>
            page
                .locator(CARD)
                .evaluate(
                    (card: Element, sel: string) =>
                        (card.shadowRoot!.querySelector(sel) as HTMLElement | null)?.style.visibility,
                    message,
                ),
        )
        .toBe("visible");

    const fill = deepenForWhite(FAILURE);
    expect(fill, "the colour needs deepening").not.toEqual(FAILURE);
    // An engine may paint `hsl()`'s 76.5 as 76 or 77; the deepened fill follows within a step.
    expectNear(await computed(page, message, "backgroundColor"), fill, "the failure fill");
    expect(await computed(page, message, "color")).toBe("rgb(255, 255, 255)");
    const pixels = await shot(page, message);
    expect(share(pixels, fill), "the deepened failure fill").toBeGreaterThan(0.3);
    expect(share(pixels, FAILURE), "not the raw light colour").toBeLessThan(0.05);
});
