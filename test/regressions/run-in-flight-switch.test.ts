import { afterEach, expect, it, vi } from "vitest";

import { setPresetIndex } from "../../src/card/presets";
import { setCurrentMode } from "../../src/card/selection";
import { ACTIVE_ROOM_RUN_STORE_KEY } from "../../src/const";
import { loadActiveRoomRun } from "../../src/model/active-room-run";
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

afterEach(() => window.localStorage.removeItem(ACTIVE_ROOM_RUN_STORE_KEY));

it("keeps a selection made in another mode while the call is in flight", async () => {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    let answer!: () => void;
    vi.mocked(hass.callService).mockImplementation(
        () => new Promise<undefined>(resolve => (answer = () => resolve(undefined))),
    );
    const card = await mountCard(config({ map_modes: [roomMode("A"), roomMode("B")] }), hass);
    await card.fireMapLoad();
    await click(card, ".room-0-wrapper .room-outline");
    await click(card, ".map-actions-item.main");
    setCurrentMode(card.element, 1);
    await settle(card.element);
    await click(card, ".room-1-wrapper .room-outline");

    answer();
    await settle(card.element);
    expect(selectedRooms(card)).toEqual(["1"]);
});

it("records the run on the map it was started from when the preset changes during the template render", async () => {
    useHarnessClock();
    const runMap = async (switchPreset: boolean): Promise<string | undefined> => {
        const hass = withSecondCamera(fixtureHass(loadSyntheticFixture()));
        let answer!: (message: unknown) => void;
        hass.connection.subscribeMessage = vi.fn(async (callback: (message: unknown) => void) => {
            answer = callback;
            return () => undefined;
        }) as never;
        const mode = roomMode("Templated", {
            service_call_schema: {
                service: "test.run",
                service_data: { rooms: "[[selection]]" },
                evaluate_data_as_template: true,
            },
        });
        const card = await mountCard(
            config({
                preset_name: "First",
                map_modes: [mode],
                additional_presets: [
                    { ...config(), preset_name: "Second", map_source: { camera: SECOND_CAMERA }, map_modes: [mode] },
                ],
            }),
            hass,
        );
        await card.fireMapLoad();
        await click(card, ".room-0-wrapper .room-outline");
        await click(card, ".map-actions-item.main");
        if (switchPreset) setPresetIndex(card.element, 1, true);
        await settle(card.element);
        answer({ result: { rooms: ["0"] } });
        await settle(card.element);
        const run = loadActiveRoomRun(card.element.config!.entity);
        window.localStorage.removeItem(ACTIVE_ROOM_RUN_STORE_KEY);
        await card.cleanup();
        return run?.map;
    };
    const expected = await runMap(false);
    expect(expected).toBeDefined();
    expect(await runMap(true)).toBe(expected);
});
