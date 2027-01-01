import type { CardPresetConfig, LivePathConfig } from "../types/types";
import { LivePathTrack, readVacuumPosition, VacuumPosition } from "../model/live-path";
import type { XiaomiVacuumMapCard } from "../xiaomi-vacuum-map-card";

const DEFAULT_LIVE_PATH_ATTRIBUTE = "vacuum_position";

/** The preset's `live_path` as a mapping; `true` takes every default, `false`/absent is off. */
export function getLivePathConfig(preset: CardPresetConfig | undefined): LivePathConfig | undefined {
    const config = preset?.live_path;
    if (config === true) return {};
    if (!config || typeof config !== "object") return undefined;
    return config;
}

/** The entity whose attribute carries the robot's position: `live_path.entity`, else the map camera. */
export function getLivePathEntity(preset: CardPresetConfig | undefined): string | undefined {
    const config = getLivePathConfig(preset);
    if (!config || !preset) return undefined;
    return config.entity ?? preset.map_source?.camera;
}

export function currentPosition(card: XiaomiVacuumMapCard, preset: CardPresetConfig): VacuumPosition | undefined {
    const entity = getLivePathEntity(preset);
    if (!entity) return undefined;
    const attribute = getLivePathConfig(preset)?.attribute ?? DEFAULT_LIVE_PATH_ATTRIBUTE;
    return readVacuumPosition(card._hass?.states[entity]?.attributes?.[attribute]);
}

/** A Home Assistant timestamp in ms, or undefined when there is none. */
export function timestamp(value: string | undefined): number | undefined {
    const time = Date.parse(value ?? "");
    return Number.isNaN(time) ? undefined : time;
}

export function outdatedPosition(track: LivePathTrack | undefined, time: number): boolean {
    return (
        (track?.lastRunEnd !== undefined && time <= track.lastRunEnd) ||
        (track?.positionAt !== undefined && time < track.positionAt)
    );
}

export function restorePosition(card: XiaomiVacuumMapCard, track: LivePathTrack | undefined): void {
    const preset = card._getCurrentPreset();
    const sourceTime = timestamp(card.livePathReadFor?.position?.last_updated);
    if (preset && sourceTime !== undefined) {
        card.livePosition = outdatedPosition(track, sourceTime) ? undefined : currentPosition(card, preset);
    }
}
