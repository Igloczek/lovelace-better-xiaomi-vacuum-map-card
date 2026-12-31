import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HassEntity } from "home-assistant-js-websocket";

import { validateConfig } from "../../src/config-validators";
import { PlatformGenerator } from "../../src/model/generators/platform-generator";
import { MapMode } from "../../src/model/map_mode/map-mode";
import { SelectionType } from "../../src/model/map_mode/selection-type";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import {
    cameraEntity,
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mockHass,
    mountCard,
    settle,
    withState,
    syntheticCalibrationPoints,
    type MockEntityRegistryEntry,
    type MockHass,
    useHarnessClock,
} from "../harness";

// Mount on the harness clock: the mount helpers then advance fake timers instead of sleeping.
beforeEach(() => {
    useHarnessClock();
});

/**
 * Every platform template, driven the way a user meets it: a config with only `entity`,
 * `vacuum_platform`, a camera and calibration, and the entities the template expects, shaped like
 * a real integration publishes them (string room ids from the camera, registry unique ids with a
 * device prefix and suffix, select entities with `options`).
 */

const VACUUM = "vacuum.robot";
const CAMERA = "image.robot_map";
const DEVICE = "device-robot";
const SETUP_PLATFORMS = [PlatformGenerator.SETUP_INTEGER_PLATFORM, PlatformGenerator.SETUP_DECIMAL_PLATFORM];

interface PlatformTemplateJson {
    tiles?: {
        from_sensors?: { tile_id?: string; unique_id_regex: string; relative_to_vacuum?: boolean }[];
        from_attributes?: { tile_id?: string; attribute: string }[];
    };
    icons?: { unique_id_regex?: string; available_values_attribute?: string; icon_mapping?: Record<string, string> }[];
}

/** Entities on the same device that no template binds (their unique ids match no template regex). */
const UNRELATED_ENTITIES: [string, string][] = [
    ["sensor.robot_wifi_signal", "zq9zq9_wifi_rssi_unbound"],
    ["switch.robot_child_lock", "zq9zq9_child_lock_unbound"],
    ["button.robot_locate", "zq9zq9_locate_unbound"],
];

function state(entityId: string, value: string, attributes: Record<string, unknown> = {}): HassEntity {
    return {
        entity_id: entityId,
        state: value,
        attributes: { friendly_name: entityId.split(".")[1].replace(/_/g, " "), ...attributes },
        last_changed: "2026-11-01T10:00:00.000Z",
        last_updated: "2026-11-01T10:00:00.000Z",
        context: { id: `ctx-${entityId}`, parent_id: null, user_id: null },
    } as HassEntity;
}

function registry(entityId: string, uniqueId: string, platform = "integration"): MockEntityRegistryEntry {
    return {
        entity_id: entityId,
        unique_id: uniqueId,
        device_id: DEVICE,
        platform,
        disabled_by: null,
        hidden_by: null,
    } as MockEntityRegistryEntry;
}

/**
 * A unique id a real integration would publish for `regex`: the pattern inside an id, or at its
 * start or end when the pattern is anchored there. Look-arounds and optional groups add nothing.
 */
function uniqueIdFor(regex: string): string {
    const literal = regex
        .replace(/\(\?[!=][^)]*\)/g, "")
        .replace(/\([^)]*\)\?/g, "")
        .replace(/[\^$]/g, "");
    const prefix = regex.startsWith("^") ? "" : "a1b2c3_";
    const suffix = regex.endsWith("$") ? "" : "_x9";
    return `${prefix}${literal}${suffix}`.replace(/__+/g, "_");
}

function templateJson(platform: string): PlatformTemplateJson {
    // Read back through the generator so the test covers exactly what the card loads.
    return {
        tiles: {
            from_sensors: PlatformGenerator.getTilesFromSensorsTemplates(platform),
            from_attributes: PlatformGenerator.getTilesFromAttributesTemplates(platform),
        },
        icons: PlatformGenerator.getIconsTemplates(platform) as PlatformTemplateJson["icons"],
    };
}

