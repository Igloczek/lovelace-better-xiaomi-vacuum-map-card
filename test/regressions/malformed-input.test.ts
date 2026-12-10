import { describe, expect, it, vi } from "vitest";

import type { MapModeConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle, MockHass } from "../harness";
import {
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    settle,
    useHarnessClock,
    withState,
} from "../harness";

/**
 * A typo in the configuration, or a value an integration reports in an unexpected shape, is said on
 * the card or ignored; it never throws. Before this, each of these threw: during a render (the card
 * or a tile stayed blank) or out of a tap (nothing was sent and nothing was said). No test fed these
 * controls a value of the wrong type or range.
 */

const ROOM_MODE = {
    name: "Rooms",
    icon: "mdi:floor-plan",
    selection_type: "ROOM",
    max_selections: 5,
    repeats_type: "NONE",
    service_call_schema: {
        service: "vacuum.send_command",
        service_data: { entity_id: "[[entity_id]]", command: "app_segment_clean", params: "[[selection]]" },
    },
} as const;

const WATER_MENU = {
    type: "menu",
    menu_id: "water",
    icon_id: "water",
    entity: "vacuum.roborock_s7",
    available_values_attribute: "water_level_list",
    current_value_attribute: "water_level",
    icon: "mdi:water",
    tap_action: {
        action: "call-service",
        service: "vacuum.send_command",
        service_data: { entity_id: "[[entity_id]]", command: "set_water", params: "[[value]]" },
    },
};

async function mount(
    overrides: Partial<XiaomiVacuumMapCardConfig> = {},
    hassChange?: (hass: MockHass) => MockHass,
): Promise<{ card: CardHandle; hass: MockHass; notifications: unknown[] }> {
    useHarnessClock();
    const fixture = loadSyntheticFixture();
    let hass = fixtureHass(fixture);
    if (hassChange) hass = hassChange(hass);
    const config: XiaomiVacuumMapCardConfig = {
        ...fixtureConfig(fixture),
        map_modes: [ROOM_MODE] as unknown as MapModeConfig[],
        tiles: [],
        icons: [],
        persist_map_view: false,
        ...overrides,
    };
    const card = await mountCard(config, hass);
    const notifications: unknown[] = [];
    card.element.addEventListener("hass-notification", event => notifications.push((event as CustomEvent).detail));
    await card.fireMapLoad();
    return { card, hass, notifications };
}

const query = (card: CardHandle, selector: string): HTMLElement | null =>
    card.shadowRoot.querySelector<HTMLElement>(selector);
const text = (node: Element | null | undefined): string => (node?.textContent ?? "").replace(/\s+/g, " ").trim();

/** The entries of the card's menu, by their accessible names. */
const menuEntries = (card: CardHandle): string[] =>
    [...(card.shadowRoot.querySelectorAll("better-xvmc-dropdown-menu .dropdown-list-item") ?? [])].map(
        item => item.getAttribute("aria-label") ?? "",
    );

function withVacuumAttributes(attributes: Record<string, unknown>): (hass: MockHass) => MockHass {
    return hass => {
        const vacuum = hass.states["vacuum.roborock_s7"];
        return withState(hass, "vacuum.roborock_s7", {
            ...vacuum,
            attributes: { ...vacuum.attributes, ...attributes },
        }).hass;
    };
}

describe("a menu whose entity reports values of another type", () => {
    it("lists numeric values and sends the chosen number", async () => {
        const { card, hass } = await mount(
            { icons: [WATER_MENU] as never },
            withVacuumAttributes({ water_level_list: [1, 2, 3], water_level: 2 }),
        );
        expect(query(card, ".map-wrapper")).not.toBeNull();
        expect(menuEntries(card)).toEqual(["1", "2", "3"]);

        (query(card, "better-xvmc-dropdown-menu") as unknown as { setValue: (i: number) => void }).setValue(2);
        await settle(card.element, 0);
        expect(vi.mocked(hass.callService)).toHaveBeenCalledWith(
            "vacuum",
            "send_command",
            expect.objectContaining({ command: "set_water", params: 3 }),
            undefined,
            false,
        );
    });

    it("shows the card without the menu when the values attribute is no list", async () => {
        const { card } = await mount(
            { icons: [WATER_MENU] as never },
            withVacuumAttributes({ water_level_list: "low, medium, high", water_level: "low" }),
        );
        expect(query(card, ".map-wrapper")).not.toBeNull();
        expect(menuEntries(card)).toEqual([]);
    });
});

describe("an icon action whose |[[jsonify]] value is not JSON", () => {
    it("is said on the icon instead of throwing out of the tap", async () => {
        const icon = {
            icon: "mdi:play",
            icon_id: "start",
            tooltip: "Start",
            variables: { rooms: "16, 17" },
            tap_action: {
                action: "call-service",
                service: "vacuum.send_command",
                service_data: { entity_id: "[[entity_id]]", params: "[[[rooms]]|[[jsonify]]" },
            },
        };
        const { card, hass, notifications } = await mount({ icons: [icon] as never });
        const errors: unknown[] = [];
        const onError = (event: ErrorEvent) => {
            errors.push(event.error);
            event.preventDefault();
        };
        window.addEventListener("error", onError);
        try {
            query(card, ".single-icon")!.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
            await settle(card.element, 0);
        } finally {
            window.removeEventListener("error", onError);
        }
        expect(errors).toEqual([]);
        expect(vi.mocked(hass.callService)).not.toHaveBeenCalled();
        expect(notifications).toEqual([]);
        expect(query(card, ".single-icon")!.classList.contains("feedback-failure")).toBe(true);
        expect(text(query(card, ".anchored-feedback .feedback-title"))).toBe("Couldn't run Start");
        expect(text(query(card, ".action-feedback-status"))).toContain("16, 17");
    });
});

