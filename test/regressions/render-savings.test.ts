import { beforeEach, describe, expect, it, vi } from "vitest";

import { Icon } from "../../src/components/icon";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import {
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    mountEditor,
    settle,
    useHarnessClock,
    withState,
} from "../harness";

beforeEach(() => {
    useHarnessClock();
});

/**
 * The card renders on every Home Assistant update that touches a watched entity. Work whose inputs
 * did not change is kept between renders instead of being redone each time.
 */

const UNRELATED = "sensor.unrelated_watched";

function config(patch: Partial<XiaomiVacuumMapCardConfig> = {}): XiaomiVacuumMapCardConfig {
    return {
        ...fixtureConfig(loadSyntheticFixture()),
        icons: [{ icon: "mdi:play", tooltip: "Play", tap_action: { action: "none" } }],
        tiles: [{ entity: UNRELATED, label: "Unrelated" }],
        ...patch,
    } as XiaomiVacuumMapCardConfig;
}

describe("work kept between renders", () => {
    it("does not re-render an unchanged icon when the card renders", async () => {
        const hass = withState(fixtureHass(loadSyntheticFixture()), UNRELATED, { state: "1" }).hass;
        const card = await mountCard(config(), hass);
        await settle(card.element);
        const iconUpdates = vi.spyOn(Icon.prototype as unknown as { update: () => void }, "update");
        for (let i = 2; i < 6; i++) {
            await card.updateHass(withState(card.hass, UNRELATED, { state: String(i) }).hass);
        }
        // The tile shows the new value, so the card did render.
        expect(card.shadowRoot.textContent).toContain("5");
        expect(iconUpdates).not.toHaveBeenCalled();
        await card.cleanup();
    });

    it("keeps the coordinates converter while the calibration is the same", async () => {
        const hass = withState(fixtureHass(loadSyntheticFixture()), UNRELATED, { state: "1" }).hass;
        const card = await mountCard(config(), hass);
        const converter = card.element.coordinatesConverter;
        expect(converter?.calibrated).toBe(true);
        await card.updateHass(withState(card.hass, UNRELATED, { state: "2" }).hass);
        expect(card.element.coordinatesConverter).toBe(converter);
        await card.cleanup();
    });

    it("builds a new converter when the calibration changes", async () => {
        const fixture = loadSyntheticFixture();
        const camera = fixture.camera.entity_id;
        const card = await mountCard(config(), withState(fixtureHass(fixture), UNRELATED, { state: "1" }).hass);
        const converter = card.element.coordinatesConverter;
        const points = card.hass.states[camera].attributes.calibration_points as {
            map: { x: number; y: number };
            vacuum: { x: number; y: number };
        }[];
        const moved = points.map(p => ({ map: p.map, vacuum: { x: p.vacuum.x + 1000, y: p.vacuum.y } }));
        const attributes = { ...card.hass.states[camera].attributes, calibration_points: moved };
        await card.updateHass(withState(card.hass, camera, { attributes }).hass);
        expect(card.element.coordinatesConverter).not.toBe(converter);
        const vacuumPoint = card.element.coordinatesConverter!.mapToVacuum(points[0].map.x, points[0].map.y);
        expect(vacuumPoint[0]).toBeCloseTo(points[0].vacuum.x + 1000);
        await card.cleanup();
    });

    it("logs a config error once, not on every render", async () => {
        const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const card = await mountCard(config({ tiles: "battery" as never }), fixtureHass(loadSyntheticFixture()));
        const logged = errors.mock.calls.length;
        expect(logged).toBeGreaterThan(0);
        const errorCard = card.shadowRoot.querySelector("hui-error-card, pre");
        expect(errorCard).not.toBeNull();
        // Home Assistant re-renders a card with errors as often as any other; render it directly,
        // since no watched entity is read while the config is invalid.
        const render = (): unknown => (card.element as unknown as { render: () => unknown }).render();
        const shown = render();
        for (let i = 0; i < 4; i++) expect(render()).toBe(shown);
        expect(errors.mock.calls.length).toBe(logged);
        await card.cleanup();
    });

    it("preloads Home Assistant's form elements once in the editor", async () => {
        const editor = await mountEditor(config(), fixtureHass(loadSyntheticFixture()));
        const helpers = (editor.element as unknown as { _helpers: { importMoreInfoControl: () => void } })._helpers;
        const imports = vi.mocked(helpers.importMoreInfoControl);
        const before = imports.mock.calls.length;
        expect(before).toBe(1);
        for (let i = 2; i < 6; i++) {
            editor.element.hass = withState(editor.hass, UNRELATED, { state: String(i) }).hass as never;
            await settle(editor.element);
        }
        expect(imports.mock.calls.length).toBe(before);
        await editor.cleanup();
    });
});
