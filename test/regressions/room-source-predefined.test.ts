import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { HassEntity } from "home-assistant-js-websocket";
import { PNG } from "pngjs";
import { afterEach, describe, expect, it, vi } from "vitest";

import { getRoomsConfig, handleRoomColorClick } from "../../src/card/rooms";
import { validateConfig } from "../../src/config-validators";
import { MapMode } from "../../src/model/map_mode/map-mode";
import { RoomColorDetector } from "../../src/model/room-color-detector";
import type { MapModeConfig, RoomConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle, MockHass } from "../harness";
import {
    fixtureConfig,
    fixtureStates,
    loadSyntheticFixture,
    mockHass,
    mountCard,
    mountPage,
    settle,
    useHarnessClock,
} from "../harness";

/**
 * ROOM modes whose ids are not the camera's segments (`room_source: predefined`).
 *
 * rand256/ValetudoRE's `vacuum_clean_zone_predefined` sends the names of zones saved in Valetudo RE,
 * and `vacuum_goto_predefined` the names of saved spots; a custom ROOM mode may send script or scene
 * names. Every ROOM mode that did not clean Home Assistant areas was treated as a segment mode: next to
 * a camera that publishes `rooms` it offered the camera's rooms (whose segment ids the zone command
 * would get as zone ids) and marked every configured zone stale, so none of them could be sent.
 *
 * The suite missed it because every ROOM test with camera metadata configured segment ids or area
 * ids: no test had a ROOM mode whose ids are its own next to a camera that publishes rooms. These
 * run the ValetudoRE templates and a script mode on the apartment camera.
 */

const APARTMENT = join(__dirname, "..", "fixtures", "apartment");
const CAMERA = JSON.parse(readFileSync(join(APARTMENT, "camera.json"), "utf8")) as HassEntity;
const png = PNG.sync.read(readFileSync(join(APARTMENT, "map.png")));
const MAP = { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };
const CAMERA_ROOM_IDS = Object.keys(CAMERA.attributes.rooms as Record<string, unknown>);
const PLATFORM = "rand256/ValetudoRE";
const SALON = "11";

/** A zone or spot saved in Valetudo RE, drawn by its icon and a small outline on the apartment map. */
function saved(id: string, x: number, y: number): RoomConfig {
    return {
        id,
        icon: { name: "mdi:sofa", x, y },
        label: { text: id, x, y },
        outline: [
            [x - 0.4, y - 0.4],
            [x + 0.4, y - 0.4],
            [x + 0.4, y + 0.4],
            [x - 0.4, y + 0.4],
        ],
    };
}

const ZONES = [saved("Sofa", 3, 5), saved("Table", 6, 5)];
const SPOTS = [saved("Door", 2, 3), saved("Dock", 7, 3)];

const SCRIPT_MODE: MapModeConfig = {
    name: "Scripts",
    icon: "mdi:script",
    selection_type: "ROOM",
    service_call_schema: { service: "script.turn_on", service_data: { entity_id: "script.[[selection_unwrapped]]" } },
    predefined_selections: [saved("clean_sofa", 3, 5), saved("clean_table", 6, 5)],
};

function cardConfig(modes: MapModeConfig[]): XiaomiVacuumMapCardConfig {
    return {
        ...fixtureConfig(loadSyntheticFixture()),
        vacuum_platform: PLATFORM,
        internal_variables: { topic: "valetudo/rockrobo" },
        map_source: { camera: CAMERA.entity_id },
        map_modes: modes,
        tiles: [],
        icons: [],
        persist_map_view: false,
    } as XiaomiVacuumMapCardConfig;
}

function hass(): MockHass {
    const bundle = loadSyntheticFixture();
    return mockHass({
        states: { ...fixtureStates(bundle), [CAMERA.entity_id]: CAMERA },
        entities: bundle.registry as never,
    });
}

const mounted: CardHandle[] = [];

/** Mounts the card on the apartment camera, its rooms traced from the fixture PNG. */
async function mount(modes: MapModeConfig[], h: MockHass = hass()): Promise<CardHandle> {
    useHarnessClock();
    vi.spyOn(RoomColorDetector, "detect").mockImplementation((_image, rooms, converter) =>
        RoomColorDetector.detectFromImageData(MAP, rooms, converter),
    );
    const card = await mountCard(cardConfig(modes), h);
    mounted.push(card);
    await card.fireMapLoad({ width: MAP.width, height: MAP.height });
    await settle(card.element);
    return card;
}

