import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { getIconHass } from "../../src/card/active-run";
import { setPresetIndex } from "../../src/card/presets";
import { rebuildSelection, setCurrentMode, type SelectionEventDetail } from "../../src/card/selection";
import { ACTIVE_ROOM_RUN_STORE_KEY, EVENT_PUBLIC_SELECTION } from "../../src/const";
import { loadActiveRoomRun, roomRunModeKey, saveActiveRoomRun } from "../../src/model/active-room-run";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle } from "../harness";
import {
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    SECOND_CAMERA,
    settle,
    useHarnessClock,
    withSecondCamera,
    withState,
} from "../harness";

/** A run can take seconds to answer; the user may switch mode or preset meanwhile. */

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

const selectedRooms = (card: CardHandle) => card.element.selectedRooms.map(room => String(room.toVacuum()));

let announced: string[] | undefined;
const recordSelection = (event: Event): void => {
    announced = (event as CustomEvent<SelectionEventDetail>).detail.selection.map(String);
};

/** The rooms the card shows, which listeners of the public selection event must know too. */
function expectRooms(card: CardHandle, rooms: string[]): void {
    expect(selectedRooms(card)).toEqual(rooms);
    expect(announced).toEqual(rooms);
}

function delayService(hass: ReturnType<typeof fixtureHass>): () => void {
    let answer!: () => void;
    vi.mocked(hass.callService).mockImplementation(
        () => new Promise<undefined>(resolve => (answer = () => resolve(undefined))),
    );
    return () => answer();
}

beforeEach(() => window.addEventListener(EVENT_PUBLIC_SELECTION, recordSelection));

afterEach(() => {
    window.removeEventListener(EVENT_PUBLIC_SELECTION, recordSelection);
    announced = undefined;
    window.localStorage.removeItem(ACTIVE_ROOM_RUN_STORE_KEY);
});

it("keeps a selection made in another mode while the call is in flight", async () => {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    const answer = delayService(hass);
    const card = await mountCard(config({ map_modes: [roomMode("A"), roomMode("B")] }), hass);
    await card.fireMapLoad();
    await click(card, ".room-0-wrapper .room-outline");
    await click(card, ".map-actions-item.main");
    setCurrentMode(card.element, 1);
    await settle(card.element);
    await click(card, ".room-1-wrapper .room-outline");

    answer();
    await settle(card.element);
    expectRooms(card, ["1"]);
});

async function switchFloor(card: CardHandle, index: number): Promise<void> {
    setPresetIndex(card.element, index, true);
    await settle(card.element);
    await card.fireMapLoad();
}

function twoFloors(mode: ReturnType<typeof roomMode>) {
    return config({
        preset_name: "First",
        map_modes: [mode],
        additional_presets: [
            { ...config(), preset_name: "Second", map_source: { camera: SECOND_CAMERA }, map_modes: [mode] },
        ],
    });
}

it.each([
    { scenario: "same mode", taps: [0, 1], expected: [] },
    { scenario: "return to first preset", taps: [1], expected: ["1"] },
    { scenario: "reselect identical rooms", taps: [0, 0], expected: [] },
    { scenario: "change repeats", taps: [], expected: [] },
    { scenario: "same config", taps: [], expected: [] },
    { scenario: "fresh selection in same mode", taps: [1], expected: ["1"] },
    { scenario: "unchanged", taps: [], expected: [] },
    { scenario: "unchanged after rebuild", taps: [], expected: [] },
    { scenario: "opt out", taps: [], expected: ["0"] },
])(
    "clears the submitted selection unless a fresh one has started ($scenario)",
    async ({ scenario, taps, expected }) => {
        useHarnessClock();
        const hass = withSecondCamera(fixtureHass(loadSyntheticFixture()));
        const answer = delayService(hass);
        const floors = twoFloors(roomMode("Rooms", { repeats_type: "EXTERNAL", max_repeats: 3 }));
        const settings = scenario === "opt out" ? { ...floors, clean_selection_on_start: false } : floors;
        const card = await mountCard(settings, hass);
        await card.fireMapLoad();
        await click(card, ".room-0-wrapper .room-outline");
        await click(card, ".map-actions-item.main");
        if (scenario === "return to first preset") {
            await switchFloor(card, 1);
            await switchFloor(card, 0);
        }
        if (scenario === "change repeats") {
            await click(card, '.map-actions-item[aria-label="Repeats: 1"]');
            expect(card.element.repeats).toBe(2);
        }
        if (scenario === "same config") {
            card.element.setConfig({ ...settings });
            await settle(card.element);
        }
        if (scenario === "fresh selection in same mode") setCurrentMode(card.element, 0);
        if (scenario === "unchanged after rebuild") rebuildSelection(card.element);
        for (const id of taps) await click(card, `.room-${id}-wrapper .room-outline`);
        expectRooms(card, [String(taps.at(-1) ?? 0)]);
        answer();
        await settle(card.element);
        expectRooms(card, expected);
    },
);

