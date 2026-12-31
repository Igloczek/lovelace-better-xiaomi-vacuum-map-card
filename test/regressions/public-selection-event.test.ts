import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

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
    type MountStep,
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
    it("emits a bubbling, composed CustomEvent on room tap in tapped order and on clear, after one empty announcement at boot", async () => {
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

        // A freshly booted card says once that nothing is selected.
        expect(events.splice(0).map(event => event.detail.selection)).toEqual([[]]);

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
        events.splice(0);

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
        events.splice(0);

        await handle.element.selectableRooms[0].click();
        await settle(handle.element);
        expect(events).toHaveLength(1);
        expect(events[0].detail.entity).toBe(base.entity);
        expect(events[0].detail.preset_index).toBe(0);
        expect(events[0].detail.selection).toHaveLength(1);

        // Switch to preset 1 (different entity & camera): clears preset 0 first, then announces the empty preset 1.
        await selectPreset(handle, 1);
        await settle(handle.element);

        expect(events).toHaveLength(3);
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

        expect(events[2].detail).toMatchObject({ entity: SECOND_VACUUM, preset_index: 1, selection: [] });

        // Selecting a room on preset 1 emits preset 1's entity, camera, preset_index, preset_name.
        await handle.element.selectableRooms[0].click();
        await settle(handle.element);
        expect(events).toHaveLength(4);
        expect(events[3].detail.entity).toBe(SECOND_VACUUM);
        expect(events[3].detail.camera).toBe(SECOND_CAMERA);
        expect(events[3].detail.preset_index).toBe(1);
        expect(events[3].detail.preset_name).toBe("Upstairs");
        expect(events[3].detail.selection).toHaveLength(1);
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
        events.splice(0);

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
        events.splice(0);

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
        events.splice(0);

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

    const ORDERS: MountStep[][] = [
        ["config", "hass", "attach"],
        ["hass", "config", "attach"],
        ["attach", "config", "hass"],
        ["attach", "hass", "config"],
    ];

    it.each(ORDERS)("announces a booted card exactly once, in its final preset (%s, %s, %s)", async (...order) => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const base = fixtureConfig(fixture);
        const hass = withSecondCamera(withSecondVacuum(fixtureHass(fixture)));
        const plain = await mountCard({ ...base, map_modes: [mode({ selection_type: "ROOM" })] }, hass, { order });
        cleanups.push(() => plain.cleanup());
        expect(events.splice(0).map(event => event.detail)).toMatchObject([
            { entity: base.entity, preset_index: 0, selection_type: "ROOM", selection: [] },
        ]);

        // The first preset is not available: only the one the card shows is announced.
        const unavailable = await mountCard(
            {
                ...base,
                preset_name: "Downstairs",
                conditions: [{ entity: base.entity, value: "never" }],
                additional_presets: [
                    { ...base, preset_name: "Upstairs", entity: SECOND_VACUUM, map_source: { camera: SECOND_CAMERA } },
                ],
            } as XiaomiVacuumMapCardConfig,
            hass,
            { order },
        );
        cleanups.push(() => unavailable.cleanup());
        expect(events.map(event => event.detail)).toMatchObject([
            { entity: SECOND_VACUUM, preset_index: 1, selection: [] },
        ]);
    });

    it("announces a default selection once, without an empty event before it", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const handle = await mountCard(
            {
                ...fixtureConfig(fixture),
                map_modes: [
                    mode({
                        selection_type: "PREDEFINED_RECTANGLE",
                        predefined_selections: [{ zones: [[100, 100, 300, 300]], default_state: "selected" }],
                    } as never),
                ],
            },
            fixtureHass(fixture),
        );
        cleanups.push(() => handle.cleanup());
        expect(events.map(event => event.detail.selection)).toEqual([[[100, 100, 300, 300]]]);
    });

    it("waits for the preset to be set up before it says that nothing is selected", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const config = { ...fixtureConfig(fixture), map_modes: [mode({ selection_type: "ROOM" })] };
        const handle = await mountCard(config, fixtureHass(fixture));
        cleanups.push(() => handle.cleanup());
        const card = handle.element;
        const parent = card.parentElement!;
        const generate = card._getIconsAndTiles.bind(card);
        const releases: Array<() => void> = [];
        const failures: Array<() => void> = [];
        card._getIconsAndTiles = (...args) =>
            new Promise((resolve, reject) => {
                releases.push(() => void generate(...args).then(resolve));
                failures.push(() => reject(new Error("generation failed")));
            });
        events.splice(0);

        // Another action handler id is another identity, still being set up.
        card.setConfig({ ...config, action_handler_id: "second" });
        await settle(card);
        expect(events).toHaveLength(0);
        // Detached meanwhile, it says nothing until it is attached again.
        card.remove();
        releases.at(-1)!();
        await settle(card);
        expect(events).toHaveLength(0);
        parent.appendChild(card);
        await settle(card);
        expect(events.splice(0).map(event => event.detail)).toMatchObject([
            { action_handler_id: "second", selection: [] },
        ]);

        // A selection made while the preset is set up is sent at once, and so is its removal.
        card.setConfig({ ...config, action_handler_id: "third" });
        await card.selectableRooms[0].click();
        expect(events.splice(0).map(event => event.detail.selection.length)).toEqual([1]);
        await card.selectableRooms[0].click();
        expect(events.splice(0).map(event => event.detail.selection.length)).toEqual([0]);
        releases.at(-1)!();
        await settle(card);
        expect(events).toHaveLength(0);

        // A failed generation still finishes the set-up.
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
        cleanups.push(() => consoleError.mockRestore());
        card.setConfig({ ...config, action_handler_id: "fourth" });
        failures.at(-1)!();
        await settle(card);
        expect(consoleError).toHaveBeenCalled();
        expect(events.map(event => event.detail)).toMatchObject([{ action_handler_id: "fourth", selection: [] }]);
    });

    it("announces every attach once, empty or unchanged, to listeners attached after the card too", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const view = document.createElement("div");
        document.body.appendChild(view);
        cleanups.push(() => view.remove());
        const handle = await mountCard(
            { ...fixtureConfig(fixture), map_modes: [mode({ selection_type: "ROOM" })] },
            fixtureHass(fixture),
            { container: view },
        );
        cleanups.push(() => handle.cleanup());
        events.splice(0);

        view.remove();
        document.body.appendChild(view);
        // What a companion placed after the map hears once it is attached in the same view.
        const late = capturePublicEvents();
        await settle(handle.element);
        expect(late.map(event => event.detail.selection)).toEqual([[]]);
        expect(events.splice(0)).toHaveLength(1);

        // Two moves in one go are one announcement.
        const other = document.createElement("div");
        document.body.appendChild(other);
        cleanups.push(() => other.remove());
        other.appendChild(handle.element);
        view.appendChild(handle.element);
        await settle(handle.element);
        expect(events).toHaveLength(1);
    });

    it("gives every listener the final state last when one of them changes the selection", async () => {
        useHarnessClock();
        const clearing = (event: Event): void => {
            if ((event as CustomEvent<SelectionEventDetail>).detail.selection.length > 0) {
                fireLovelaceAction("selection.clear", "clearing_map");
            }
        };
        window.addEventListener(EVENT_PUBLIC_SELECTION, clearing);
        cleanups.push(() => window.removeEventListener(EVENT_PUBLIC_SELECTION, clearing));
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const handle = await mountCard(
            {
                ...fixtureConfig(fixture),
                action_handler_id: "clearing_map",
                map_modes: [mode({ selection_type: "ROOM", id_type: "string" })],
            },
            fixtureHass(fixture),
        );
        cleanups.push(() => handle.cleanup());
        events.splice(0);
        await handle.element.selectableRooms.find(r => String(r.toVacuum()) === "0")!.click();
        await settle(handle.element);
        expect(events.map(event => event.detail.selection)).toEqual([["0"], []]);
    });

    it("sends a held-back empty state once a missing entity makes the preset available", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const base = fixtureConfig(fixture);
        const gate = "input_boolean.gate";
        const hass = withState(withSecondCamera(withSecondVacuum(fixtureHass(fixture))), gate, { state: "on" }).hass;
        const config = (actionHandlerId: string): XiaomiVacuumMapCardConfig =>
            ({
                ...base,
                preset_name: "Downstairs",
                action_handler_id: actionHandlerId,
                additional_presets: [
                    {
                        ...base,
                        preset_name: "Upstairs",
                        entity: SECOND_VACUUM,
                        map_source: { camera: SECOND_CAMERA },
                        conditions: [{ entity: gate, value: "on" }],
                    },
                ],
            }) as XiaomiVacuumMapCardConfig;
        const handle = await mountCard(config("first"), hass);
        cleanups.push(() => handle.cleanup());
        await selectPreset(handle, 1);
        events.splice(0);

        const without = { ...hass, states: { ...hass.states } } as typeof hass;
        delete without.states[gate];
        await handle.updateHass(without);
        handle.element.setConfig(config("second"));
        await settle(handle.element);
        expect(events).toHaveLength(0);

        await handle.updateHass(hass);
        expect(events.map(event => event.detail)).toMatchObject([
            { action_handler_id: "second", preset_index: 1, selection: [] },
        ]);
    });

    it("announces an empty preset after a switch from an empty preset", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const base = fixtureConfig(fixture);
        const handle = await mountCard(
            {
                ...base,
                preset_name: "Downstairs",
                additional_presets: [
                    { ...base, preset_name: "Upstairs", entity: SECOND_VACUUM, map_source: { camera: SECOND_CAMERA } },
                ],
            } as XiaomiVacuumMapCardConfig,
            withSecondCamera(withSecondVacuum(fixtureHass(fixture))),
        );
        cleanups.push(() => handle.cleanup());
        events.splice(0);
        await selectPreset(handle, 1);
        expect(events.map(event => event.detail)).toMatchObject([{ entity: SECOND_VACUUM, selection: [] }]);
    });

    it("says nothing for an invalid or old-style config", async () => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const base = fixtureConfig(fixture);
        for (const config of [
            { ...base, map_source: {} },
            { ...base, map_image: "/local/map.png" },
        ]) {
            const handle = await mountCard(config as never, fixtureHass(fixture));
            cleanups.push(() => handle.cleanup());
            expect(handle.element.oldConfig || handle.element.configErrors.length > 0).toBe(true);
        }
        expect(events).toHaveLength(0);
    });

    it.each([
        ["PREDEFINED_POINT", { predefined_selections: [{ position: [500, 600] }] }, ".predefined-point-icon-wrapper"],
        [
            "PREDEFINED_RECTANGLE",
            { predefined_selections: [{ zones: [[100, 100, 300, 300]] }] },
            ".predefined-rectangle",
        ],
    ])("ends empty after a %s tap that runs immediately and keeps the selection", async (type, extra, target) => {
        useHarnessClock();
        const events = capturePublicEvents();
        const fixture = loadSyntheticFixture();
        const handle = await mountCard(
            {
                ...fixtureConfig(fixture),
                clean_selection_on_start: false,
                map_modes: [mode({ selection_type: type, run_immediately: true, ...extra } as never)],
            },
            fixtureHass(fixture),
        );
        cleanups.push(() => handle.cleanup());
        handle.shadowRoot
            .querySelector(target)!
            .dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
        await settle(handle.element);
        expect(events.some(event => event.detail.selection.length > 0)).toBe(true);
        expect(events.at(-1)?.detail.selection).toEqual([]);
    });

    it("keeps the documented listener right across a popup card, a new card and another robot's preset", async () => {
        useHarnessClock();
        const fixture = loadSyntheticFixture();
        const base = fixtureConfig(fixture);
        const hass = withSecondCamera(withSecondVacuum(fixtureHass(fixture)));
        const config: XiaomiVacuumMapCardConfig = { ...base, map_modes: [mode({ selection_type: "ROOM" })] };
        const example = readFileSync("docs/configuration.md", "utf8").match(/```js\n(let sourceCard;[\s\S]*?)```/)![1];
        const listeners: EventListener[] = [];
        const companion = new Function(
            "window",
            "myVacuumEntity",
            `let selectedRooms = []; ${example}; return () => selectedRooms;`,
        )(
            {
                addEventListener: (name: string, listener: EventListener) => {
                    window.addEventListener(name, listener);
                    listeners.push(listener);
                },
            },
            base.entity,
        ) as () => unknown[];
        cleanups.push(() => listeners.forEach(l => window.removeEventListener(EVENT_PUBLIC_SELECTION, l)));
        const mountInShadow = async (cardConfig: XiaomiVacuumMapCardConfig) => {
            const host = document.createElement("div");
            const container = document.createElement("div");
            host.attachShadow({ mode: "open" }).appendChild(container);
            document.body.appendChild(host);
            const handle = await mountCard(cardConfig, hass, { container });
            cleanups.push(() => host.remove());
            return { host, handle };
        };

        const first = await mountInShadow(config);
        await first.handle.element.selectableRooms[0].click();
        expect(companion()).toHaveLength(1);

        const popup = await mountInShadow(config);
        expect(companion()).toHaveLength(1);
        popup.host.remove();

        // Home Assistant builds a new card after another page or a dashboard save.
        first.host.remove();
        const second = await mountInShadow(config);
        expect(companion()).toEqual([]);

        await second.handle.element.selectableRooms[0].click();
        expect(companion()).toHaveLength(1);
        second.host.remove();
        await mountInShadow({ ...config, entity: SECOND_VACUUM, map_source: { camera: SECOND_CAMERA } });
        expect(companion()).toEqual([]);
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
