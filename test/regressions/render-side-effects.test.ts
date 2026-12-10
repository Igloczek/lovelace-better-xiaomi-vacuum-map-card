import { describe, expect, it, vi } from "vitest";

import { MAP_REFRESH_INTERVAL_MS } from "../../src/model/map-refresh-policy";
import type { CardHandle } from "../harness";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, settle, useHarnessClock } from "../harness";

/**
 * `render()` only describes the card. The state an update depends on (the preset chosen when the
 * current one became unavailable, the calibration, the map refresh decision and its trailing
 * timer) is settled in `willUpdate`, once per Lit update. Before, `render()` did that work itself,
 * so any extra call to it (a debugging tool, a future wrapper, Lit's own dev checks) re-ran a
 * generation, replaced the calibration or advanced the camera refresh, and the suite only ever
 * called `render()` through Lit, so it could not tell the two apart.
 */

interface Renderable {
    render(): unknown;
}

async function mountSettled(): Promise<{ card: CardHandle; camera: string }> {
    const bundle = loadSyntheticFixture();
    const card = await mountCard(fixtureConfig(bundle), fixtureHass(bundle));
    await card.fireMapLoad();
    await settle(card.element, MAP_REFRESH_INTERVAL_MS + 100);
    // The snapshot on screen finished loading, so the next camera change is fetched at once.
    await card.fireMapLoad();
    await settle(card.element, MAP_REFRESH_INTERVAL_MS + 100);
    return { card, camera: bundle.camera.entity_id };
}

/**
 * Changes what the next update reads without telling Lit: the camera has a new snapshot and a new
 * calibration, and the current preset's condition no longer holds.
 */
function changeBehindLitsBack(card: CardHandle, camera: string): void {
    const hass = card.element.hass;
    if (!hass) throw new Error("the card has no hass");
    const states = hass.states;
    const entity = states[camera];
    states[camera] = {
        ...entity,
        last_updated: new Date(Date.now()).toISOString(),
        attributes: {
            ...entity.attributes,
            calibration_points: [
                { map: { x: 0, y: 0 }, vacuum: { x: 0, y: 0 } },
                { map: { x: 100, y: 0 }, vacuum: { x: 2000, y: 0 } },
                { map: { x: 0, y: 100 }, vacuum: { x: 0, y: 1500 } },
            ],
        },
    };
}

describe("render() has no side effects", () => {
    it("leaves the calibration, the refresh decision, the preset and the timers alone", async () => {
        useHarnessClock();
        const { card, camera } = await mountSettled();
        const element = card.element;
        changeBehindLitsBack(card, camera);
        // The selected preset is no longer one the card can show: an update re-selects it.
        element.presetIndex = 99;

        const converter = element.coordinatesConverter;
        const refreshState = element.mapRefreshState;
        const timers = vi.spyOn(element, "_scheduleDelayedCallback");
        const generation = vi.spyOn(element, "_getIconsAndTiles");

        (element as unknown as Renderable).render();
        (element as unknown as Renderable).render();

        expect(element.coordinatesConverter, "calibration rebuilt by render()").toBe(converter);
        expect(element.mapRefreshState, "refresh policy advanced by render()").toBe(refreshState);
        expect(element.presetIndex, "preset re-selected by render()").toBe(99);
        expect(generation, "generation started by render()").not.toHaveBeenCalled();
        expect(timers, "timer scheduled by render()").not.toHaveBeenCalled();
        await card.cleanup();
    });

    it("still applies all of it on the next update", async () => {
        useHarnessClock();
        const { card, camera } = await mountSettled();
        const element = card.element;
        changeBehindLitsBack(card, camera);
        element.presetIndex = 99;

        const converter = element.coordinatesConverter;
        const refreshState = element.mapRefreshState;
        const generation = vi.spyOn(element, "_getIconsAndTiles");

        element.requestUpdate();
        await settle(element);

        expect(element.coordinatesConverter).not.toBe(converter);
        expect(element.coordinatesConverter?.calibrated).toBe(true);
        expect(element.mapRefreshState?.version).not.toBe(refreshState?.version);
        expect(element.presetIndex).toBe(0);
        expect(generation).toHaveBeenCalled();
        const image = card.shadowRoot.getElementById("map-image-source") as HTMLImageElement;
        expect(image.getAttribute("src")).toContain(`&v=${element.mapRefreshState?.version}`);
        await card.cleanup();
    });
});
