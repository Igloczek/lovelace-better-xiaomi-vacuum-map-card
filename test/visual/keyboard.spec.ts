import { expect, test, type Page } from "@playwright/test";
import { PNG } from "pngjs";

import { settled } from "./support";

import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";

/**
 * The card's controls with a real keyboard, in Chromium and WebKit (Safari and the Home Assistant
 * iOS and macOS apps): Tab reaches every control in the order they are drawn, the focused control
 * paints a ring in its own text colour inside its box (the icon and action rows clip what sticks out
 * of them), a pointer's press paints none, and Enter and Space do what a tap does.
 *
 * Before this the only controls Tab reached were the icons and the map refresh control: the lock,
 * zoom, run and map-action buttons, the menus, the tiles and the preset selector could not be
 * reached, and no control painted a ring. No baselines: the ring is proven by its pixels against
 * the same control at rest. The harness has no Home Assistant icons: a stub paints a solid square in
 * the icon's colour, centred, so the ring's band along the control's edge is the control's
 * background at rest.
 */

const CARD = "better-xiaomi-vacuum-map-card";

interface HarnessWindow {
    visualHarness: {
        ready: boolean;
        hass: Record<string, unknown> & { callService: (...args: unknown[]) => Promise<unknown> };
        mount: (config: XiaomiVacuumMapCardConfig) => Promise<boolean>;
    };
    calls: string[];
}

type Rgb = [number, number, number];

const SERVICE = (service: string) => ({ action: "call-service", service, service_data: {} });

function config(): XiaomiVacuumMapCardConfig {
    const base = {
        type: "custom:better-xiaomi-vacuum-map-card",
        entity: "vacuum.roborock_s7",
        map_source: { camera: "camera.apartment_map", refresh_button: false },
        calibration_source: { camera: true },
        vacuum_platform: "Xiaomi Miio",
        persist_map_view: false,
    };
    return {
        ...base,
        preset_name: "Downstairs",
        map_modes: [
            {
                name: "Zones",
                icon: "mdi:select-drag",
                selection_type: "MANUAL_RECTANGLE",
                repeats_type: "NONE",
                service_call_schema: { service: "script.zone", service_data: { zone: "[[selection]]" } },
            },
            { template: "vacuum_clean_segment" },
        ],
        icons: [
            { icon: "mdi:play", icon_id: "start", tooltip: "Start", tap_action: SERVICE("script.start") },
            {
                type: "menu",
                menu_id: "fan",
                icon_id: "fan",
                tooltip: "Change fan speed",
                entity: "vacuum.roborock_s7",
                available_values_attribute: "fan_speed_list",
                current_value_attribute: "fan_speed",
                icon: "mdi:fan",
                tap_action: SERVICE("script.fan"),
            },
        ],
        tiles: [
            {
                tile_id: "battery",
                entity: "sensor.roborock_s7_battery",
                label: "Battery",
                icon: "mdi:battery",
                tap_action: SERVICE("script.battery"),
            },
        ],
        additional_presets: [{ ...base, preset_name: "Upstairs", icons: [], tiles: [] }],
    } as unknown as XiaomiVacuumMapCardConfig;
}

/** The controls, in the order they are drawn, by a selector in the card's shadow root and their name. */
const TAB_ORDER: Array<[string, string]> = [
    ["better-xvmc-preset-selector .preset-selector-icon-wrapper:last-child", "Next preset"],
    [".map-overlay-top-right > ha-icon", "Lock map"],
    ['.map-zoom-icons > ha-icon[icon="mdi:image-filter-center-focus"]', "Reset map view"],
    ['.map-zoom-icons-main > ha-icon[icon="mdi:magnify-minus"]', "Zoom out"],
    ['.map-zoom-icons-main > ha-icon[icon="mdi:magnify-plus"]', "Zoom in"],
    [".map-controls .dropdown-menu-button", "Mode: Zones"],
    [".map-actions-list > .map-actions-item:not(.main)", "Add zone"],
    [".map-actions-item.main", "Start: Zones"],
    ['.single-icon[data-icon-id="start"]', "Start"],
    ["better-xvmc-dropdown-icon .dropdown-menu-button", "Change fan speed: Balanced"],
    ["better-xvmc-tile > div", "Battery: 100%"],
];

