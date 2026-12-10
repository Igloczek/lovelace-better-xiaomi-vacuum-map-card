import { describe, expect, it, vi } from "vitest";

import type { MapModeConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { XiaomiVacuumMapCard } from "../../src/xiaomi-vacuum-map-card";
import type { CardHandle } from "../harness";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, settle, useHarnessClock } from "../harness";

/**
 * Every control of the card can be reached with Tab, is named for a screen reader in the card's
 * language, and is pressed by Enter and Space with what a tap, a hold and a double tap do. Before
 * this only the icons and the map refresh control were buttons: the run button, the map's lock,
 * reset and zoom, the add-zone, undo, clear and repeats buttons, the tiles, the preset arrows and
 * name and the menus were reached by a pointer only, and the icons answered Enter but not Space.
 *
 * Keys are sent as a browser sends them: a keydown on the focused control, then a keyup.
 */

const SERVICE = (service: string) => ({ action: "call-service", service, service_data: {} });

const ZONE_MODE = {
    name: "Zone cleanup",
    icon: "mdi:select-drag",
    selection_type: "MANUAL_RECTANGLE",
    repeats_type: "INTERNAL",
    max_repeats: 3,
    service_call_schema: { service: "script.zone", service_data: { zone: "[[selection]]" } },
} as const;

const PATH_MODE = {
    name: "Path",
    icon: "mdi:map-marker-path",
    selection_type: "MANUAL_PATH",
    repeats_type: "NONE",
    service_call_schema: { service: "script.path", service_data: { path: "[[selection]]" } },
} as const;

const ICONS = [
    {
        icon: "mdi:play",
        icon_id: "start",
        tooltip: "Start",
        tap_action: SERVICE("script.start_tap"),
        hold_action: SERVICE("script.start_hold"),
        double_tap_action: SERVICE("script.start_double"),
    },
    {
        type: "menu",
        menu_id: "fan",
        icon_id: "fan",
        tooltip: "Change fan speed",
        entity: "vacuum.roborock_s7",
        available_values_attribute: "fan_speed_list",
        current_value_attribute: "fan_speed",
        icon: "mdi:fan",
        tap_action: {
            action: "call-service",
            service: "vacuum.set_fan_speed",
            service_data: { fan_speed: "[[value]]", entity_id: "vacuum.roborock_s7" },
        },
    },
];

const TILES = [
    {
        tile_id: "battery",
        entity: "sensor.roborock_s7_battery",
        label: "Battery",
        unit: "%",
        tap_action: SERVICE("script.battery_tap"),
    },
];

async function mount(overrides: Partial<XiaomiVacuumMapCardConfig> = {}): Promise<CardHandle> {
    useHarnessClock();
    const fixture = loadSyntheticFixture();
    const base = fixtureConfig(fixture);
    const config = {
        ...base,
        preset_name: "Downstairs",
        activate: { service: "script.downstairs" },
        map_modes: [ZONE_MODE, PATH_MODE] as unknown as MapModeConfig[],
        icons: ICONS,
        tiles: TILES,
        persist_map_view: false,
        additional_presets: [{ ...base, preset_name: "Upstairs", icons: [], tiles: [] }],
        ...overrides,
    } as unknown as XiaomiVacuumMapCardConfig;
    const card = await mountCard(config, fixtureHass(fixture));
    await card.fireMapLoad();
    return card;
}

const element = (card: CardHandle): XiaomiVacuumMapCard => card.element as unknown as XiaomiVacuumMapCard;

function control(card: CardHandle, selector: string): HTMLElement {
    const found = card.shadowRoot.querySelector<HTMLElement>(selector);
    if (!found) throw new Error(`${selector} not rendered`);
    return found;
}

function scripts(card: CardHandle): string[] {
    return vi
        .mocked(card.hass.callService)
        .mock.calls.filter(call => call[0] === "script")
        .map(call => call[1] as string);
}

function key(target: HTMLElement, type: "keydown" | "keyup", name: string, repeat = false): KeyboardEvent {
    const event = new KeyboardEvent(type, { key: name, bubbles: true, composed: true, cancelable: true, repeat });
    target.dispatchEvent(event);
    return event;
}

