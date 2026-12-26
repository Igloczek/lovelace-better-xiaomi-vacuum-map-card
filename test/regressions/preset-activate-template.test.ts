import { expect, it, vi } from "vitest";

import { executePresetsActivation } from "../../src/card/presets";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, settle, useHarnessClock } from "../harness";

const config = (overrides: Record<string, unknown> = {}): XiaomiVacuumMapCardConfig =>
    ({
        ...fixtureConfig(loadSyntheticFixture()),
        tiles: [],
        icons: [],
        persist_map_view: false,
        ...overrides,
    }) as unknown as XiaomiVacuumMapCardConfig;

async function activate(message: Record<string, unknown>) {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    hass.connection.subscribeMessage = vi.fn(async (callback: (message: unknown) => void) => {
        callback(message);
        return () => undefined;
    }) as never;
    const activation = {
        service: "test.activate",
        evaluate_data_as_template: true,
        service_data: { floor: "{{ 1 + 1 }}" },
    };
    const card = await mountCard(config({ preset_name: "Upstairs", activate: activation }), hass);
    executePresetsActivation(card.element);
    await settle(card.element);
    return { card, calls: vi.mocked(hass.callService).mock.calls };
}

it("sends the rendered data of a templated activation", async () => {
    const { calls } = await activate({ result: { floor: 2 } });
    expect(calls).toHaveLength(1);
    expect(calls[0].slice(0, 3)).toEqual(["test", "activate", { floor: 2 }]);
});

it("sends nothing and reports a template that fails to render", async () => {
    const { card, calls } = await activate({ error: "bad template", level: "ERROR" });
    expect(calls).toHaveLength(0);
    expect(card.element.actionFeedback.message).toMatchObject({ tone: "failure", reason: "bad template" });
});