interface PlatformWorld {
    hass: MockHass;
    config: XiaomiVacuumMapCardConfig;
}

function platformWorld(
    platform: string,
    sensorState: (index: number) => [string, Record<string, unknown>],
): PlatformWorld {
    const template = templateJson(platform);
    const vacuumAttributes: Record<string, unknown> = {
        status: "Charging",
        battery_level: 87,
        fan_speed: "Standard",
        fan_speed_list: ["Silent", "Standard", "Turbo"],
        supported_features: 16383,
    };
    for (const tile of template.tiles?.from_attributes ?? []) {
        vacuumAttributes[tile.attribute] = 12;
    }
    const states: Record<string, HassEntity> = {
        [VACUUM]: state(VACUUM, "docked", vacuumAttributes),
        [CAMERA]: cameraEntity({
            entity_id: CAMERA,
            calibration_points: syntheticCalibrationPoints(),
            rooms: {
                "13": { x0: 200, y0: 200, x1: 800, y1: 700, name: "Kitchen" } as never,
                "14": { x0: 1000, y0: 200, x1: 1700, y1: 700 } as never,
            },
        }),
    };
    const entries: MockEntityRegistryEntry[] = [registry(VACUUM, "a1b2c3"), registry(CAMERA, "a1b2c3_map")];
    // A real device has more entities than any template binds: a template icon or tile that matches
    // "any entity" is then dropped, as on a user's device, instead of passing on a tidy one.
    for (const [entityId, uniqueId] of UNRELATED_ENTITIES) {
        states[entityId] = state(entityId, "on");
        entries.push(registry(entityId, uniqueId));
    }
    (template.tiles?.from_sensors ?? []).forEach((tile, index) => {
        const entityId = `sensor.robot_${tile.tile_id}_${index}`;
        const [value, attributes] = sensorState(index);
        states[entityId] = state(entityId, value, attributes);
        const key = uniqueIdFor(tile.unique_id_regex);
        entries.push(registry(entityId, tile.relative_to_vacuum ? `a1b2c3_${key}` : key));
    });
    (template.icons ?? [])
        .filter(icon => icon.unique_id_regex)
        .forEach((icon, index) => {
            const entityId = `select.robot_menu_${index}`;
            const options = Object.keys(icon.icon_mapping ?? { low: "", high: "" });
            states[entityId] = state(entityId, options[0], { [icon.available_values_attribute ?? "options"]: options });
            entries.push(registry(entityId, uniqueIdFor(icon.unique_id_regex as string)));
        });
    const hass = mockHass({ states, entities: entries });
    const config: XiaomiVacuumMapCardConfig = {
        type: "custom:better-xiaomi-vacuum-map-card",
        entity: VACUUM,
        vacuum_platform: platform,
        map_source: { camera: CAMERA },
        calibration_source: { camera: true },
    };
    return { hass, config };
}

const PLATFORMS = PlatformGenerator.getPlatforms();

describe("platform templates", () => {
    it.each(PLATFORMS)("%s: every default and named mode resolves to a usable mode", platform => {
        for (const config of PlatformGenerator.generateDefaultModes(platform)) {
            expect(PlatformGenerator.isValidModeTemplate(platform, config.template)).toBe(true);
        }
        const roomsTemplate = PlatformGenerator.getRoomsTemplate(platform);
        if (roomsTemplate !== undefined) {
            const mode = new MapMode(platform, { template: roomsTemplate }, "en");
            expect(mode.name).not.toBe("Invalid mode");
            expect(JSON.stringify(mode.toMapModeConfig().service_call_schema)).toMatch(/"service":"\w+\.\w+"/);
        }
    });

    it.each(PLATFORMS)("%s: tile ids are unique within the template", platform => {
        const template = templateJson(platform);
        // A repeated tile id silently drops the later tile: the generator keeps the first.
        const ids = [
            ...(template.tiles?.from_sensors ?? []).map(t => t.tile_id),
            ...(template.tiles?.from_attributes ?? []).map(t => t.tile_id),
        ].filter(Boolean);
        const sensorIds = (template.tiles?.from_sensors ?? []).map(t => t.tile_id);
        const attributeIds = (template.tiles?.from_attributes ?? []).map(t => t.tile_id);
        expect(new Set(sensorIds).size).toBe(sensorIds.length);
        expect(new Set(attributeIds).size).toBe(attributeIds.length);
        expect(ids.every(id => typeof id === "string")).toBe(true);
    });

    it.each(PLATFORMS)("%s: the minimal config validates", platform => {
        expect(validateConfig(platformWorld(platform, () => ["5", {}]).config)).toEqual([]);
    });
});