it("shows a templated run only on its original floor and keeps the new floor's selection", async () => {
    useHarnessClock();
    const hass = withSecondCamera(fixtureHass(loadSyntheticFixture()));
    const settings = twoFloors(
        roomMode("Templated", {
            cleaning_order: true,
            service_call_schema: {
                service: "test.run",
                service_data: { rooms: "[[selection]]" },
                evaluate_data_as_template: true,
            },
        }),
    );
    hass.states[SECOND_CAMERA].attributes.rooms = hass.states[settings.map_source.camera!].attributes.rooms;
    let answer!: (message: unknown) => void;
    hass.connection.subscribeMessage = vi.fn(async (callback: (message: unknown) => void) => {
        answer = callback;
        return () => undefined;
    }) as never;
    const accept = delayService(hass);
    const card = await mountCard(settings, hass);
    await card.fireMapLoad();
    await click(card, ".room-0-wrapper .room-outline");
    await click(card, ".room-2-wrapper .room-outline");
    await click(card, ".map-actions-item.main");
    expect(hass.callService).not.toHaveBeenCalled();
    await switchFloor(card, 1);
    await click(card, ".room-1-wrapper .room-outline");
    expectRooms(card, ["1"]);
    const changedAt = "2026-11-01T10:00:10.000Z";
    await card.updateHass(withState(hass, settings.entity, { state: "idle", last_changed: changedAt }).hass);
    answer({ result: { rooms: ["0", "2"] } });
    await settle(card.element);
    expect(hass.callService).toHaveBeenCalledTimes(1);
    expect(vi.mocked(hass.callService).mock.calls[0][2]).toEqual({ rooms: ["0", "2"] });
    await card.updateHass(
        withState(card.hass, settings.entity, { state: "cleaning", last_changed: "2026-11-01T10:00:11.000Z" }).hass,
    );
    accept();
    await settle(card.element);
    expect(loadActiveRoomRun(settings.entity)).toMatchObject({
        map: roomRunModeKey(["camera", settings.map_source.camera]),
        roomIds: ["0", "2"],
        reportedChangedAt: changedAt,
        seenActive: true,
    });
    const badge = (room: number) =>
        card.shadowRoot.querySelector(`.room-${room}-wrapper .room-order`)?.textContent?.trim();
    expect.soft(selectedRooms(card)).toEqual(["1"]);
    expect.soft([badge(0), badge(2)]).toEqual([undefined, undefined]);
    await switchFloor(card, 0);
    expect([badge(0), badge(2)]).toEqual(["1", "2"]);

    const camera = settings.map_source.camera!;
    await card.updateHass(
        withState(card.hass, camera, { attributes: { ...card.hass.states[camera].attributes, map_id: 3 } }).hass,
    );
    expect([badge(0), badge(2)]).toEqual([undefined, undefined]);
    // The previous reader treats an absent stored ID as a wildcard on this camera.
    const storedId = loadActiveRoomRun(settings.entity)?.mapId;
    expect(storedId === undefined || storedId === "map_id=3").toBe(false);
});