/** A key pressed and let go on the focused control, then the double-tap window. */
async function press(card: CardHandle, target: HTMLElement, name: "Enter" | " ", wait = 400): Promise<void> {
    target.focus();
    key(target, "keydown", name);
    key(target, "keyup", name);
    await settle(card.element, wait);
}

/** The controls of the zone mode, by a selector and their expected name. */
const ZONE_MODE_CONTROLS: Array<[string, string | RegExp]> = [
    [".map-overlay-top-right > ha-icon", "Lock map"],
    ['.map-zoom-icons > ha-icon[icon="mdi:image-filter-center-focus"]', "Reset map view"],
    ['.map-zoom-icons-main > ha-icon[icon="mdi:magnify-minus"]', "Zoom out"],
    ['.map-zoom-icons-main > ha-icon[icon="mdi:magnify-plus"]', "Zoom in"],
    [".map-controls .dropdown-menu-button", "Mode: Zone cleanup"],
    [".map-actions-list > .map-actions-item:not(.main):first-child", "Add zone"],
    [".map-actions-list > .map-actions-item:not(.main):nth-child(2)", "Repeats: 1"],
    [".map-actions-item.main", "Start: Zone cleanup"],
    ['.single-icon[data-icon-id="start"]', "Start"],
    ["better-xvmc-dropdown-icon .dropdown-menu-button", "Change fan speed: Balanced"],
    ["better-xvmc-tile > div", /^Battery: 100\s?%$/],
    ["better-xvmc-preset-selector .preset-selector-icon-wrapper:first-child", "Previous preset"],
    ["better-xvmc-preset-selector .preset-selector-icon-wrapper:last-child", "Next preset"],
    ["better-xvmc-preset-selector .preset-label-wrapper", "Activate Downstairs"],
];

describe("every control is a named button in the Tab order", () => {
    it.each(ZONE_MODE_CONTROLS)("%s", async (selector, name) => {
        const card = await mount();
        const target = control(card, selector);
        expect(target.getAttribute("role")).toBe("button");
        // The previous arrow of the first preset leads nowhere: announced, but out of the Tab order.
        const disabled = selector.endsWith(":first-child") && selector.includes("preset-selector");
        expect(target.getAttribute("tabindex")).toBe(disabled ? "-1" : "0");
        if (disabled) expect(target.getAttribute("aria-disabled")).toBe("true");
        if (typeof name === "string") expect(target.getAttribute("aria-label")).toBe(name);
        else expect(target.getAttribute("aria-label")).toMatch(name);
        await card.cleanup();
    });

    it("names the path mode's undo and clear buttons", async () => {
        const card = await mount();
        element(card).selectedMode = 1;
        element(card).requestUpdate();
        await settle(card.element);
        const buttons = [...card.shadowRoot.querySelectorAll<HTMLElement>(".map-actions-item:not(.main)")];
        expect(
            buttons.map(b => [b.getAttribute("role"), b.getAttribute("tabindex"), b.getAttribute("aria-label")]),
        ).toEqual([
            ["button", "0", "Remove last point"],
            ["button", "0", "Clear path"],
        ]);
        await card.cleanup();
    });

    it("says whether the map is locked", async () => {
        const card = await mount();
        const lock = control(card, ".map-overlay-top-right > ha-icon");
        expect(lock.getAttribute("aria-pressed")).toBe("false");
        await press(card, lock, "Enter");
        expect(element(card).mapLocked).toBe(true);
        expect(control(card, ".map-overlay-top-right > ha-icon").getAttribute("aria-pressed")).toBe("true");
        await card.cleanup();
    });

    it("gives the menus' entries a radio-item role, the current one checked", async () => {
        const card = await mount();
        const entries = [...card.shadowRoot.querySelectorAll<HTMLElement>(".map-controls .dropdown-list-item")];
        expect(
            entries.map(e => [e.getAttribute("role"), e.getAttribute("aria-checked"), e.getAttribute("aria-label")]),
        ).toEqual([
            ["menuitemradio", "true", "Zone cleanup"],
            ["menuitemradio", "false", "Path"],
        ]);
        // Reached through the open menu with the arrows, not with Tab.
        expect(entries.every(e => e.getAttribute("tabindex") === "-1")).toBe(true);
        await card.cleanup();
    });

    it("leaves the preset name a plain text when the preset has nothing to activate", async () => {
        const card = await mount({ activate: undefined });
        const name = control(card, "better-xvmc-preset-selector .preset-label-wrapper");
        expect(name.hasAttribute("role")).toBe(false);
        expect(name.hasAttribute("tabindex")).toBe(false);
        await card.cleanup();
    });
});

