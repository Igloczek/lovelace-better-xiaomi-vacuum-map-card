import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";

/**
 * A cropped map: the realistic floor plan (`camera.apartment_map`) with `map_source.crop` set on all
 * four sides, unevenly, so a view calculation that forgets one side, or assumes the crop is
 * symmetrical, lands visibly off. A crop is a negative margin on the map content, so the content's
 * layout box starts `left`/`top` pixels before the viewport's corner and is `left + right` pixels
 * wider than it.
 */
export const CROP = { top: 30, bottom: 12, left: 70, right: 18 };

export function croppedMapConfig(overrides: Partial<XiaomiVacuumMapCardConfig> = {}): XiaomiVacuumMapCardConfig {
    return {
        type: "custom:better-xiaomi-vacuum-map-card",
        entity: "vacuum.roborock_s7",
        map_source: { camera: "camera.apartment_map", crop: { ...CROP } },
        calibration_source: { camera: true },
        vacuum_platform: "Xiaomi Miio",
        map_modes: [{ template: "vacuum_clean_segment" }],
        tiles: [],
        icons: [],
        persist_map_view: false,
        ...overrides,
    } as XiaomiVacuumMapCardConfig;
}