it("keeps rooms picked on a replacement camera in the same preset", async () => {
    useHarnessClock();
    const hass = withSecondCamera(fixtureHass(loadSyntheticFixture()));
    const answer = delayService(hass);
    const settings = config({ map_modes: [roomMode("Rooms")] });
    const card = await mountCard(settings, hass);
    await card.fireMapLoad();
    await click(card, ".room-0-wrapper .room-outline");
    await click(card, ".map-actions-item.main");
    card.element.setConfig({ ...settings, map_source: { camera: SECOND_CAMERA } });
    await settle(card.element);
    await card.fireMapLoad();
    await click(card, ".room-7-wrapper .room-outline");
    expectRooms(card, ["7"]);
    answer();
    await settle(card.element);
    expectRooms(card, ["7"]);
});

it.each([
    { initial: undefined, reports: [1] },
    { initial: undefined, reports: [2, 1] },
    { initial: 1, reports: [2] },
])("only binds a run to a floor known at Start (initial $initial, reports $reports)", async ({ initial, reports }) => {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    const settings = config({
        map_modes: [
            roomMode("Rooms", {
                cleaning_order: true,
                service_call_schema: {
                    service: "test.run",
                    service_data: { rooms: "[[selection]]" },
                    evaluate_data_as_template: true,
                },
            }),
        ],
    });
    const camera = settings.map_source.camera!;
    const attributes = hass.states[camera].attributes;
    attributes.map_id = initial;
    let answer!: (message: unknown) => void;
    hass.connection.subscribeMessage = vi.fn(async (callback: (message: unknown) => void) => {
        answer = callback;
        return () => undefined;
    }) as never;
    const card = await mountCard(settings, hass);
    await card.fireMapLoad();
    await click(card, ".room-0-wrapper .room-outline");
    await click(card, ".map-actions-item.main");
    const showFloor = (id: number) =>
        card.updateHass(withState(card.hass, camera, { attributes: { ...attributes, map_id: id } }).hass);
    for (const id of reports) await showFloor(id);
    answer({ result: { rooms: ["0"] } });
    await settle(card.element);
    const run = loadActiveRoomRun(settings.entity);
    expect(run?.roomIds).toEqual(["0"]);
    await showFloor(1);
    expect(Boolean(card.shadowRoot.querySelector(".room-0-wrapper .room-order"))).toBe(initial === 1);
    if (initial === 1) expect(run?.mapId).toBe("map_id=1");
    await showFloor(2);
    expect(card.shadowRoot.querySelector(".room-0-wrapper .room-order")).toBeNull();
});

it("keeps a room picked after a mode round trip while preset controls load", async () => {
    useHarnessClock();
    const hass = withSecondCamera(fixtureHass(loadSyntheticFixture()));
    const answer = delayService(hass);
    const settings = twoFloors(roomMode("First"));
    const card = await mountCard(
        {
            ...settings,
            additional_presets: [{ ...settings.additional_presets![0], map_modes: [roomMode("A"), roomMode("B")] }],
        } as XiaomiVacuumMapCardConfig,
        hass,
    );
    await card.fireMapLoad();
    await click(card, ".room-0-wrapper .room-outline");
    await click(card, ".map-actions-item.main");
    let finish!: () => void;
    vi.spyOn(card.element, "_getIconsAndTiles").mockImplementation(
        () => new Promise(resolve => (finish = () => resolve([[], []]))),
    );
    await switchFloor(card, 1);
    setCurrentMode(card.element, 1);
    setCurrentMode(card.element, 0);
    await settle(card.element);
    await click(card, ".room-7-wrapper .room-outline");
    expectRooms(card, ["7"]);
    finish();
    await settle(card.element);
    answer();
    await settle(card.element);
    expectRooms(card, ["7"]);
});