describe("the shared device fixture", () => {
    it.each([
        ["Roborock", "cleaning_count"],
        ["johnnyh1975/ha_roomba_plus", "current_room"],
    ])("%s binds its sensor tile by the template's ID convention", async (platform, tileId) => {
        const { hass, config } = platformWorld(platform, () => ["42", {}]);
        const card = await mountCard(config, hass);
        await settle(card.element, 200);
        const tile = card.shadowRoot.querySelector(`better-xvmc-tile[data-tile-id="${tileId}"]`);
        expect(tile?.getAttribute("data-entity")).toContain(`sensor.robot_${tileId}_`);
        await card.cleanup();
    });

    it("its unrelated entities match no template's entity pattern", () => {
        for (const platform of PLATFORMS) {
            const template = templateJson(platform);
            const regexes = [
                ...(template.tiles?.from_sensors ?? []).map(t => t.unique_id_regex),
                ...(template.icons ?? []).flatMap(i => (i.unique_id_regex ? [i.unique_id_regex] : [])),
            ];
            for (const [, uniqueId] of UNRELATED_ENTITIES)
                for (const regex of regexes) expect(uniqueId.match(regex), `${platform}: ${regex}`).toBeNull();
        }
    });
});

describe("Roomba+ tiles", () => {
    const PLATFORM = "johnnyh1975/ha_roomba_plus";
    const ID = "roomba_plus_0123456789ABCDEF";

    /** Entities as Roomba+ registers them, its look-alikes included. */
    async function mountRobot(
        sensors: Record<string, string>,
        vacuum: Record<string, unknown> = {},
        id = ID,
        extra: [string, string][] = [],
        overrides: Partial<XiaomiVacuumMapCardConfig> = {},
    ) {
        const { hass, config } = platformWorld(PLATFORM, () => ["5", {}]);
        const states: Record<string, HassEntity> = {
            [VACUUM]: state(VACUUM, "cleaning", { status: "Cleaning", ...vacuum }),
            [CAMERA]: hass.states[CAMERA],
        };
        const entities = [registry(VACUUM, id), registry(CAMERA, `${id}_rooms_map`)];
        for (const [entityId, uniqueId] of extra) {
            states[entityId] = state(entityId, "12");
            entities.push(registry(entityId, uniqueId));
        }
        for (const [key, value] of Object.entries(sensors)) {
            const entityId = `sensor.robot_${key}`;
            states[entityId] = state(entityId, value, key === "battery" ? { unit_of_measurement: "%" } : {});
            entities.push(registry(entityId, `${id}_${key}`));
        }
        const card = await mountCard({ ...config, ...overrides }, mockHass({ states, entities }));
        await settle(card.element, 200);
        const shown = () =>
            Object.fromEntries(
                [...card.shadowRoot.querySelectorAll("better-xvmc-tile")].map(t => [
                    t.getAttribute("data-tile-id"),
                    t.querySelector(".tile-value")?.textContent?.trim(),
                ]),
            );
        return { card, shown };
    }

    async function tiles(...args: Parameters<typeof mountRobot>) {
        const { card, shown } = await mountRobot(...args);
        const values = shown();
        await card.cleanup();
        return values;
    }

    it.each([ID, "roomba_plus_A_B", "roomba_plus_A.3+"])("binds only the selected robot %s", async id => {
        const other = id.replace(/.$/, "Z");
        const shown = await tiles(
            { battery: "81", current_room: "Kitchen", mission_progress: "40" },
            { fan_speed: "standard" },
            id,
            [
                ["sensor.other_battery", `${other}_battery`],
                ["sensor.other_room", `${other}_current_room`],
                ["sensor.other_progress", `${other}_mission_progress`],
                ["sensor.longer_id", `${id}_x_battery`],
                ["button.reset", `${id}_battery`],
            ],
        );
        expect(shown).toEqual({
            status: "Cleaning",
            fan_speed: "Standard",
            battery_level: expect.stringMatching(/^81\s?%$/),
            current_room: "Kitchen",
            mission_progress: expect.stringMatching(/^40\s?%$/),
        });
    });

    it("omits a missing battery despite look-alikes and a matching non-sensor", async () => {
        const other = ID.replace(/.$/, "Z");
        expect(
            await tiles(
                { battery_cycles: "212", prime_part_battery: "64", reset_battery: "unknown" },
                { bin_present: false },
                ID,
                [
                    ["button.reset", `${ID}_battery`],
                    ["sensor.other_battery", `${other}_battery`],
                ],
            ),
        ).toEqual({ status: "Cleaning", bin_present: "No" });
    });

    it("keeps common and bin tiles without a vacuum registry identity", async () => {
        expect(
            await tiles({ battery: "81" }, { bin_full: true }, "", [["sensor.other_battery", `${ID}_battery`]]),
        ).toEqual({ status: "Cleaning", bin_full: "Yes" });
    });

    it("keeps registry matching internal to the generator", async () => {
        const { card } = await mountRobot({ battery: "81" });
        const battery = card.element._getCurrentPreset()?.tiles?.find(tile => tile.tile_id === "battery_level");
        expect(battery?.entity).toBe("sensor.robot_battery");
        expect(battery).not.toHaveProperty("relative_to_vacuum");
        await card.cleanup();
    });

    it("preserves common battery precedence and user overrides", async () => {
        expect((await tiles({ battery: "81" }, { battery_level: 92 })).battery_level).toMatch(/^92\s?%$/);
        const overrides = {
            append_tiles: true,
            tiles: [{ tile_id: "battery_level", replace_config: true, remove: true }],
        };
        expect(await tiles({ battery: "81", current_room: "Hall" }, {}, ID, [], overrides)).toEqual({
            status: "Cleaning",
            current_room: "Hall",
        });
    });

    it.each(["unknown", "unavailable"])("hides and restores each live reading independently when %s", async value => {
        const { card, shown } = await mountRobot({ current_room: "Kitchen", mission_progress: "25" });
        const update = async (key: string, next: string) =>
            card.updateHass(withState(card.hass, `sensor.robot_${key}`, { state: next }).hass);
        await update("current_room", value);
        expect(shown()).toEqual({ status: "Cleaning", mission_progress: expect.stringMatching(/^25\s?%$/) });
        await update("current_room", "Hall");
        expect(shown().current_room).toBe("Hall");
        await update("mission_progress", value);
        expect(shown()).toEqual({ status: "Cleaning", current_room: "Hall" });
        await update("mission_progress", "0");
        expect(shown()).toEqual({
            status: "Cleaning",
            current_room: "Hall",
            mission_progress: expect.stringMatching(/^0\s?%$/),
        });
        await card.cleanup();
    });

    it("shows battery, room, progress and bin, and none of the sensors with a similar id", async () => {
        const shown = await tiles(
            {
                battery: "81",
                battery_cycles: "212",
                prime_part_battery: "64",
                reset_battery: "unknown",
                current_room: "Kitchen",
                mission_progress: "40",
            },
            { bin_full: false, bin_present: true },
        );
        expect(shown).toEqual({
            status: "Cleaning",
            battery_level: expect.stringMatching(/^81\s?%$/),
            current_room: "Kitchen",
            mission_progress: expect.stringMatching(/^40\s?%$/),
            bin_full: "No",
            bin_present: "Yes",
        });
    });

    it.each(["unknown", "unavailable"])("hides room and progress while they are %s", async value => {
        const shown = await tiles({ battery: "100", current_room: value, mission_progress: value });
        expect(Object.keys(shown).sort()).toEqual(["battery_level", "status"]);
    });
});

