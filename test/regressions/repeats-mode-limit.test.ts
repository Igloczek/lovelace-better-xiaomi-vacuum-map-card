import { expect, it, vi } from "vitest";

import { setPresetIndex } from "../../src/card/presets";
import { setCurrentMode } from "../../src/card/selection";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle } from "../harness";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, settle, useHarnessClock } from "../harness";

const config = (overrides: Record<string, unknown> = {}): XiaomiVacuumMapCardConfig =>
    ({
        ...fixtureConfig(loadSyntheticFixture()),
        tiles: [],
        icons: [],
        persist_map_view: false,
        ...overrides,
    }) as unknown as XiaomiVacuumMapCardConfig;

const roomMode = (name: string, overrides: Record<string, unknown> = {}) => ({
    name,
    icon: "mdi:floor-plan",
    selection_type: "ROOM",
    service_call_schema: { service: "test.run", service_data: { rooms: "[[selection]]", repeats: "[[repeats]]" } },
    ...overrides,
});

async function click(card: CardHandle, selector: string): Promise<void> {
    const element = card.shadowRoot.querySelector(selector);
    if (!element) throw new Error(`${selector} is missing`);
    element.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await settle(card.element);
}

const THREE = { repeats_type: "EXTERNAL", max_repeats: 3 };

async function sentRepeats(overrides: Record<string, unknown>, change: (card: CardHandle) => void): Promise<unknown> {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    const card = await mountCard(config(overrides), hass);
    await card.fireMapLoad();
    card.element.repeats = 3;
    change(card);
    await settle(card.element, 500);
    await click(card, ".room-0-wrapper .room-outline");
    await click(card, ".map-actions-item.main");
    return vi.mocked(hass.callService).mock.calls[0][2]?.repeats;
}

it.each([
    ["a lower max_repeats", { repeats_type: "EXTERNAL", max_repeats: 2 }, 2],
    ["no repeats", { repeats_type: "NONE" }, 1],
    ["the same max_repeats", THREE, 3],
])("a switch to a mode with %s sends no more than it allows", async (_name, second, expected) => {
    const modes = { map_modes: [roomMode("A", THREE), roomMode("B", second)] };
    expect(await sentRepeats(modes, card => setCurrentMode(card.element, 1))).toBe(expected);
});

it("a switch to a preset whose mode allows fewer repeats limits them", async () => {
    const lower = roomMode("B", { repeats_type: "EXTERNAL", max_repeats: 2 });
    const presets = {
        preset_name: "First",
        map_modes: [roomMode("A", THREE)],
        additional_presets: [{ ...config(), preset_name: "Second", map_modes: [lower] }],
    };
    expect(await sentRepeats(presets, card => setPresetIndex(card.element, 1, true))).toBe(2);
});
