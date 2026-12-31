import { beforeEach, describe, expect, it } from "vitest";
import type { HassEntity } from "home-assistant-js-websocket";

import type { TileConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import registries from "../fixtures/roborock-core/registries.json";
import {
    cameraEntity,
    mockHass,
    mountCard,
    settle,
    syntheticCalibrationPoints,
    useHarnessClock,
    type MockEntityRegistryEntry,
} from "../harness";

/**
 * Core Roborock publishes the vacuum's status and battery as sensors, not vacuum attributes (#53).
 * These cards are built from three owners' registries, whose look-alikes (`water_box_status_`,
 * `battery_charging_`, `total_cleaning_*`) come before or after the sensor a tile needs.
 */

beforeEach(() => {
    useHarnessClock();
});

const VACUUM = "vacuum.robot";
const CAMERA = "image.robot_custom_map";
const DEVICE = "device-robot";
const SERIAL = "serial_1";

interface RegistryRow {
    entity_id: string;
    unique_id: string;
    disabled_by: string | null;
    unit_of_measurement?: string;
}

const MODELS = Object.keys(registries) as (keyof typeof registries)[];
const ORDERS = ["posted", "reversed"] as const;
const CASES = MODELS.flatMap(model => ORDERS.map(order => [model, order] as const));

/** A value of its own for each sensor a tile may read, by unique-id key; the rest are `on`. */
const STATES: Record<string, string> = {
    status: "segment_cleaning",
    q7_status: "sweep_moping",
    battery: "81",
    cleaning_area: "17.5",
    total_cleaning_area: "4321",
    cleaning_time: "32",
    total_cleaning_time: "210",
};

/** Core's translations of the states, as Home Assistant serves them for the entity. */
const CORE_STRINGS: Record<string, string> = {
    "component.roborock.entity.sensor.status.state.segment_cleaning": "Segment cleaning",
    "component.roborock.entity.sensor.q7_status.state.sweep_moping": "Sweep mopping",
};

const keyOf = (uniqueId: string): string => uniqueId.replace(`_${SERIAL}`, "");

function rowsOf(model: keyof typeof registries, order: (typeof ORDERS)[number] = "posted"): RegistryRow[] {
    const rows = registries[model] as RegistryRow[];
    return order === "posted" ? rows : [...rows].reverse();
}

interface World {
    config?: Partial<XiaomiVacuumMapCardConfig>;
    vacuum?: Record<string, unknown>;
    states?: Record<string, string>;
    icons?: Record<string, string>;
}

async function mountTiles(rows: RegistryRow[], { config, vacuum, states: values, icons }: World = {}) {
    const states: Record<string, HassEntity> = {
        [CAMERA]: cameraEntity({ entity_id: CAMERA, calibration_points: syntheticCalibrationPoints() }),
    };
    const entities: MockEntityRegistryEntry[] = rows.map(row => {
        const key = keyOf(row.unique_id);
        const isVacuum = row.entity_id === VACUUM;
        states[row.entity_id] = {
            entity_id: row.entity_id,
            state: isVacuum ? "cleaning" : (values?.[key] ?? STATES[key] ?? "on"),
            attributes: {
                friendly_name: row.entity_id,
                ...(row.unit_of_measurement ? { unit_of_measurement: row.unit_of_measurement } : {}),
                ...(isVacuum ? { fan_speed: "balanced", ...vacuum } : {}),
            },
        } as unknown as HassEntity;
        return {
            entity_id: row.entity_id,
            unique_id: row.unique_id,
            disabled_by: row.disabled_by,
            device_id: DEVICE,
            platform: "roborock",
            translation_key: key,
            icon: icons?.[key] ?? null,
            original_icon: null,
        } as MockEntityRegistryEntry;
    });
    const hass = mockHass({ states, entities });
    const localize = hass.localize;
    // Home Assistant answers "" for a key it has no string for.
    hass.localize = ((key: string, ...args: unknown[]) =>
        key.startsWith("component.") ? (CORE_STRINGS[key] ?? "") : localize(key as never, ...(args as []))) as never;
    const card = await mountCard(
        {
            type: "custom:better-xiaomi-vacuum-map-card",
            entity: VACUUM,
            vacuum_platform: "Roborock",
            map_source: { camera: CAMERA },
            calibration_source: { camera: true },
            ...config,
        },
        hass,
    );
    await settle(card.element, 200);
    const tiles = [...card.shadowRoot.querySelectorAll("better-xvmc-tile")].map(tile => ({
        id: tile.getAttribute("data-tile-id"),
        entity: tile.getAttribute("data-entity"),
        title: tile.querySelector(".tile-title")?.textContent?.trim(),
        value: tile.querySelector(".tile-value")?.textContent?.trim(),
        icon: (tile.querySelector("ha-state-icon") as unknown as { icon?: string | null } | null)?.icon,
    }));
    await card.cleanup();
    return { tiles, tile: (id: string) => tiles.filter(tile => tile.id === id) };
}

const append = (...tiles: TileConfig[]): World => ({ config: { append_tiles: true, tiles } });

describe("core Roborock tiles", () => {
    it.each(CASES)("%s, %s order: shows the vacuum's status and battery", async (model, order) => {
        const { tiles, tile } = await mountTiles(rowsOf(model, order));
        const statusEntity = rowsOf(model).find(row => row.unique_id === `status_${SERIAL}`)?.entity_id;
        const batteryEntity = rowsOf(model).find(row => row.unique_id === `battery_${SERIAL}`)?.entity_id;
        expect(tile("status")).toEqual([
            {
                id: "status",
                entity: statusEntity,
                title: "Status",
                value: "Segment cleaning",
                icon: "mdi:robot-vacuum",
            },
        ]);
        // No icon of the card's own: Home Assistant draws the battery's level.
        expect(tile("battery_level")).toEqual([
            {
                id: "battery_level",
                entity: batteryEntity,
                title: "Battery",
                value: expect.stringMatching(/^81\s?%$/),
                icon: null,
            },
        ]);
        expect(tiles.slice(0, 3).map(t => t.id)).toEqual(["fan_speed", "status", "battery_level"]);
    });

    it.each(CASES)("%s, %s order: area and time are the run's, not the lifetime totals", async (model, order) => {
        const { tile } = await mountTiles(rowsOf(model, order));
        expect(tile("cleaned_area").map(t => t.value)).toEqual(["17.50 m²"]);
        expect(tile("cleaning_time").map(t => t.value)).toEqual(["32 min"]);
    });

    it.each(CASES)("%s, %s order: keeps the consumable and count tiles", async (model, order) => {
        const { tiles } = await mountTiles(rowsOf(model, order));
        expect(tiles.map(t => t.id)).toEqual(
            expect.arrayContaining([
                "main_brush_left",
                "side_brush_left",
                "filter_left",
                "sensor_dirty_left",
                "cleaning_count",
            ]),
        );
    });

    it.each(ORDERS)("look-alikes alone give no status or battery tile (%s order)", async order => {
        const rows: RegistryRow[] = [
            ...rowsOf("a298", order).filter(row => !["status", "battery"].includes(keyOf(row.unique_id))),
            { entity_id: "switch.robot_light", unique_id: `status_indicator_${SERIAL}`, disabled_by: null },
        ];
        const { tile } = await mountTiles(rows);
        expect([...tile("status"), ...tile("battery_level")]).toEqual([]);
    });

    it("reads the Q7 family's own status key", async () => {
        const rows = rowsOf("a298").map(row =>
            row.unique_id === `status_${SERIAL}` ? { ...row, unique_id: `q7_status_${SERIAL}` } : row,
        );
        const { tile } = await mountTiles(rows);
        expect(tile("status").map(t => t.value)).toEqual(["Sweep mopping"]);
    });

    it("shows a status core has no string for as Home Assistant does", async () => {
        const { tile } = await mountTiles(rowsOf("a298"), { states: { status: "segment_mopping" } });
        expect(tile("status").map(t => t.value)).toEqual(["segment_mopping"]);
    });

    it("shows no unit on an unavailable battery", async () => {
        const { tile } = await mountTiles(rowsOf("a298"), { states: { battery: "unavailable" } });
        expect(tile("battery_level")[0].value).toMatch(/^unavailable$/i);
    });

    it("keeps the icon the user gave the battery sensor", async () => {
        const { tile } = await mountTiles(rowsOf("a298"), { icons: { battery: "mdi:battery-heart" } });
        expect(tile("battery_level")[0].icon).toBe("mdi:battery-heart");
    });

    it("leaves a vacuum that still has the attributes on its attribute tiles", async () => {
        const { tile } = await mountTiles(rowsOf("a298"), { vacuum: { status: "Charging", battery_level: 64 } });
        expect(tile("status").map(t => [t.entity, t.value])).toEqual([[VACUUM, "Charging"]]);
        expect(tile("battery_level").map(t => [t.entity, t.value])).toEqual([
            [VACUUM, expect.stringMatching(/^64\s?%$/)],
        ]);
    });
});

describe("core Roborock tiles on a card that already has its own", () => {
    const status: TileConfig = { tile_id: "status", entity: "sensor.robot_status", label: "Mine" };
    const battery: TileConfig = { tile_id: "battery_level", entity: "sensor.robot_battery", label: "Mine" };

    it("changes nothing without append_tiles", async () => {
        const { tiles } = await mountTiles(rowsOf("a298"), { config: { tiles: [status, battery] } });
        expect(tiles.map(t => [t.id, t.title])).toEqual([
            ["status", "Mine"],
            ["battery_level", "Mine"],
        ]);
    });

    it("appended tiles with the generated ids replace the generated ones", async () => {
        const { tile } = await mountTiles(rowsOf("a298"), append(status, battery));
        expect(tile("status").map(t => t.title)).toEqual(["Mine"]);
        expect(tile("battery_level").map(t => t.title)).toEqual(["Mine"]);
    });

    it("replace_config changes the generated tile, and remove hides it", async () => {
        const { tile } = await mountTiles(
            rowsOf("a298"),
            append(
                { tile_id: "status", replace_config: true, label: "State" },
                { tile_id: "battery_level", replace_config: true, remove: true },
            ),
        );
        expect(tile("status").map(t => [t.title, t.value])).toEqual([["State", "Segment cleaning"]]);
        expect(tile("battery_level")).toEqual([]);
    });

    it("an appended tile without a generated id stays, next to the generated one", async () => {
        const { tiles } = await mountTiles(
            rowsOf("a298"),
            append({ label: "Status", entity: VACUUM }, { ...battery, tile_id: "battery" }),
        );
        expect(tiles.filter(t => t.title === "Status").map(t => t.entity)).toEqual(["sensor.robot_status", VACUUM]);
        expect(tiles.filter(t => t.entity === "sensor.robot_battery").map(t => t.id)).toEqual([
            "battery_level",
            "battery",
        ]);
    });
});