describe("MyNeato cleaning mode menu", () => {
    const PLATFORM = "BenjaminPaap/home-assistant-myneato";
    const MODE_MENU = '.dropdown-menu-button-button[data-menu-id="mode_selector"]';

    it("offers Eco, Turbo and Max on a device with several entities, and the choice reaches the call", async () => {
        const { hass, config } = platformWorld(PLATFORM, () => ["5", {}]);
        const card = await mountCard(
            {
                ...config,
                map_modes: [
                    {
                        template: "vacuum_clean_segment",
                        predefined_selections: [
                            {
                                id: "Kitchen",
                                outline: [
                                    [0, 0],
                                    [1, 0],
                                    [1, 1],
                                ],
                            },
                        ],
                    },
                ] as never,
            },
            hass,
        );
        await settle(card.element, 200);
        expect(card.shadowRoot.querySelector(MODE_MENU)).not.toBeNull();
        const menu = card.shadowRoot.querySelector(MODE_MENU)?.closest("better-xvmc-dropdown-menu") as unknown as {
            setValue: (i: number) => void;
        };
        const entries = [...(menu as unknown as Element).querySelectorAll(".dropdown-list-item")].map(e =>
            e.textContent?.trim(),
        );
        expect(entries).toEqual(["Eco", "Turbo", "Max"]);
        expect((card.element.internalVariables as Record<string, unknown>).mode).toBe("eco");

        menu.setValue(1);
        await settle(card.element, 200);
        expect((card.element.internalVariables as Record<string, unknown>).mode).toBe("turbo");
        const mode = card.element.modes[0];
        const call = mode.serviceCallSchema.apply(VACUUM, ["Kitchen"], 1, {
            ...mode.variables,
            ...card.element.internalVariables,
        });
        expect(`${call.domain}.${call.service}`).toBe("myneato.custom_cleaning");
        expect(call.serviceData).toMatchObject({ mode: "turbo", zone: "Kitchen", entity_id: VACUUM });
        await card.cleanup();
    });

    it("hides with the documented icon_ids and keeps the other generated icons", async () => {
        const { hass, config } = platformWorld(PLATFORM, () => ["5", {}]);
        const remove = ["eco", "turbo", "max"].map(m => ({
            icon_id: `mode_selector_${m}`,
            replace_config: true,
            remove: true,
        }));
        const card = await mountCard({ ...config, append_icons: true, icons: remove as never }, hass);
        await settle(card.element, 200);
        expect(card.shadowRoot.querySelector(MODE_MENU)).toBeNull();
        expect(card.shadowRoot.querySelector('.dropdown-menu-button-button[data-menu-id="fan_speed"]')).not.toBeNull();
        await card.cleanup();
    });
});