describe("Enter and Space press a control as a tap does", () => {
    it.each([
        ["Enter", "Enter"],
        ["Space", " "],
    ] as const)("%s locks and unlocks the map", async (_, name) => {
        const card = await mount();
        await press(card, control(card, ".map-overlay-top-right > ha-icon"), name);
        expect(element(card).mapLocked).toBe(true);
        await press(card, control(card, ".map-overlay-top-right > ha-icon"), name);
        expect(element(card).mapLocked).toBe(false);
        await card.cleanup();
    });

    it("Space does not scroll the page", async () => {
        const card = await mount();
        const lock = control(card, ".map-overlay-top-right > ha-icon");
        lock.focus();
        expect(key(lock, "keydown", " ").defaultPrevented).toBe(true);
        key(lock, "keyup", " ");
        await card.cleanup();
    });

    it("zooms in and out", async () => {
        const card = await mount();
        const scale = (): number => element(card).mapScale;
        const before = scale();
        await press(card, control(card, '.map-zoom-icons-main > ha-icon[icon="mdi:magnify-plus"]'), "Enter");
        await settle(card.element, 600);
        const zoomed = scale();
        expect(zoomed).toBeGreaterThan(before);
        await press(card, control(card, '.map-zoom-icons-main > ha-icon[icon="mdi:magnify-minus"]'), " ");
        await settle(card.element, 600);
        expect(scale()).toBeLessThan(zoomed);
        await card.cleanup();
    });

    it("adds a zone and cycles the repeats", async () => {
        const card = await mount();
        const zones = (): number => element(card).selectedManualRectangles.length;
        const before = zones();
        await press(card, control(card, ".map-actions-list > .map-actions-item:first-child"), "Enter");
        expect(zones()).toBe(before + 1);
        await press(card, control(card, ".map-actions-list > .map-actions-item:nth-child(2)"), " ");
        expect(element(card).repeats).toBe(2);
        expect(control(card, ".map-actions-list > .map-actions-item:nth-child(2)").getAttribute("aria-label")).toBe(
            "Repeats: 2",
        );
        await card.cleanup();
    });

    it.each([
        ["Enter", "Enter"],
        ["Space", " "],
    ] as const)("%s on an icon taps it", async (_, name) => {
        const card = await mount();
        await press(card, control(card, '.single-icon[data-icon-id="start"]'), name);
        expect(scripts(card)).toEqual(["start_tap"]);
        await card.cleanup();
    });

    it("a key held past the hold time holds the icon, once, however often it repeats", async () => {
        const card = await mount();
        const icon = control(card, '.single-icon[data-icon-id="start"]');
        icon.focus();
        key(icon, "keydown", "Enter");
        for (let i = 0; i < 5; i++) {
            await settle(card.element, 120);
            key(icon, "keydown", "Enter", true);
        }
        key(icon, "keyup", "Enter");
        await settle(card.element, 400);
        expect(scripts(card)).toEqual(["start_hold"]);
        await card.cleanup();
    });

    it("two quick presses double tap the icon", async () => {
        const card = await mount();
        const icon = control(card, '.single-icon[data-icon-id="start"]');
        await press(card, icon, " ", 50);
        await press(card, icon, " ", 400);
        expect(scripts(card)).toEqual(["start_double"]);
        await card.cleanup();
    });

    it("an Enter that went down elsewhere does not press the control it comes up on", async () => {
        const card = await mount();
        const icon = control(card, '.single-icon[data-icon-id="start"]');
        icon.focus();
        key(icon, "keyup", "Enter");
        await settle(card.element, 400);
        expect(scripts(card)).toEqual([]);
        await card.cleanup();
    });

    it("taps a tile", async () => {
        const card = await mount();
        await press(card, control(card, "better-xvmc-tile > div"), " ");
        expect(scripts(card)).toEqual(["battery_tap"]);
        await card.cleanup();
    });

    it("runs the selection from the run button", async () => {
        const card = await mount();
        await press(card, control(card, ".map-actions-list > .map-actions-item:first-child"), "Enter");
        await press(card, control(card, ".map-actions-item.main"), "Enter");
        expect(scripts(card)).toEqual(["zone"]);
        await card.cleanup();
    });

    it("switches and activates the preset", async () => {
        const card = await mount();
        await press(card, control(card, "better-xvmc-preset-selector .preset-label-wrapper"), "Enter");
        expect(scripts(card)).toEqual(["downstairs"]);
        await press(card, control(card, "better-xvmc-preset-selector .preset-selector-icon-wrapper:last-child"), " ");
        expect(element(card).presetIndex).toBe(1);
        await card.cleanup();
    });
});