afterEach(async () => {
    for (const card of mounted.splice(0)) await card.cleanup();
    vi.restoreAllMocks();
});

function offeredIds(card: CardHandle): string[] {
    return card.element.selectableRooms.map(room => String(room.toVacuum()));
}

function warningText(card: CardHandle): string | undefined {
    return card.shadowRoot.querySelector(".room-config-warning")?.textContent?.trim() || undefined;
}

function staleIds(card: CardHandle): string[] {
    return card.element.selectableRooms.filter(room => room.stale).map(room => String(room.toVacuum()));
}

async function select(card: CardHandle, ids: string[]): Promise<void> {
    for (const id of ids) {
        const room = card.element.selectableRooms.find(candidate => String(candidate.toVacuum()) === id);
        if (!room) throw new Error(`${id} is not offered`);
        await room.click();
    }
    await settle(card.element);
}

function selection(card: CardHandle): unknown[] {
    return card.element._getSelection(card.element._getCurrentMode()).selection;
}

async function run(card: CardHandle): Promise<void> {
    const button = card.shadowRoot.querySelector(".map-actions-item.main");
    if (!button) throw new Error("the card has no run button");
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await settle(card.element, 400);
}

describe("ROOM modes whose ids are not camera segments (room_source: predefined)", () => {
    it("offers only the saved zones of ValetudoRE's zone mode, none of them stale, next to a camera with rooms", async () => {
        const card = await mount([{ template: "vacuum_clean_zone_predefined", predefined_selections: ZONES }]);

        expect(offeredIds(card)).toEqual(["Sofa", "Table"]);
        for (const id of CAMERA_ROOM_IDS) expect(card.shadowRoot.querySelector(`.room-${id}-wrapper`)).toBeNull();
        expect(staleIds(card)).toEqual([]);
        expect(warningText(card)).toBeUndefined();

        await select(card, ["Sofa", "Table"]);
        expect(selection(card)).toEqual(["Sofa", "Table"]);
    });

    it("sends a saved go-to spot by its name", async () => {
        const h = hass();
        const card = await mount([{ template: "vacuum_goto_predefined", predefined_selections: SPOTS }], h);

        expect(offeredIds(card)).toEqual(["Door", "Dock"]);
        expect(warningText(card)).toBeUndefined();
        await select(card, ["Dock"]);
        await run(card);

        const calls = vi.mocked(h.callService).mock.calls;
        expect(calls.length).toBeGreaterThan(0);
        const [domain, service, data] = calls[calls.length - 1];
        expect(`${domain}.${service}`).toBe("mqtt.publish");
        expect(JSON.parse((data as { payload: string }).payload)).toEqual({ command: "go_to", spot_id: "Dock" });
    });

    it("leaves a tap on a traced camera room alone", async () => {
        const card = await mount([{ template: "vacuum_clean_zone_predefined", predefined_selections: ZONES }]);
        expect(card.element.roomColorDetection?.regions.some(region => region.id === SALON)).toBe(true);
        const salon = card.element.roomColorDetection!.regions.find(region => region.id === SALON)!;
        card.element.realScale = 1;
        vi.spyOn(card.element, "_getMousePosition").mockReturnValue({
            x: salon.center[0] + 0.5,
            y: salon.center[1] + 0.5,
        } as never);
        handleRoomColorClick(card.element, new MouseEvent("click"));
        await settle(card.element);
        expect(card.element.selectedRooms).toEqual([]);
    });

    it("keeps a custom script mode's own ids with room_source: predefined", async () => {
        const h = hass();
        const card = await mount([{ ...SCRIPT_MODE, room_source: "predefined" }], h);

        expect(offeredIds(card)).toEqual(["clean_sofa", "clean_table"]);
        expect(warningText(card)).toBeUndefined();
        await select(card, ["clean_table"]);
        await run(card);
        const calls = vi.mocked(h.callService).mock.calls;
        const [domain, service, data] = calls[calls.length - 1];
        expect(`${domain}.${service}`).toBe("script.turn_on");
        expect(data).toMatchObject({ entity_id: "script.clean_table" });
    });

    it("keeps today's segment behaviour without room_source", async () => {
        const card = await mount([SCRIPT_MODE]);
        // The camera's rooms are offered and the configured script names are stale, as before.
        for (const id of CAMERA_ROOM_IDS) expect(offeredIds(card)).toContain(id);
        expect(staleIds(card)).toEqual(["clean_sofa", "clean_table"]);
    });

    it("lets room_source: camera turn a template's predefined ids back into segments", async () => {
        const card = await mount([
            { template: "vacuum_clean_zone_predefined", room_source: "camera", predefined_selections: ZONES },
        ]);
        for (const id of CAMERA_ROOM_IDS) expect(offeredIds(card)).toContain(id);
        expect(staleIds(card)).toEqual(["Sofa", "Table"]);
    });

    it("keeps room_source when the template's call is replaced and in an exported config", () => {
        const replaced = new MapMode(
            PLATFORM,
            {
                template: "vacuum_clean_zone_predefined",
                service_call_schema: { service: "script.turn_on", service_data: { zones: "[[selection]]" } },
            },
            "en",
        );
        expect(replaced.roomSource).toBe("predefined");

        const exported = new MapMode(PLATFORM, { template: "vacuum_goto_predefined" }, "en").toMapModeConfig();
        expect(exported.room_source).toBe("predefined");
        expect(new MapMode(PLATFORM, exported, "en").roomSource).toBe("predefined");

        // A segment mode exports no room_source, and a non-ROOM mode never carries one.
        expect(new MapMode(PLATFORM, { template: "vacuum_clean_segment" }, "en").toMapModeConfig()).not.toHaveProperty(
            "room_source",
        );
        expect(
            new MapMode(PLATFORM, { template: "vacuum_goto", room_source: "predefined" }, "en").toMapModeConfig(),
        ).not.toHaveProperty("room_source");
    });

    it("rejects an unknown room_source value", () => {
        const errors = validateConfig(cardConfig([{ ...SCRIPT_MODE, room_source: "segments" as never }]));
        expect(errors).toEqual(["Invalid room_source: segments (use camera or predefined)"]);
        expect(validateConfig(cardConfig([{ ...SCRIPT_MODE, room_source: "predefined" }]))).toEqual([]);
    });
});