/** Where each control's ring is painted: the control, or for a tile its whole box. */
const RING_BOX: Record<string, string> = {
    "better-xvmc-tile > div": "better-xvmc-tile",
};

/**
 * Paints Home Assistant's icon elements as a 16 px square in their `color`, centred, as their glyphs
 * fill; the lock and zoom controls are icon elements themselves, so their edge stays clear.
 */
async function stubIcons(page: Page): Promise<void> {
    await page.addInitScript(() => {
        class IconStub extends HTMLElement {
            connectedCallback(): void {
                const root = this.shadowRoot ?? this.attachShadow({ mode: "open" });
                root.innerHTML = `<style>:host{display:inline-flex;align-items:center;justify-content:center;width:var(--mdc-icon-size,24px);height:var(--mdc-icon-size,24px)}div{width:16px;height:16px;background:currentColor}</style><div></div>`;
            }
        }
        customElements.define("ha-icon", IconStub);
        customElements.define("ha-state-icon", class extends IconStub {});
    });
}

async function mount(page: Page): Promise<void> {
    await stubIcons(page);
    await page.setViewportSize({ width: 800, height: 1400 });
    await page.goto("/");
    await page.waitForFunction(() => (window as unknown as HarnessWindow).visualHarness?.ready);
    await page.evaluate(() => {
        (document.getElementById("card-root") as HTMLElement).style.width = "500px";
        const w = window as unknown as HarnessWindow;
        w.calls = [];
        w.visualHarness.hass.callService = async (domain: unknown, service: unknown) => {
            w.calls.push(`${domain}.${service}`);
        };
    });
    await page.evaluate(cfg => (window as unknown as HarnessWindow).visualHarness.mount(cfg), config());
    await expect(page.locator(CARD)).toBeVisible();
    await settled(page);
}

/** The element that has the focus, inside the card's shadow root. */
async function focusedLabel(page: Page): Promise<string | null> {
    return page.evaluate(card => {
        const root = document.querySelector(card)?.shadowRoot;
        return root?.activeElement?.getAttribute("aria-label") ?? null;
    }, CARD);
}

/** Starts the keyboard on the page in front of the card and tabs to the control named `label`. */
async function tabTo(page: Page, label: string): Promise<string[]> {
    await page.evaluate(() => {
        const before = document.createElement("button");
        before.id = "before-card";
        before.textContent = "before";
        document.getElementById("before-card")?.remove();
        document.body.prepend(before);
        before.focus();
    });
    const seen: string[] = [];
    for (let i = 0; i < 40; i++) {
        await page.keyboard.press("Tab");
        const focused = await focusedLabel(page);
        if (focused !== null && seen.at(-1) !== focused) seen.push(focused);
        if (focused === label) return seen;
    }
    throw new Error(`Tab never reached "${label}"; it reached ${JSON.stringify(seen)}`);
}

interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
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

/** The control's text colour, which its ring takes. */
async function textColour(page: Page, selector: string): Promise<Rgb> {
    const colour = await page
        .locator(CARD)
        .evaluate(
            (card: Element, sel: string) => getComputedStyle(card.shadowRoot!.querySelector(sel)!).color,
            selector,
        );
    const [r, g, b] = colour.match(/\d+(\.\d+)?/g)!.map(Number);
    return [r, g, b];
}

/** The pixel on the box's start edge, halfway down, one pixel in: on the ring's band. */
function edgePixel(png: PNG): Rgb {
    const index = (Math.floor(png.height / 2) * png.width + 1) * 4;
    return [png.data[index], png.data[index + 1], png.data[index + 2]];
}

function close(a: Rgb, b: Rgb, tolerance = 16): boolean {
    return a.every((value, i) => Math.abs(value - b[i]) <= tolerance);
}