describe("the menus answer the keyboard", () => {
    it("Enter on the trigger opens it as a tap does", async () => {
        const card = await mount();
        const trigger = control(card, ".map-controls .dropdown-menu-button");
        const clicks = vi.fn();
        trigger.addEventListener("click", clicks);
        await press(card, trigger, "Enter");
        expect(clicks).toHaveBeenCalledTimes(1);
        await card.cleanup();
    });

    it("moves the focus to the current entry once the menu opened from the keyboard is shown", async () => {
        const card = await mount();
        const trigger = control(card, ".map-controls .dropdown-menu-button");
        await press(card, trigger, " ");
        const dropdown = control(card, ".map-controls ha-dropdown");
        dropdown.dispatchEvent(new Event("wa-after-show"));
        const entries = [...card.shadowRoot.querySelectorAll<HTMLElement>(".map-controls .dropdown-list-item")];
        expect(card.shadowRoot.activeElement).toBe(entries[0]);
        await card.cleanup();
    });

    it("a pointer's open leaves the focus where it is", async () => {
        const card = await mount();
        const trigger = control(card, ".map-controls .dropdown-menu-button");
        trigger.click();
        control(card, ".map-controls ha-dropdown").dispatchEvent(new Event("wa-after-show"));
        expect(card.shadowRoot.activeElement).toBeNull();
        await card.cleanup();
    });

    it("the arrows move between the entries and Enter chooses one", async () => {
        const card = await mount();
        const entries = [...card.shadowRoot.querySelectorAll<HTMLElement>(".map-controls .dropdown-list-item")];
        entries[0].focus();
        key(entries[0], "keydown", "ArrowDown");
        expect(card.shadowRoot.activeElement).toBe(entries[1]);
        key(entries[1], "keydown", "ArrowDown");
        expect(card.shadowRoot.activeElement).toBe(entries[0]);
        key(entries[0], "keydown", "End");
        expect(card.shadowRoot.activeElement).toBe(entries[1]);
        key(entries[1], "keydown", "Enter");
        key(entries[1], "keyup", "Enter");
        await settle(card.element);
        expect(element(card).selectedMode).toBe(1);
        // The focus goes back to the menu's button, which now names the chosen mode.
        const trigger = control(card, ".map-controls .dropdown-menu-button");
        expect(card.shadowRoot.activeElement).toBe(trigger);
        expect(trigger.getAttribute("aria-label")).toBe("Mode: Path");
        await card.cleanup();
    });

    it("Space on a fan speed entry sets it", async () => {
        const card = await mount();
        const entries = [
            ...card.shadowRoot.querySelectorAll<HTMLElement>("better-xvmc-dropdown-icon .dropdown-list-item"),
        ];
        const turbo = entries.find(e => e.getAttribute("aria-label") === "Turbo")!;
        expect(turbo).toBeDefined();
        turbo.focus();
        key(turbo, "keydown", " ");
        key(turbo, "keyup", " ");
        await settle(card.element, 400);
        const calls = vi.mocked(card.hass.callService).mock.calls.filter(call => call[1] === "set_fan_speed");
        expect(calls.map(call => (call[2] as { fan_speed: string }).fan_speed)).toEqual(["Turbo"]);
        await card.cleanup();
    });
});
