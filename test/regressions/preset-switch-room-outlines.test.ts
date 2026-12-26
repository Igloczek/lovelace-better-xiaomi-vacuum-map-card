import { expect, it } from "vitest";

import { setPresetIndex } from "../../src/card/presets";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { RoomColorDetection } from "../../src/model/room-color-detector";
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

/** Outlines traced on the first camera's image, for a room id the second camera uses too. */
const FIRST_CAMERA_DETECTION: RoomColorDetection = {
    width: 9,
    height: 9,
    regions: [
        {
            id: "7",
            colorKey: 1,
            center: [4, 3],
            outline: [
                [1, 1],
                [7, 1],
                [7, 7],
            ],
        },
    ],
    roomIdByColor: new Map([[1, "7"]]),
    labels: new Int16Array(81),
    labelRoomIds: ["7"],
};

async function openSecondPreset(camera: string): Promise<{ outline?: string | null; detection?: RoomColorDetection }> {
    useHarnessClock();
    const map_modes = [roomMode("Rooms")];
    const card = await mountCard(
        config({
            preset_name: "First",
            map_modes,
            additional_presets: [{ ...config(), preset_name: "Second", map_source: { camera }, map_modes }],
        }),
        withSecondCamera(fixtureHass(loadSyntheticFixture())),
    );
    await card.fireMapLoad();
    card.element.roomColorDetection = FIRST_CAMERA_DETECTION;
    setPresetIndex(card.element, 1, true);
    await settle(card.element, 500);
    return {
        outline: card.shadowRoot.querySelector(".room-7-wrapper .room-outline")?.getAttribute("points"),
        detection: card.element.roomColorDetection,
    };
}

it("does not draw the previous camera's outlines on the new preset", async () => {
    const { outline } = await openSecondPreset(SECOND_CAMERA);
    expect(outline).toBe("10, 10 30, 10 30, 30 10, 30");
});

it("keeps the outlines when the preset shows the same camera, whose image does not load again", async () => {
    const { detection } = await openSecondPreset("camera.vacuum_map");
    expect(detection).toBe(FIRST_CAMERA_DETECTION);
});