it("keeps a selection on a new floor of the same camera", async () => {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    const settings = config({ map_modes: [roomMode("Rooms")] });
    const camera = settings.map_source.camera!;
    const attributes = hass.states[camera].attributes;
    attributes.map_id = 1;
    const answer = delayService(hass);
    const card = await mountCard(settings, hass);
    await card.fireMapLoad();
    await click(card, ".room-0-wrapper .room-outline");
    await click(card, ".map-actions-item.main");
    await card.updateHass(withState(hass, camera, { attributes: { ...attributes, map_id: 2 } }).hass);
    await click(card, ".room-1-wrapper .room-outline");
    expectRooms(card, ["1"]);
    answer();
    await settle(card.element);
    expectRooms(card, ["1"]);
});

it.each([false, true])(
    "does not bind a run to a floor first reported after leaving the camera (returned: %s)",
    async returned => {
        useHarnessClock();
        const hass = withSecondCamera(fixtureHass(loadSyntheticFixture()));
        const settings = twoFloors(
            roomMode("Rooms", {
                cleaning_order: true,
                service_call_schema: {
                    service: "test.run",
                    service_data: { rooms: "[[selection]]" },
                    evaluate_data_as_template: true,
                },
            }),
        );
        const camera = settings.map_source.camera!;
        let answer!: (message: unknown) => void;
        hass.connection.subscribeMessage = vi.fn(async (callback: (message: unknown) => void) => {
            answer = callback;
            return () => undefined;
        }) as never;
        const card = await mountCard(settings, hass);
        await card.fireMapLoad();
        await click(card, ".room-0-wrapper .room-outline");
        await click(card, ".map-actions-item.main");
        await switchFloor(card, 1);
        if (returned) await switchFloor(card, 0);
        await card.updateHass(
            withState(hass, camera, { attributes: { ...hass.states[camera].attributes, map_id: 3 } }).hass,
        );
        if (returned) await switchFloor(card, 1);
        saveActiveRoomRun(settings.entity, {
            entity: settings.entity,
            roomIds: ["2"],
            startedAt: Date.now(),
            seenActive: true,
        });
        answer({ result: { rooms: ["0"] } });
        await settle(card.element);
        expect(hass.callService).toHaveBeenCalledTimes(1);
        expect.soft(loadActiveRoomRun(settings.entity)?.roomIds).toEqual(["0"]);
        // Older tabs match every floor when mapId is absent. Only a non-camera map key excludes them.
        const storedMap = loadActiveRoomRun(settings.entity)?.map;
        expect(storedMap).toBeDefined();
        expect(storedMap).not.toBe(roomRunModeKey(["camera", camera]));
        expect.soft(getIconHass(card.element, settings, card.hass).states[settings.entity].state).toBe("cleaning");
        await switchFloor(card, 0);
        expect(card.shadowRoot.querySelector(".room-0-wrapper .room-order")).toBeNull();
    },
);

it("keeps configured script rooms when the camera changes floor during another run", async () => {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    const settings = config({
        map_modes: [
            roomMode("Rooms"),
            roomMode("Scripts", {
                room_source: "predefined",
                predefined_selections: [
                    {
                        id: "clean_table",
                        outline: [
                            [1, 1],
                            [2, 1],
                            [2, 2],
                            [1, 2],
                        ],
                    },
                ],
            }),
        ],
    });
    const camera = settings.map_source.camera!;
    const attributes = hass.states[camera].attributes;
    attributes.map_id = 1;
    const answer = delayService(hass);
    const card = await mountCard(settings, hass);
    await card.fireMapLoad();
    await click(card, ".room-0-wrapper .room-outline");
    await click(card, ".map-actions-item.main");
    setCurrentMode(card.element, 1);
    await settle(card.element);
    await click(card, ".room-clean_table-wrapper .room-outline");
    expectRooms(card, ["clean_table"]);
    await card.updateHass(withState(hass, camera, { attributes: { ...attributes, map_id: 2 } }).hass);
    answer();
    await settle(card.element);
    expectRooms(card, ["clean_table"]);
});