describe("the editor's generated rooms never replace a predefined mode's ids", () => {
    it("reports no ROOM mode to the editor when only predefined modes exist", async () => {
        const card = await mount([
            { template: "vacuum_clean_zone_predefined", predefined_selections: ZONES },
            { template: "vacuum_goto_predefined", predefined_selections: SPOTS },
        ]);
        expect(getRoomsConfig(card.element)?.modeIndex).toBe(-1);
    });

    it("reports the segment mode, not a predefined mode listed after it", async () => {
        const card = await mount([
            { template: "vacuum_clean_segment" },
            { template: "vacuum_clean_zone_predefined", predefined_selections: ZONES },
            { template: "vacuum_goto_predefined", predefined_selections: SPOTS },
        ]);
        expect(getRoomsConfig(card.element)?.modeIndex).toBe(0);
    });

    it("adds a segment mode instead of overwriting the saved spots", async () => {
        useHarnessClock();
        vi.spyOn(RoomColorDetector, "detect").mockReturnValue(undefined);
        const config = cardConfig([
            { template: "vacuum_clean_zone_predefined", predefined_selections: ZONES },
            { template: "vacuum_goto_predefined", predefined_selections: SPOTS },
        ]);
        // The platform's room template (`vacuum_clean_segment`) is not in the list, so the editor
        // falls back to the mode index the card reports.
        const page = await mountPage([
            { kind: "card", config, hass: hass(), inEditorPreview: true },
            { kind: "editor", config, hass: hass() },
        ]);
        const [editor] = page.editors;
        const changes: XiaomiVacuumMapCardConfig[] = [];
        editor.element.addEventListener("config-changed", event => {
            changes.push((event as CustomEvent<{ config: XiaomiVacuumMapCardConfig }>).detail.config);
        });
        const button =
            editor.shadowRoot.querySelector('ha-button[data-control="rooms-config"]') ??
            Array.from(editor.shadowRoot.querySelectorAll("ha-button")).find(candidate =>
                (candidate.textContent ?? "").includes("Generate rooms config"),
            );
        (button as HTMLElement).click();
        await settle(editor.element);

        const modes = changes[changes.length - 1]?.map_modes ?? [];
        expect(modes[0]).toMatchObject({ template: "vacuum_clean_zone_predefined", predefined_selections: ZONES });
        expect(modes[1]).toMatchObject({ template: "vacuum_goto_predefined", predefined_selections: SPOTS });
    });
});