describe("platform defaults mounted with real-shaped entities", () => {
    let errors: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
        errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    });
    afterEach(() => {
        errors.mockRestore();
    });

    it.each(PLATFORMS)("%s: renders modes and tiles without errors", async platform => {
        const { hass, config } = platformWorld(platform, () => ["3600", { unit_of_measurement: "s" }]);
        const card = await mountCard(config, hass);
        await settle(card.element, 200);
        expect(errors).not.toHaveBeenCalled();
        const root = card.shadowRoot;
        expect(root.querySelector("hui-error-card, hui-warning")).toBeNull();
        // Every platform must offer at least one way to clean from the map out of the box.
        if (!SETUP_PLATFORMS.includes(platform)) {
            expect(root.querySelector(".map-wrapper, #map-zoomer-content")).not.toBeNull();
        }
        const tiles = [...root.querySelectorAll("better-xvmc-tile")].map(t => ({
            label: t.querySelector(".tile-title")?.textContent?.trim() ?? "",
            value: t.querySelector(".tile-value")?.textContent?.trim() ?? "",
        }));
        for (const tile of tiles) {
            expect(tile.label).not.toMatch(/undefined|null|^$/);
            expect(tile.value).not.toMatch(/undefined|NaN/);
        }
        await card.cleanup();
    });

    it.each(PLATFORMS)("%s: unavailable sensors show a state, not a unit on a word", async platform => {
        const { hass, config } = platformWorld(platform, () => ["unavailable", { unit_of_measurement: "h" }]);
        const card = await mountCard(config, hass);
        await settle(card.element, 200);
        expect(errors).not.toHaveBeenCalled();
        const values = [...card.shadowRoot.querySelectorAll("better-xvmc-tile .tile-value")].map(
            v => v.textContent?.trim() ?? "",
        );
        for (const value of values) {
            expect(value).not.toMatch(/unavailable ?(h|min|m²|%|x)$/);
            expect(value).not.toMatch(/NaN|undefined/);
        }
        await card.cleanup();
    });
});