async function blur(page: Page): Promise<void> {
    await page.evaluate(() => (document.getElementById("before-card") as HTMLElement | null)?.focus());
    await settled(page);
}

test.describe("the controls with a keyboard", () => {
    test.beforeEach(async ({ page }) => {
        await mount(page);
    });

    test("Tab reaches every control in the order it is drawn", async ({ page }) => {
        const seen = await tabTo(page, TAB_ORDER.at(-1)![1]);
        expect(seen).toEqual(TAB_ORDER.map(([, label]) => label));
    });

    for (const [selector, label] of TAB_ORDER) {
        test(`"${label}" paints its focus ring inside its box in its text colour`, async ({ page }) => {
            const ringBox = RING_BOX[selector] ?? selector;
            const rest = edgePixel(await shot(page, ringBox));
            const colour = await textColour(page, selector);

            await tabTo(page, label);
            await settled(page);
            const focused = edgePixel(await shot(page, ringBox));
            expect(focused, "the ring is painted on the edge").not.toEqual(rest);
            expect(close(focused, colour), `the ring ${focused} is the text colour ${colour}`).toBe(true);

            await blur(page);
            expect(edgePixel(await shot(page, ringBox))).toEqual(rest);
        });
    }

    test("a pointer's press paints no ring", async ({ page }) => {
        // The lock: its look does not change with its state, so only a ring could change its edge.
        const selector = ".map-overlay-top-right > ha-icon";
        const rest = edgePixel(await shot(page, selector));
        const box = await boxOf(page, selector);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.move(0, 0);
        await expect(page.locator(`${CARD} ${selector}`)).toHaveAttribute("aria-pressed", "true");
        // The press's ripple and any transition have ended: what is left on the edge is the ring.
        await settled(page);
        expect(edgePixel(await shot(page, selector))).toEqual(rest);
    });

    test("Enter locks the map and Space unlocks it", async ({ page }) => {
        const zoom = ".map-zoom-icons";
        const zoomBefore = await shot(page, zoom);
        await tabTo(page, "Lock map");
        await page.keyboard.press("Enter");
        const lock = page.locator(`${CARD} .map-overlay-top-right > ha-icon`);
        await expect(lock).toHaveAttribute("aria-pressed", "true");
        await expect(page.locator(`${CARD} ${zoom}`)).toHaveCSS("visibility", "hidden");
        await settled(page);
        expect(PNG.sync.write(await shot(page, zoom)).equals(PNG.sync.write(zoomBefore))).toBe(false);

        await page.keyboard.press(" ");
        await expect(lock).toHaveAttribute("aria-pressed", "false");
        await expect(page.locator(`${CARD} ${zoom}`)).toHaveCSS("visibility", "visible");
    });

    test("Space on an icon and Enter on a tile run their tap actions", async ({ page }) => {
        await tabTo(page, "Start");
        await page.keyboard.press(" ");
        await tabTo(page, "Battery: 100%");
        await page.keyboard.press("Enter");
        await expect
            .poll(() => page.evaluate(() => (window as unknown as HarnessWindow).calls))
            .toEqual(["script.start", "script.battery"]);
        // Space did not scroll the page.
        expect(await page.evaluate(() => window.scrollY)).toBe(0);
    });

    test("Enter on the mode menu's entries chooses a mode", async ({ page }) => {
        // The harness's dropdown is a stub that never opens: the entries are reached as they are in
        // Home Assistant's open menu, by the arrows from the current one.
        const entries = page.locator(`${CARD} .map-controls .dropdown-list-item`);
        await entries.first().focus();
        await page.keyboard.press("ArrowDown");
        await page.keyboard.press("Enter");
        await expect(page.locator(`${CARD} .map-controls .dropdown-menu-button`)).toHaveAttribute(
            "aria-label",
            /^Mode: (?!Zones)/,
        );
        expect(await focusedLabel(page)).toMatch(/^Mode: /);
    });
});
