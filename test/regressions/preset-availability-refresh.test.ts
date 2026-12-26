import { expect, it, vi } from "vitest";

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

async function openPreset(index: number, state: "on" | "off"): Promise<CardHandle> {
    useHarnessClock();
    const hass = withState(fixtureHass(loadSyntheticFixture()), SWITCH, { state }).hass;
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
    return card;
}

function expectSelector(card: CardHandle, count: number, selected: string): void {
    expect(card.shadowRoot.querySelector(".preset-indicator")?.textContent?.replace(/\s/g, "")).toHaveLength(count);
    expect(card.shadowRoot.querySelector(".preset-label")?.textContent).toBe(selected);
}

it.each([0, 1])("shows a preset that becomes available while preset %i is open", async index => {
    const card = await openPreset(index, "off");
    const selected = index === 0 ? "A" : "B";
    expectSelector(card, 2, selected);

    await card.updateHass(withState(card.hass, SWITCH, { state: "on" }).hass);
    expectSelector(card, 3, selected);
});

it("hides C when its condition stops matching while B stays selected", async () => {
    const card = await openPreset(1, "on");
    expectSelector(card, 3, "B");

    await card.updateHass(withState(card.hass, SWITCH, { state: "off" }).hass);
    expectSelector(card, 2, "B");
});

it("falls back to A when selected preset C becomes unavailable", async () => {
    const card = await openPreset(2, "on");
    expectSelector(card, 3, "C");

    await card.updateHass(withState(card.hass, SWITCH, { state: "off" }).hass);
    expectSelector(card, 2, "A");
});

it("skips rendering when only an unrelated entity changes", async () => {
    const card = await openPreset(1, "off");
    await card.updateHass(withState(card.hass, "sensor.unrelated", { state: "41" }).hass);
    const render = vi.spyOn(card.element as unknown as { render: () => unknown }, "render");

    await card.updateHass(withState(card.hass, "sensor.unrelated", { state: "42" }).hass);
    expect(render).not.toHaveBeenCalled();
});

const malformedConditions = [
    { shape: "a null entry", conditions: [null] },
    { shape: "a mapping instead of a list", conditions: { entity: SWITCH, value: "on" } },
];

it.each(malformedConditions)(
    "keeps the config error visible after a hass update when conditions contain $shape",
    async ({ conditions }) => {
        useHarnessClock();
        const card = await mountCard(config({ conditions }), fixtureHass(loadSyntheticFixture()));
        expect(card.shadowRoot.querySelector("hui-error-card, pre")).not.toBeNull();

        await card.updateHass(withState(card.hass, SWITCH, { state: "on" }).hass);
        expect(card.shadowRoot.querySelector("hui-error-card, pre")).not.toBeNull();
    },
);

it.each(malformedConditions)(
    "keeps the old configuration warning after a hass update with $shape",
    async ({ conditions }) => {
        useHarnessClock();
        const card = await mountCard(
            config({ map_camera: "camera.vacuum_map", conditions }),
            fixtureHass(loadSyntheticFixture()),
        );
        expect(card.shadowRoot.textContent).toMatch(/old configuration/i);

        await card.updateHass(withState(card.hass, SWITCH, { state: "on" }).hass);
        expect(card.shadowRoot.textContent).toMatch(/old configuration/i);
    },
);