describe("default modes follow the camera's room metadata", () => {
    const ROOM_PLATFORMS = PLATFORMS.filter(
        p => !SETUP_PLATFORMS.includes(p) && PlatformGenerator.getRoomsTemplate(p) !== undefined,
    );

    // Room templates that need hand-written configuration to send a working call. Offering them by
    // default would put a Rooms mode on the map that sends a broken service call.
    const NEEDS_CONFIGURATION = [
        "al-one/hass-xiaomi-miot", // no service data: configured per model
        "Hypfer/Valetudo", // [[topic]]
        "rand256/ValetudoRE", // [[topic]]
        "Roomba", // [[pmap_id]] and per-room [[variables]]
        // These select rooms by name (a Neato boundary name, a Wyze room name); camera ids such
        // as "13" are not names, so the call would be complete but wrong.
        "Neato",
        "BenjaminPaap/home-assistant-myneato",
        "romedtino/simple-wyze-vac",
    ];

    it.each(ROOM_PLATFORMS)("%s: a camera with rooms gives a working room mode without map_modes", async platform => {
        const { hass, config } = platformWorld(platform, () => ["5", {}]);
        const card = await mountCard(config, hass);
        await settle(card.element, 200);
        const roomModes = card.element.modes.filter(m => m.selectionType === SelectionType.ROOM);
        if (NEEDS_CONFIGURATION.includes(platform)) {
            expect(roomModes).toHaveLength(0);
        } else {
            expect(roomModes.length).toBeGreaterThanOrEqual(1);
            // The call carries the camera's string ids and no unfilled placeholder.
            const call = roomModes[0].serviceCallSchema.apply(VACUUM, ["13", "14"], 1, {
                ...roomModes[0].variables,
                ...card.element.internalVariables,
            });
            expect(JSON.stringify(call)).not.toMatch(/\[\[[a-z_]+\]\]/);
            expect(JSON.stringify(call)).toContain("13");
        }
        await card.cleanup();
    });

    it.each(ROOM_PLATFORMS)("%s: a camera without rooms keeps the template defaults", async platform => {
        const world = platformWorld(platform, () => ["5", {}]);
        const camera = world.hass.states[CAMERA];
        const attributes = { ...camera.attributes };
        delete attributes.rooms;
        const hass = mockHass({
            states: { ...world.hass.states, [CAMERA]: { ...camera, attributes } as HassEntity },
            entities: Object.values(world.hass.entities) as MockEntityRegistryEntry[],
        });
        const card = await mountCard(world.config, hass);
        await settle(card.element, 200);
        expect(card.element.modes.map(m => m.config.template)).toEqual(
            PlatformGenerator.generateDefaultModes(platform).map(m => m.template),
        );
        await card.cleanup();
    });

    it("configured map_modes are never changed", async () => {
        const { hass, config } = platformWorld("Xiaomi Miio", () => ["5", {}]);
        const card = await mountCard({ ...config, map_modes: [{ template: "vacuum_clean_zone" }] }, hass);
        await settle(card.element, 200);
        expect(card.element.modes.map(m => m.config.template)).toEqual(["vacuum_clean_zone"]);
        await card.cleanup();
    });
});

