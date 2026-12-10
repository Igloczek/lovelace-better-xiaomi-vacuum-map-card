import {
    CardPresetConfig,
    Language,
    PredefinedPointConfig,
    PredefinedZoneConfig,
    XiaomiVacuumMapCardConfig,
} from "./types/types";
import { PropertyValues } from "lit";
import { MapMode } from "./model/map_mode/map-mode";
import { SelectionType } from "./model/map_mode/selection-type";
import { HomeAssistantFixed } from "./types/fixes";
import { PlatformGenerator } from "./model/generators/platform-generator";

export function getWatchedEntitiesForMapMode(mapMode: MapMode): Set<string> {
    const watchedEntities = new Set<string>();
    switch (mapMode.selectionType) {
        case SelectionType.PREDEFINED_RECTANGLE:
            mapMode.predefinedSelections
                .map(m => m as PredefinedZoneConfig)
                .filter(p => typeof p.zones === "string")
                .forEach(p => watchedEntities.add((p.zones as string).split(".attributes.")[0]));
            break;
        case SelectionType.PREDEFINED_POINT:
            mapMode.predefinedSelections
                .map(m => m as PredefinedPointConfig)
                .filter(p => typeof p.position === "string")
                .forEach(p => watchedEntities.add((p.position as string).split(".attributes.")[0]));
            break;
    }
    mapMode.predefinedSelections
        .filter(p => p.state_entity)
        .forEach(p => watchedEntities.add(p.state_entity as string));
    return watchedEntities;
}

export function getWatchedEntitiesForPreset(config: CardPresetConfig, language: Language): Set<string> {
    const watchedEntities = new Set<string>();
    if (config.entity) {
        watchedEntities.add(config.entity);
    }
    if (config.map_source.camera) {
        watchedEntities.add(config.map_source.camera);
    }
    if (config.calibration_source?.entity) {
        watchedEntities.add(config.calibration_source.entity);
    }
    const refreshButton = config.map_source.refresh_button;
    if (refreshButton && typeof refreshButton === "object" && typeof refreshButton.entity === "string") {
        watchedEntities.add(refreshButton.entity);
    }
    if (config.live_path && typeof config.live_path === "object" && config.live_path.entity) {
        watchedEntities.add(config.live_path.entity);
    }
    (config.conditions ?? [])
        .map(c => c?.entity)
        .forEach(e => {
            if (e) watchedEntities.add(e);
        });
    (config.icons ?? []).forEach(i => {
        if (Object.prototype.hasOwnProperty.call(i, "entity")) watchedEntities.add((i as { entity: string }).entity);
    });
    (config.icons ?? [])
        .filter(i => i.conditions)
        .flatMap(i => i.conditions)
        .map(c => c?.entity)
        .forEach(e => {
            if (e) watchedEntities.add(e);
        });
    (config.tiles ?? []).forEach(s => {
        if (s.entity) watchedEntities.add(s.entity);
    });
    (config.tiles ?? []).forEach(s => {
        if (s.icon_source) watchedEntities.add(s.icon_source.split(".attributes.")[0]);
    });
    (config.tiles ?? [])
        .filter(s => s.conditions)
        .flatMap(s => s.conditions)
        .map(c => c?.entity)
        .forEach(e => {
            if (e) watchedEntities.add(e);
        });
    // The entities a tile's or icon's colour rules read (#156): a change recolours it.
    [...(config.icons ?? []), ...(config.tiles ?? [])]
        .flatMap(c => (Array.isArray(c?.color_rules) ? c.color_rules : []))
        .flatMap(r => (Array.isArray(r?.conditions) ? r.conditions : []))
        .map(c => c?.entity)
        .forEach(e => {
            if (typeof e === "string" && e) watchedEntities.add(e);
        });
    (config.map_modes ?? [])
        .map(m => new MapMode(PlatformGenerator.getPlatformName(config.vacuum_platform), m, language))
        .forEach(m => getWatchedEntitiesForMapMode(m).forEach(e => watchedEntities.add(e)));
    return watchedEntities;
}

export function getWatchedEntities(config: XiaomiVacuumMapCardConfig): string[] {
    const watchedEntities = new Set<string>();
    [config, ...(config.additional_presets ?? [])]
        .flatMap(p => [...getWatchedEntitiesForPreset(p, config.language)])
        .forEach(e => watchedEntities.add(e));
    return [...watchedEntities];
}

export function hasConfigOrAnyEntityChanged(
    watchedEntities: string[],
    changedProps: PropertyValues,
    forceUpdate: boolean,
    hass?: HomeAssistantFixed,
): boolean {
    if (changedProps.has("config") || forceUpdate) {
        return true;
    }
    const oldHass = changedProps.get("_hass") as HomeAssistantFixed | undefined;
    const entitesChanged = !oldHass || watchedEntities.some(entity => oldHass.states[entity] !== hass?.states[entity]);
    if (entitesChanged) return true;
    const changedKeys = Array.from(changedProps.keys());
    return changedKeys.length > 1 || (changedKeys.length === 1 && changedKeys[0] !== "_hass");
}

export function checkIfEntitiesChanged(
    entities: string[],
    oldHass: HomeAssistantFixed,
    newHass: HomeAssistantFixed,
): boolean {
    const changedEntities = entities.filter(entity => oldHass.states[entity] !== newHass.states[entity]);
    return changedEntities.length > 0;
}
