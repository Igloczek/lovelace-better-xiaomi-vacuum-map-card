import { expect, it } from "vitest";

import { localize } from "../../src/localize/localize";
import { getFilledTemplate } from "../../src/templating";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, useHarnessClock, withState } from "../harness";

const config = (overrides: Record<string, unknown> = {}): XiaomiVacuumMapCardConfig =>
    ({
        ...fixtureConfig(loadSyntheticFixture()),
        tiles: [],
        icons: [],
        persist_map_view: false,
        ...overrides,
    }) as unknown as XiaomiVacuumMapCardConfig;

const SOURCE = "sensor.saved_places";

it.each([
    ["PREDEFINED_RECTANGLE", "zones", [null, "x", [1], [100, 100, 300, 300]], "selectablePredefinedRectangles"],
    ["PREDEFINED_POINT", "position", [null, "x", [1], [500, 500]], "selectablePredefinedPoints"],
] as const)("%s skips malformed items of an entity's list and keeps the valid one", async (type, key, items, list) => {
    useHarnessClock();
    const attributes = { items } as never;
    const hass = withState(fixtureHass(loadSyntheticFixture()), SOURCE, { state: "ok", attributes }).hass;
    const mode = {
        name: "Saved",
        icon: "mdi:star",
        selection_type: type,
        service_call_schema: { service: "test.run" },
        predefined_selections: [{ [key]: `${SOURCE}.attributes.items` }],
    };
    const card = await mountCard(config({ map_modes: [mode] }), hass);
    expect(card.element.generationFailed).toBeFalsy();
    expect(card.element[list]).toHaveLength(1);
});

it("inserts a value that contains $ patterns unchanged", () => {
    const value = "a$$b$&c$'d";
    expect(localize(["feedback.activation_failed", "{0}", value], "en")).toContain(value);
    expect(getFilledTemplate({ text: "x [[value]] y" }, { value })).toEqual({ text: `x ${value} y` });
});