describe("room metadata that arrives after the card loaded", () => {
    it("adds the room mode once the camera reports rooms, keeping the selected mode", async () => {
        const world = platformWorld("Xiaomi Miio", () => ["5", {}]);
        const camera = world.hass.states[CAMERA];
        const withoutRooms = { ...camera.attributes };
        delete withoutRooms.rooms;
        const initial = withState(world.hass, CAMERA, { attributes: withoutRooms }).hass;
        const card = await mountCard(world.config, initial);
        expect(card.element.modes.map(m => m.config.template)).toEqual(["vacuum_clean_zone", "vacuum_goto"]);
        const current = card.element._getCurrentMode();
        await card.updateHass(withState(initial, CAMERA, { attributes: camera.attributes }).hass);
        expect(card.element.modes.map(m => m.selectionType)).toEqual([
            SelectionType.MANUAL_RECTANGLE,
            SelectionType.MANUAL_POINT,
            SelectionType.ROOM,
        ]);
        expect(card.element.selectedMode).toBe(0);
        expect(card.element._getCurrentMode()).toBe(current);
        await card.cleanup();
    });
});

describe("a camera that briefly loses its rooms", () => {
    // An unavailable camera publishes no attributes. That says nothing about the rooms, the same
    // rule as stale-room detection (missing metadata means unknown), so the generated room mode,
    // the selected mode and the selection must all survive the gap.
    it("keeps the room mode, the selected mode and the selected room", async () => {
        const { setCurrentMode } = await import("../../src/card/selection");
        const fixture = loadSyntheticFixture();
        const hass = fixtureHass(fixture);
        const card = await mountCard({ ...fixtureConfig(fixture), persist_map_view: false }, hass);
        await card.fireMapLoad();
        expect(card.element.modes.map(m => m.config.template)).toEqual([
            "vacuum_clean_zone",
            "vacuum_goto",
            "vacuum_clean_segment",
        ]);
        setCurrentMode(card.element, 2, false);
        await settle(card.element);
        const outline = card.shadowRoot.querySelector(".room-1-wrapper .room-outline");
        outline?.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
        await settle(card.element);
        const selected = (): unknown[] => card.element._getSelection(card.element._getCurrentMode()).selection;
        expect(selected()).toEqual([1]);
        const roomMode = card.element.modes[2];

        const camera = hass.states[fixture.camera.entity_id];
        const unavailable = withState(hass, camera.entity_id, { state: "unavailable", attributes: {} }).hass;
        await card.updateHass(unavailable);
        expect(card.element.selectedMode).toBe(2);
        expect(card.element.modes[2]).toBe(roomMode);
        // While the metadata is unknown the room is held, not sent (#31, FORK b8).
        expect(card.element.heldSelection?.selectedKeys.length).toBe(1);

        await card.updateHass(withState(unavailable, camera.entity_id, camera).hass);
        expect(card.element.selectedMode).toBe(2);
        expect(card.element.modes).toHaveLength(3);
        expect(selected()).toEqual([1]);
        await card.cleanup();
    });

    it("a zone being drawn in the first mode survives the room mode being added", async () => {
        const world = platformWorld("Xiaomi Miio", () => ["5", {}]);
        const camera = world.hass.states[CAMERA];
        const withoutRooms = { ...camera.attributes };
        delete withoutRooms.rooms;
        const initial = withState(world.hass, CAMERA, { attributes: withoutRooms }).hass;
        const card = await mountCard(world.config, initial);
        const firstMode = card.element.modes[0];
        const { ManualRectangle } = await import("../../src/model/map_objects/manual-rectangle");
        const { createContext } = await import("../../src/card/selection");
        const marker = new ManualRectangle(10, 10, 50, 50, "1", createContext(card.element));
        card.element.selectedManualRectangles = [marker];
        await card.updateHass(withState(initial, CAMERA, { attributes: camera.attributes }).hass);
        expect(card.element.modes.map(m => m.selectionType)).toContain(SelectionType.ROOM);
        expect(card.element.modes[0]).toBe(firstMode);
        expect(card.element.selectedManualRectangles).toEqual([marker]);
        await card.cleanup();
    });
});
