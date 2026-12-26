import { expect, it } from "vitest";

import { setPresetIndex } from "../../src/card/presets";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle } from "../harness";
import {
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    settle,
    useHarnessClock,
    withState,
} from "../harness";

const config = (overrides: Record<string, unknown> = {}): XiaomiVacuumMapCardConfig =>
    ({
        ...fixtureConfig(loadSyntheticFixture()),
        tiles: [],
        icons: [],
        persist_map_view: false,
        ...overrides,
    }) as unknown as XiaomiVacuumMapCardConfig;

const SWITCH = "input_boolean.upstairs";

it.each([0, 1])("shows a preset that becomes available while preset %i is open", async index => {
    useHarnessClock();
    const hass = withState(fixtureHass(loadSyntheticFixture()), SWITCH, { state: "off" }).hass;
    const card = await mountCard(
        config({
            preset_name: "A",
            additional_presets: [
                { ...config(), preset_name: "B" },
                { ...config(), preset_name: "C", conditions: [{ entity: SWITCH, value: "on" }] },
            ],
        }),
        hass,
    );
    setPresetIndex(card.element, index, true);
    await settle(card.element, 500);
    const presets = (handle: CardHandle) =>
        handle.shadowRoot.querySelector(".preset-indicator")?.textContent?.replace(/\s/g, "").length;
    expect(presets(card)).toBe(2);

    await card.updateHass(withState(card.hass, SWITCH, { state: "on" }).hass);
    expect(presets(card)).toBe(3);
});