type ModeCard = {
    _handleLovelaceDomEvent(event: Event): Promise<void>;
    selectedMode: number;
    repeats: number;
    modes: unknown[];
};

const modeCard = (card: CardHandle): ModeCard => card.element as unknown as ModeCard;

async function dispatchAction(card: CardHandle, action: string, data?: Record<string, unknown>): Promise<void> {
    const event = new CustomEvent("ll-custom", {
        detail: { xiaomi_vacuum_map_card: { action_handler_id: "this", action, data } },
    });
    await modeCard(card)._handleLovelaceDomEvent(event);
    await settle(card.element, 0);
}

const FOUR_MODES = [
    { ...ROOM_MODE, name: "Rooms" },
    { ...ROOM_MODE, name: "Repeated", repeats_type: "EXTERNAL", max_repeats: 4 },
    { ...ROOM_MODE, name: "Third" },
    { ...ROOM_MODE, name: "Fourth" },
];

// `map_mode.set` took `index % modes.length`: `-1` stayed -1, so the card had no current mode, lost
// its run button and the mode menu's render rejected. A value that only looked like a number
// (`null`, `""`, `[2]`, `true`) selected a mode. No test sent an index outside the mode list.
describe("map_mode.set with an index outside the mode list", () => {
    const mountModes = () => mount({ map_modes: FOUR_MODES as unknown as MapModeConfig[] });

    it.each([
        [-1, 3],
        [-4, 0],
        [-5, 3],
        [4, 0],
        [5, 1],
        ["-1", 3],
        [" 2 ", 2],
        ["2.0", 2],
    ])("index %j selects mode %i", async (index, expected) => {
        const { card } = await mountModes();
        await dispatchAction(card, "map_mode.set", { index });
        expect(modeCard(card).selectedMode).toBe(expected);
        expect(query(card, ".map-actions-item.main")).not.toBeNull();
    });

    it.each([null, "", "  ", [2], true, 1.5, "abc", {}])("index %j is ignored", async index => {
        const { card } = await mountModes();
        // Mode 3: on the old reading each of these moved it (null and "" to 0, [2] to 2, true to 1).
        await dispatchAction(card, "map_mode.set", { index: 3 });
        await dispatchAction(card, "map_mode.set", { index });
        expect(modeCard(card).selectedMode).toBe(3);
    });
});

describe("the mode actions in a preset without modes", () => {
    it.each([
        ["map_mode.next", undefined],
        ["map_mode.previous", undefined],
        ["map_mode.set", { index: 0 }],
    ])("%s leaves the mode a number", async (action, data) => {
        const { card } = await mount({ map_modes: [] });
        expect(modeCard(card).modes).toHaveLength(0);
        const before = modeCard(card).selectedMode;
        await dispatchAction(card, action, data);
        expect(modeCard(card).selectedMode).toBe(before);
    });
});

// `repeats.set` wrapped only values above -max_repeats: `-4` with four repeats stored 0.
describe("repeats.set with a value outside 1..max_repeats", () => {
    // `max_repeats: 0` took `x % 0`, so the repeats became NaN.
    it.each([
        [0, 1],
        ["3", 3],
    ])("max_repeats %j cycles through %i", async (maxRepeats, expected) => {
        const modes = [{ ...FOUR_MODES[1], max_repeats: maxRepeats }];
        const { card } = await mount({ map_modes: modes as unknown as MapModeConfig[] });
        await dispatchAction(card, "repeats.set", { value: 0 });
        expect(modeCard(card).repeats).toBe(expected);
        await dispatchAction(card, "repeats.decrement");
        expect(modeCard(card).repeats).toBe(expected === 1 ? 1 : expected - 1);
    });

    it.each([
        [0, 4],
        [-1, 3],
        [-4, 4],
        [-5, 3],
        [5, 1],
        ["2", 2],
    ])("value %j sets %i repeats", async (value, expected) => {
        const { card } = await mount({ map_modes: FOUR_MODES as unknown as MapModeConfig[] });
        await dispatchAction(card, "map_mode.set", { index: 1 });
        await dispatchAction(card, "repeats.set", { value });
        expect(modeCard(card).repeats).toBe(expected);
    });

    it.each([null, "", [2], true])("value %j is ignored", async value => {
        const { card } = await mount({ map_modes: FOUR_MODES as unknown as MapModeConfig[] });
        await dispatchAction(card, "map_mode.set", { index: 1 });
        // 3: on the old reading each of these moved it (null and "" to 4, [2] to 2, true to 1).
        await dispatchAction(card, "repeats.set", { value: 3 });
        await dispatchAction(card, "repeats.set", { value });
        expect(modeCard(card).repeats).toBe(3);
    });
});
