import { afterEach, describe, expect, it } from "vitest";

import { EVENT_LOVELACE_DOM, EVENT_LOVELACE_DOM_DETAIL, EVENT_PUBLIC_SELECTION } from "../../src/const";
import type { SelectionEventDetail } from "../../src/card/selection";
import type { MapModeConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import { addRectangle } from "../../src/card/zones";
import { rebuildSelection, setCurrentMode } from "../../src/card/selection";
import {
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    SECOND_CAMERA,
    SECOND_VACUUM,
    selectPreset,
    settle,
    useHarnessClock,
    withSecondCamera,
    withSecondVacuum,
    withState,
} from "../harness";

const SERVICE_CALL = {
    service: "vacuum.send_command",
    service_data: { entity_id: "[[entity_id]]", command: "test", params: "[[selection]]" },
};

function mode(config: Partial<MapModeConfig> & { selection_type: string }): MapModeConfig {
    return {
        name: config.selection_type,
        icon: "mdi:broom",
        repeats_type: "NONE",
        service_call_schema: SERVICE_CALL,
        ...config,
    } as MapModeConfig;
}

const cleanups: Array<() => void> = [];

afterEach(() => {
    cleanups.splice(0).forEach(fn => fn());
});

function capturePublicEvents(): CustomEvent<SelectionEventDetail>[] {
    const events: CustomEvent<SelectionEventDetail>[] = [];
    const listener = (event: Event): void => {
        events.push(event as CustomEvent<SelectionEventDetail>);
    };
    window.addEventListener(EVENT_PUBLIC_SELECTION, listener);
    cleanups.push(() => window.removeEventListener(EVENT_PUBLIC_SELECTION, listener));
    return events;
}

function fireLovelaceAction(action: string, actionHandlerId = "this", data?: Record<string, unknown>): void {
    document.dispatchEvent(
        new CustomEvent(EVENT_LOVELACE_DOM, {
            detail: {
                [EVENT_LOVELACE_DOM_DETAIL]: {
                    action_handler_id: actionHandlerId,
                    action,
                    ...(data ? { data } : {}),
                },
            },
        }),
    );
}

describe("public selection event (issue #259)", () => {
    it("emits a bubbling, composed CustomEvent on room tap in tapped order and on clear, with no boot noise", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const config: XiaomiVacuumMapCardConfig = {
            ...fixtureConfig(fixture),
            action_handler_id: "main_map",
            preset_name: "Downstairs",
            map_modes: [mode({ selection_type: "ROOM", id_type: "string" })],
        };
        const handle = await mountCard(config, fixtureHass(fixture));
        cleanups.push(() => handle.cleanup());

        // Freshly booted card with empty selection emits nothing.
        expect(events).toHaveLength(0);

        // Tap room 2, then room 0: order must be tapped order ["2", "0"].
        const rooms = handle.element.selectableRooms;
        const room2 = rooms.find(r => String(r.toVacuum()) === "2")!;
        const room0 = rooms.find(r => String(r.toVacuum()) === "0")!;
        await room2.click();
        await settle(handle.element);
        await room0.click();
        await settle(handle.element);

        expect(events).toHaveLength(2);
        expect(events[0].bubbles).toBe(true);
        expect(events[0].composed).toBe(true);
        expect(events[0].detail).toEqual({
            entity: config.entity,
            camera: config.map_source.camera,
            preset_index: 0,
            preset_name: "Downstairs",
            action_handler_id: "main_map",
            selection_type: "ROOM",
            selection: ["2"],
            repeats: 1,
        });
        expect(events[1].detail.selection).toEqual(["2", "0"]);

        // Clearing via ll-custom emits selection: [].
        fireLovelaceAction("selection.clear", "main_map");
        await settle(handle.element);

        expect(events).toHaveLength(3);
        expect(events[2].detail.selection).toEqual([]);
        expect(events[2].detail.entity).toBe(config.entity);
    });

    it("deduplicates rebuildSelection() refreshes when the selection is unchanged", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const config: XiaomiVacuumMapCardConfig = {
            ...fixtureConfig(fixture),
            map_modes: [mode({ selection_type: "ROOM" })],
        };
        const handle = await mountCard(config, fixtureHass(fixture));
        cleanups.push(() => handle.cleanup());

        await handle.element.selectableRooms[0].click();
        await settle(handle.element);
        expect(events).toHaveLength(1);

        rebuildSelection(handle.element);
        rebuildSelection(handle.element);
        await settle(handle.element);
        expect(events).toHaveLength(1);
    });

    it("never emits when mounted inside the card editor preview", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const config: XiaomiVacuumMapCardConfig = {
            ...fixtureConfig(fixture),
            map_modes: [mode({ selection_type: "ROOM" })],
        };
        const handle = await mountCard(config, fixtureHass(fixture), { inEditorPreview: true });
        cleanups.push(() => handle.cleanup());

        await handle.element.selectableRooms[0].click();
        await settle(handle.element);
        expect(events).toHaveLength(0);
    });

    it("does not duplicate or append repeats to selection under RepeatsType.REPEAT or INTERNAL, and emits on ll-custom repeat actions", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const config: XiaomiVacuumMapCardConfig = {
            ...fixtureConfig(fixture),
            action_handler_id: "rep_map",
            map_modes: [
                mode({ selection_type: "ROOM", id_type: "number", repeats_type: "REPEAT", max_repeats: 3 }),
                mode({ selection_type: "ROOM", id_type: "number", repeats_type: "INTERNAL", max_repeats: 3 }),
            ],
        };
        const handle = await mountCard(config, fixtureHass(fixture));
        cleanups.push(() => handle.cleanup());

        const r0 = handle.element.selectableRooms.find(r => String(r.toVacuum()) === "0")!;
        const r1 = handle.element.selectableRooms.find(r => String(r.toVacuum()) === "1")!;
        await r0.click();
        await r1.click();
        await settle(handle.element);

        // Increment repeats via ll-custom: selection stays [0, 1], repeats becomes 2.
        fireLovelaceAction("repeats.increment", "rep_map");
        await settle(handle.element);
        expect(events.at(-1)?.detail.selection).toEqual([0, 1]);
        expect(events.at(-1)?.detail.repeats).toBe(2);

        // Decrement repeats via ll-custom also emits.
        fireLovelaceAction("repeats.decrement", "rep_map");
        await settle(handle.element);
        expect(events.at(-1)?.detail.selection).toEqual([0, 1]);
        expect(events.at(-1)?.detail.repeats).toBe(1);

        // Switch to INTERNAL repeats mode, select room 0, set repeats = 3: selection stays [0], NOT [0, 3].
        setCurrentMode(handle.element, 1);
        await settle(handle.element);
        await handle.element.selectableRooms.find(r => String(r.toVacuum()) === "0")!.click();
        await settle(handle.element);
        fireLovelaceAction("repeats.set", "rep_map", { value: 3 });
        await settle(handle.element);
        expect(events.at(-1)?.detail.selection).toEqual([0]);
        expect(events.at(-1)?.detail.repeats).toBe(3);
    });

    it("emits a clear event for the previous identity when switching presets with an active selection", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const base = fixtureConfig(fixture);
        const hass = withSecondCamera(withSecondVacuum(fixtureHass(fixture)));
        const config: XiaomiVacuumMapCardConfig = {
            ...base,
            preset_name: "Downstairs",
            map_modes: [mode({ selection_type: "ROOM", id_type: "string" })],
            additional_presets: [
                {
                    ...base,
                    preset_name: "Upstairs",
                    entity: SECOND_VACUUM,
                    map_source: { camera: SECOND_CAMERA },
                    map_modes: [mode({ selection_type: "ROOM", id_type: "string" })],
                },
            ],
        };
        const handle = await mountCard(config, hass);
        cleanups.push(() => handle.cleanup());

        await handle.element.selectableRooms[0].click();
        await settle(handle.element);
        expect(events).toHaveLength(1);
        expect(events[0].detail.entity).toBe(base.entity);
        expect(events[0].detail.preset_index).toBe(0);
        expect(events[0].detail.selection).toHaveLength(1);

        // Switch to preset 1 (different entity & camera): must emit clear for preset 0, and no noise for empty preset 1.
        await selectPreset(handle, 1);
        await settle(handle.element);

        expect(events).toHaveLength(2);
        expect(events[1].detail).toEqual({
            entity: base.entity,
            camera: base.map_source.camera,
            preset_index: 0,
            preset_name: "Downstairs",
            action_handler_id: undefined,
            selection_type: "ROOM",
            selection: [],
            repeats: 1,
        });

        // Selecting a room on preset 1 emits preset 1's entity, camera, preset_index, preset_name.
        await handle.element.selectableRooms[0].click();
        await settle(handle.element);
        expect(events).toHaveLength(3);
        expect(events[2].detail.entity).toBe(SECOND_VACUUM);
        expect(events[2].detail.camera).toBe(SECOND_CAMERA);
        expect(events[2].detail.preset_index).toBe(1);
        expect(events[2].detail.preset_name).toBe("Upstairs");
        expect(events[2].detail.selection).toHaveLength(1);
    });

    it("deep-clones selection so listener mutations cannot corrupt card state or deduplication", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const zone = [100, 100, 300, 300];
        const config: XiaomiVacuumMapCardConfig = {
            ...fixtureConfig(fixture),
            map_modes: [
                mode({
                    selection_type: "PREDEFINED_RECTANGLE",
                    predefined_selections: [{ zones: [zone] }],
                } as never),
            ],
        };
        const handle = await mountCard(config, fixtureHass(fixture));
        cleanups.push(() => handle.cleanup());

        const polygon = handle.element.shadowRoot!.querySelector<SVGPolygonElement>(".predefined-rectangle")!;
        polygon.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
        await settle(handle.element);
        expect(events).toHaveLength(1);

        // Mutate the emitted detail in place.
        const emittedZone = events[0].detail.selection[0] as number[];
        emittedZone[0] = 99999;
        events[0].detail.selection.push([0, 0, 1, 1]);

        // Card's own config/selection must be untouched, and rebuildSelection must still deduplicate.
        expect(zone[0]).toBe(100);
        rebuildSelection(handle.element);
        await settle(handle.element);
        expect(events).toHaveLength(1);
    });

    it("re-announces a non-empty selection after disconnect and reconnect without emitting on disconnect", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const config: XiaomiVacuumMapCardConfig = {
            ...fixtureConfig(fixture),
            map_modes: [mode({ selection_type: "ROOM" })],
        };
        const handle = await mountCard(config, fixtureHass(fixture));
        cleanups.push(() => handle.cleanup());

        await handle.element.selectableRooms[0].click();
        await settle(handle.element);
        expect(events).toHaveLength(1);

        const parent = handle.element.parentElement!;
        handle.element.remove();
        expect(events).toHaveLength(1);

        parent.appendChild(handle.element);
        await settle(handle.element);
        expect(events).toHaveLength(2);
        expect(events[1].detail.selection).toEqual(events[0].detail.selection);

        // If the selected room disappears while detached, reconnect emits a clear event.
        const camera = config.map_source.camera!;
        const oldRooms = { ...(handle.element.hass!.states[camera].attributes.rooms as Record<string, unknown>) };
        delete oldRooms[String(events[0].detail.selection[0])];
        handle.element.remove();
        handle.element.hass = withState(handle.element.hass! as never, camera, {
            attributes: { ...handle.element.hass!.states[camera].attributes, rooms: oldRooms },
        }).hass;
        parent.appendChild(handle.element);
        await settle(handle.element);
        expect(events).toHaveLength(3);
        expect(events[2].detail.selection).toEqual([]);
    });

    it("does not overwrite a nested listener update triggered during a previous-identity clear event", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const base = fixtureConfig(fixture);
        const hass = withSecondCamera(withSecondVacuum(fixtureHass(fixture)));
        const config: XiaomiVacuumMapCardConfig = {
            ...base,
            preset_name: "Downstairs",
            action_handler_id: "nested_map",
            map_modes: [mode({ selection_type: "ROOM", id_type: "string", max_repeats: 3 })],
            additional_presets: [
                {
                    ...base,
                    preset_name: "Upstairs",
                    entity: SECOND_VACUUM,
                    map_source: { camera: SECOND_CAMERA },
                    map_modes: [mode({ selection_type: "ROOM", id_type: "string", max_repeats: 3 })],
                },
            ],
        };
        const handle = await mountCard(config, hass);
        cleanups.push(() => handle.cleanup());

        await handle.element.selectableRooms[0].click();
        await settle(handle.element);
        expect(events).toHaveLength(1);

        // Synchronously increment repeats when the clear event for preset 0 fires.
        let triggered = false;
        const listener = (event: Event): void => {
            const detail = (event as CustomEvent<SelectionEventDetail>).detail;
            if (!triggered && detail.entity === base.entity && detail.selection.length === 0) {
                triggered = true;
                fireLovelaceAction("repeats.increment", "nested_map");
            }
        };
        window.addEventListener(EVENT_PUBLIC_SELECTION, listener);
        cleanups.push(() => window.removeEventListener(EVENT_PUBLIC_SELECTION, listener));

        await selectPreset(handle, 1);
        await settle(handle.element);

        expect(triggered).toBe(true);
        expect(events.at(-1)?.detail.entity).toBe(SECOND_VACUUM);
        expect(events.at(-1)?.detail.repeats).toBe(2);
    });

    it("does not emit spurious boot event when connected before hass with default map_modes", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const config = fixtureConfig(fixture);
        // Simulate standard Lovelace mount order: connect -> setConfig -> hass.
        const card = document.createElement("better-xiaomi-vacuum-map-card");
        document.body.appendChild(card);
        cleanups.push(() => card.remove());
        card.setConfig(config);
        expect(events).toHaveLength(0);

        card.hass = fixtureHass(fixture);
        await settle(card);
        // Default mode 0 for a camera with rooms is ROOM with empty selection -> still 0 events!
        expect(events).toHaveLength(0);
    });

    it("emits selection for manual zones and excludes stale/unsendable rooms", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const config: XiaomiVacuumMapCardConfig = {
            ...fixtureConfig(fixture),
            map_modes: [
                mode({ selection_type: "ROOM", id_type: "string" }),
                mode({ selection_type: "MANUAL_RECTANGLE" }),
            ],
        };
        const hass = fixtureHass(fixture);
        const handle = await mountCard(config, hass);
        cleanups.push(() => handle.cleanup());

        await handle.element.selectableRooms.find(r => String(r.toVacuum()) === "0")!.click();
        await settle(handle.element);
        expect(events.at(-1)?.detail.selection).toEqual(["0"]);

        // Camera drops room "0" from metadata -> room becomes unsendable, selection empties.
        const camera = config.map_source.camera!;
        const oldRooms = { ...(hass.states[camera].attributes.rooms as Record<string, unknown>) };
        delete oldRooms["0"];
        handle.element.hass = withState(hass, camera, {
            attributes: { ...hass.states[camera].attributes, rooms: oldRooms },
        }).hass;
        await settle(handle.element);
        expect(events.at(-1)?.detail.selection).toEqual([]);

        // Switch to MANUAL_RECTANGLE and add a zone.
        setCurrentMode(handle.element, 1);
        addRectangle(handle.element);
        await settle(handle.element);
        expect(events.at(-1)?.detail.selection_type).toBe("MANUAL_RECTANGLE");
        expect(events.at(-1)?.detail.selection.length).toBeGreaterThan(0);
    });

    it("emits unrepeated, deep-cloned selection for MANUAL_POINT, MANUAL_PATH, and PREDEFINED_POINT modes", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const pointPos = [500, 600];
        const config: XiaomiVacuumMapCardConfig = {
            ...fixtureConfig(fixture),
            map_modes: [
                mode({
                    selection_type: "PREDEFINED_POINT",
                    repeats_type: "INTERNAL",
                    max_repeats: 3,
                    predefined_selections: [{ position: pointPos }],
                } as never),
                mode({ selection_type: "MANUAL_POINT" }),
                mode({ selection_type: "MANUAL_PATH" }),
            ],
        };
        const handle = await mountCard(config, fixtureHass(fixture));
        cleanups.push(() => handle.cleanup());

        // PREDEFINED_POINT: click icon wrapper; selection is cloned [500, 600] without repeat element.
        const icon = handle.element.shadowRoot!.querySelector<SVGGElement>(".predefined-point-icon-wrapper")!;
        icon.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
        await settle(handle.element);
        expect(events.at(-1)?.detail.selection_type).toBe("PREDEFINED_POINT");
        expect(events.at(-1)?.detail.selection).toEqual([500, 600]);
        (events.at(-1)!.detail.selection as number[])[0] = 99999;
        expect(pointPos[0]).toBe(500);

        // MANUAL_POINT: set mode and click map to place a point.
        setCurrentMode(handle.element, 1);
        await settle(handle.element);
        expect(events.at(-1)?.detail.selection_type).toBe("MANUAL_POINT");
        expect(events.at(-1)?.detail.selection).toEqual([]);
        handle.element.selectedManualPoint = new (await import("../../src/model/map_objects/manual-point")).ManualPoint(
            100,
            100,
            (await import("../../src/card/selection")).createContext(handle.element),
        );
        (await import("../../src/card/selection")).selectionChanged(handle.element);
        expect(events.at(-1)?.detail.selection).toHaveLength(2);

        // MANUAL_PATH: set mode and add a point.
        setCurrentMode(handle.element, 2);
        await settle(handle.element);
        handle.element.selectedManualPath.addPoint(100, 100);
        (await import("../../src/card/selection")).selectionChanged(handle.element);
        expect(events.at(-1)?.detail.selection_type).toBe("MANUAL_PATH");
        expect(events.at(-1)?.detail.selection).toHaveLength(1);
    });
});
