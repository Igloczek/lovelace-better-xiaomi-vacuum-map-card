import { afterEach, describe, expect, it, vi } from "vitest";

import { setPresetIndex } from "../../src/card/presets";
import { setCurrentMode } from "../../src/card/selection";
import { XiaomiVacuumMapCard } from "../../src/xiaomi-vacuum-map-card";
import type { IconActionConfig, TileConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle } from "../harness";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, settle, useHarnessClock } from "../harness";

/**
 * `setPresetIndex` generates the preset's icons and tiles asynchronously. An answer that arrives
 * after a newer call (another preset, a mode the user picked) must not write the older state back:
 * the card would address the preset it left - another vacuum on a multi-vacuum card - while showing
 * the new one, or bounce the user's mode back.
 */
const FIXTURE = loadSyntheticFixture();
type Generated = [IconActionConfig[], TileConfig[]];

function twoPresetConfig(): XiaomiVacuumMapCardConfig {
    const base = fixtureConfig(FIXTURE);
    const modes = [{ template: "vacuum_clean_zone" }, { template: "vacuum_goto" }];
    return {
        ...base,
        preset_name: "Downstairs",
        map_modes: modes,
        tiles: [],
        icons: [],
        persist_map_view: false,
        additional_presets: [
            { ...base, preset_name: "Upstairs", entity: "vacuum.upstairs", map_modes: modes, tiles: [], icons: [] },
        ],
    };
}

function holdGenerations(card: CardHandle): Array<(value: Generated) => void> {
    const pending: Array<(value: Generated) => void> = [];
    vi.spyOn(card.element, "_getIconsAndTiles").mockImplementation(
        () => new Promise<Generated>(resolve => pending.push(resolve)),
    );
    return pending;
}

afterEach(() => vi.restoreAllMocks());

describe("a late preset generation", () => {
    it("does not bring back the preset the user left", async () => {
        useHarnessClock();
        const card = await mountCard(twoPresetConfig(), fixtureHass(FIXTURE));
        const pending = holdGenerations(card);

        setPresetIndex(card.element, 1, true);
        setPresetIndex(card.element, 0, true);
        expect(pending).toHaveLength(2);
        // The answer of the preset now shown arrives first, the one left behind last.
        pending[1]([[], []]);
        await settle(card.element);
        pending[0]([[], []]);
        await settle(card.element, 300);

        const element = card.element;
        expect({
            index: element.presetIndex,
            name: element.currentPreset?.preset_name,
            entity: element.currentPreset?.entity,
        }).toEqual({ index: 0, name: "Downstairs", entity: twoPresetConfig().entity });
    });

    it("keeps a mode the user picked while it loaded", async () => {
        useHarnessClock();
        const card = await mountCard(twoPresetConfig(), fixtureHass(FIXTURE));
        const pending = holdGenerations(card);

        setPresetIndex(card.element, 1, true);
        expect(card.element.selectedMode).toBe(0);
        setCurrentMode(card.element, 1);
        pending[0]([[], []]);
        await settle(card.element, 300);

        expect(card.element.selectedMode).toBe(1);
        expect(card.element.currentPreset?.preset_name).toBe("Upstairs");
    });

    it("runs once per mount, not once without hass and again with it", async () => {
        useHarnessClock();
        const generator = vi.spyOn(XiaomiVacuumMapCard.prototype, "_getIconsAndTiles");
        const card = await mountCard(twoPresetConfig(), fixtureHass(FIXTURE));
        await settle(card.element, 300);

        expect(generator).toHaveBeenCalledTimes(1);
        expect(card.element.modes).toHaveLength(2);
    });

    it("reports a failure of the mode set-up instead of leaving an unhandled rejection", async () => {
        useHarnessClock();
        const card = await mountCard(twoPresetConfig(), fixtureHass(FIXTURE));
        const pending = holdGenerations(card);
        const rejections: unknown[] = [];
        const onRejection = (reason: unknown) => rejections.push(reason);
        process.on("unhandledRejection", onRejection);
        const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
        try {
            // The config set again keeps the mode, so the selection is captured after the generation.
            card.element.setConfig(twoPresetConfig());
            await card.element.updateComplete;
            vi.spyOn(card.element, "_getCurrentMode").mockImplementationOnce(() => {
                throw new Error("mode set-up failed");
            });
            pending[0]([[], []]);
            await settle(card.element, 300);
            await vi.advanceTimersByTimeAsync(10);
        } finally {
            process.off("unhandledRejection", onRejection);
        }

        expect(rejections).toEqual([]);
        expect(card.element.generationFailed).toBe(true);
        expect(errors).toHaveBeenCalled();
    });
});
