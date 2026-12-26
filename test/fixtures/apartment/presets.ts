import { readFileSync } from "node:fs";
import { join } from "node:path";

import { PNG } from "pngjs";

import type { XiaomiVacuumMapCardConfig } from "../../../src/types/types";

export const apartment = JSON.parse(readFileSync(join(__dirname, "camera.json"), "utf8"));
export const floor = "camera.second_floor";
export const map = PNG.sync.read(readFileSync(join(__dirname, "map.png")));

export function secondFloor(swap: boolean) {
    const rooms = structuredClone(apartment.attributes.rooms);
    if (swap) {
        [rooms[10], rooms[11]] = [
            { ...rooms[11], number: 10 },
            { ...rooms[10], number: 11 },
        ];
    }
    return {
        ...apartment,
        entity_id: floor,
        attributes: { ...apartment.attributes, rooms, entity_picture: `/api/camera_proxy/${floor}?token=fixture` },
    };
}

export function presets(): XiaomiVacuumMapCardConfig {
    const preset = (preset_name: string, camera: string) => ({
        preset_name,
        entity: "vacuum.roborock_s7",
        map_source: { camera },
        calibration_source: { camera: true },
        vacuum_platform: "Xiaomi Miio",
        map_modes: [{ template: "vacuum_clean_segment" }],
        tiles: [],
        icons: [],
        persist_map_view: false,
    });
    return {
        type: "custom:better-xiaomi-vacuum-map-card",
        ...preset("Apartment", apartment.entity_id),
        additional_presets: [preset("Same floor", apartment.entity_id), preset("Second floor", floor)],
    } as XiaomiVacuumMapCardConfig;
}
