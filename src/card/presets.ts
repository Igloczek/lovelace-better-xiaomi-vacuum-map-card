import { forwardHaptic } from "custom-card-helpers";
import type { IconActionConfig, ReplacedKey, TileConfig } from "../types/types";
import { CalibrationPoint, CardPresetConfig, VariablesStorage } from "../types/types";
import type { HomeAssistantFixed } from "../types/fixes";
import { EMPTY_MAP_MODE } from "../const";
import { cardLanguage } from "../localize/localize";
import { areConditionsMet } from "../conditions";
import { checkIfEntitiesChanged, getWatchedEntities } from "../watched-entities";
import { MapMode } from "../model/map_mode/map-mode";
import { PlatformGenerator } from "../model/generators/platform-generator";
import { GeneratorWrapper } from "../model/generators/generator-wrapper";
import { TilesGenerator } from "../model/generators/tiles-generator";
import { IconListGenerator } from "../model/generators/icon-list-generator";
import { sortByOrder } from "../model/generators/override-list";
import { CoordinatesConverter } from "../model/map_objects/coordinates-converter";
import { CalibrationResult, normalizeCalibration } from "../model/map_objects/calibration";
import { ServiceCallSchema } from "../model/map_mode/service-call-schema";
import type { ServiceCall } from "../model/map_mode/service-call";
import { renderServiceCall } from "../model/map_mode/render-service-call";
import { errorMessage } from "../utils";
import { isCameraRoomsKnown } from "../model/source-availability";
import { isUnavailableState } from "../localize/hass/entity";
import { SelectionType } from "../model/map_mode/selection-type";
import type { XiaomiVacuumMapCard } from "../xiaomi-vacuum-map-card";
import { advanceCardLivePathOnUpdate } from "./live-path";
import { getConfiguredRotation } from "./map-view";
import { selectionChanged } from "./selection";
import {
    captureCurrentSelection,
    clearPresetSelection,
    clearRoomSelection,
    setCurrentMode,
    setPublicSelectionReady,
    setSelectedModeIndex,
} from "./selection";
import { callServiceForReason } from "./run";
import { clearPresetWaiting, feedbackAt, PRESET_PLACE, reportFailure } from "./action-feedback";
import { type ActivityHandle, beginActivity, isActivityRunning, unchangedTitle } from "./control-activity";

/**
 * Reads the preset's calibration from its source and normalises it (`normalizeCalibration`):
 * numeric points, or why there are none. `undefined` when there is no source to read yet (no
 * `hass`) or none configured.
 */
export function getCalibration(card: XiaomiVacuumMapCard, config: CardPresetConfig): CalibrationResult | undefined {
    const source = config.calibration_source;
    if (source?.identity) {
        return normalizeCalibration(IDENTITY_CALIBRATION, "identity");
    }
    if (source?.calibration_points) {
        return normalizeCalibration(source.calibration_points, "calibration_points");
    }
    if (!card.hass) {
        return undefined;
    }
    if (source?.entity) {
        const entity = source.entity;
        const state = card.hass.states[entity];
        if (!state) return { problem: { reason: "no_value", entity, missing: true } };
        if (!source.attribute) {
            if (isUnavailableState(state.state)) return { problem: { reason: "no_value", entity, state: state.state } };
            return normalizeCalibration(state.state, entity);
        }
        const attributes = state.attributes ?? {};
        if (!(source.attribute in attributes)) {
            if (isUnavailableState(state.state)) return { problem: { reason: "no_value", entity, state: state.state } };
            return { problem: { reason: "no_value", entity, attribute: source.attribute } };
        }
        return normalizeCalibration(attributes[source.attribute], `${entity}.${source.attribute}`);
    }
    if (source?.camera) {
        const camera = config.map_source?.camera ?? "";
        const state = card.hass.states[camera];
        if (!state) return { problem: { reason: "no_value", entity: camera, missing: true } };
        const attributes = state.attributes ?? {};
        if (!("calibration_points" in attributes)) {
            if (isUnavailableState(state.state))
                return { problem: { reason: "no_value", entity: camera, state: state.state } };
            return { problem: { reason: "no_value", entity: camera, attribute: "calibration_points" } };
        }
        return normalizeCalibration(attributes.calibration_points, `${camera}.calibration_points`);
    }
    const platform = source?.platform ?? config.vacuum_platform;
    const platformCalibration = PlatformGenerator.getCalibration(platform);
    if (platformCalibration) {
        return normalizeCalibration(platformCalibration, "platform");
    }
    return undefined;
}

const IDENTITY_CALIBRATION: CalibrationPoint[] = [
    { map: { x: 0, y: 0 }, vacuum: { x: 0, y: 0 } },
    { map: { x: 1, y: 0 }, vacuum: { x: 1, y: 0 } },
    { map: { x: 0, y: 1 }, vacuum: { x: 0, y: 1 } },
];

export function getAllPresets(card: XiaomiVacuumMapCard): CardPresetConfig[] {
    return card.config ? [card.config, ...(card.config.additional_presets ?? [])] : [];
}

export function getAllAvailablePresets(card: XiaomiVacuumMapCard): CardPresetConfig[] {
    const allPresets = getAllPresets(card);
    const available = allPresets.filter(
        p => (p.conditions?.length ?? 0) === 0 || areConditionsMet(p, card.internalVariables, card.hass),
    );
    return available.length === 0 ? allPresets.slice(0, 1) : available;
}

/**
 * True when an entity of any preset's `conditions` changed. `watchedEntities` holds only the shown
 * preset's entities, while the conditions of the others decide which presets are offered.
 */
export function presetConditionsChanged(card: XiaomiVacuumMapCard, oldHass: HomeAssistantFixed | undefined): boolean {
    if (card.oldConfig || card.configErrors.length > 0 || !oldHass || !card.hass) return false;
    const entities = getAllPresets(card).flatMap(p => (p.conditions ?? []).flatMap(c => c.entity ?? []));
    return checkIfEntitiesChanged(entities, oldHass, card.hass);
}

export function getPreviousPresetIndex(card: XiaomiVacuumMapCard): number {
    const current = card.presetIndex;
    if (current === undefined) return -1;
    const allPresets = getAllPresets(card);
    const previousPresets = allPresets.filter(
        (p, i) =>
            i < current &&
            ((p.conditions?.length ?? 0) === 0 || areConditionsMet(p, card.internalVariables, card.hass)),
    );
    if (previousPresets.length === 0) return -1;
    return allPresets.indexOf(previousPresets[previousPresets.length - 1]);
}

export function getNextPresetIndex(card: XiaomiVacuumMapCard): number {
    const current = card.presetIndex;
    if (current === undefined) return -1;
    const allPresets = getAllPresets(card);
    const previousPresets = allPresets.filter(
        (p, i) =>
            i > current &&
            ((p.conditions?.length ?? 0) === 0 || areConditionsMet(p, card.internalVariables, card.hass)),
    );
    if (previousPresets.length === 0) return -1;
    return allPresets.indexOf(previousPresets[0]);
}

export function openPreviousPreset(card: XiaomiVacuumMapCard): void {
    const index = getPreviousPresetIndex(card);
    if (index >= 0) {
        setPresetIndex(card, index, true);
    }
}

export function openNextPreset(card: XiaomiVacuumMapCard): void {
    const index = getNextPresetIndex(card);
    if (index >= 0) {
        setPresetIndex(card, index, true);
    }
}

/** The latest `setPresetIndex` call per card; an icon and tile generation of an older one is dropped. */
const presetGenerations = new WeakMap<XiaomiVacuumMapCard, number>();

/** All presets share one control. Its handle distinguishes visits even after switching back. */
const activations = new WeakMap<XiaomiVacuumMapCard, ActivityHandle>();

/** Sent calls outlive the shared control when the user visits another preset. */
const sentActivations = new WeakMap<XiaomiVacuumMapCard, Map<string, number>>();

function activationKey(preset: CardPresetConfig | undefined): string {
    return JSON.stringify([preset?.preset_name, preset?.entity, preset?.activate]);
}

export function cancelPresetActivation(card: XiaomiVacuumMapCard): void {
    activations.get(card)?.failed();
    activations.delete(card);
    clearPresetWaiting(card);
    if (feedbackAt(card, PRESET_PLACE)?.tone === "failure") card.actionFeedbackPlace = { kind: "previous-preset" };
}

/** Cards whose preset was set before hass: their mode is set up by the first hass, not kept. */
const modeAwaitingHass = new WeakSet<XiaomiVacuumMapCard>();

function nextPresetGeneration(card: XiaomiVacuumMapCard): number {
    const generation = (presetGenerations.get(card) ?? 0) + 1;
    presetGenerations.set(card, generation);
    return generation;
}

export function setPresetIndex(card: XiaomiVacuumMapCard, index: number, user = false, force = false): void {
    const cardConfig = card.config;
    // Nothing to select before `setConfig` (Home Assistant may hand the card hass first).
    if (!cardConfig) return;
    index = Math.min(Math.max(index, 0), cardConfig.additional_presets?.length ?? 0);
    if (index === card.presetIndex && !force) {
        return;
    }
    const config = index === 0 ? cardConfig : (cardConfig.additional_presets ?? [])[index - 1];
    // The index is clamped to the presets above; this only narrows the type.
    if (!config) return;
    // Re-entering the same preset without the user asking (a config set again by the editor or the
    // dashboard, the first hass) keeps the mode and the selection where they still exist.
    // Switching preset is the user's choice and starts afresh.
    // A mode that was never set up (the config came before hass) has nothing to keep.
    const keptType =
        !user && index === card.presetIndex && !modeAwaitingHass.has(card)
            ? card._getCurrentMode()?.selectionType
            : undefined;
    const keptModeIndex = card.selectedMode;
    // Another preset, or a config re-set that changes this preset's camera, may use a camera that
    // never reports rooms; whether it has room metadata is learnt afresh.
    const cameraChanged = config.map_source?.camera !== card.currentPreset?.map_source?.camera;
    const presetOrCameraChanged = index !== card.presetIndex || cameraChanged;
    if (presetOrCameraChanged) {
        card.roomMetadataSeen = false;
    }
    // Outlines traced on one camera's image say nothing about another's, which may use the same ids.
    if (cameraChanged) {
        card.roomColorDetection = undefined;
        card.lastRoomColorDetectionKey = undefined;
        card.roomColorDetectionAt = undefined;
    }
    // A reset waiting for a layout box was asked for on the preset we are leaving; applied after the
    // switch it would overwrite this preset's stored view instead.
    if (index !== card.presetIndex) {
        card.pendingMapViewReset = false;
    }
    if (index !== card.presetIndex || activationKey(config) !== activationKey(card.currentPreset)) {
        cancelPresetActivation(card);
    }
    // must happen before the reset below, so that the reset is not persisted for the preset we are leaving
    card.restoredMapViewKey = undefined;
    // the angle and the pan/zoom belong together - the offsets only make sense for the angle they
    // were taken at - so a locked map has to keep both or neither
    if (!card.mapLocked) {
        card._getPinchZoom()?.setTransform({ scale: 1, x: 0, y: 0, allowChangeEvent: true });
        card.mapRotation = getConfiguredRotation(config);
    }
    if (user) {
        forwardHaptic("selection");
    }
    card.mapLocked = config?.map_locked ?? false;
    card.mapScale = 1;
    card.mapX = 0;
    card.mapY = 0;
    if (card.hass) updateCalibration(card, config);
    card.modes = getModes(card, config);
    const keepMode = keptType !== undefined && card.modes[keptModeIndex]?.selectionType === keptType;
    const modeIndex = keepMode ? keptModeIndex : 0;
    setSelectedModeIndex(card, modeIndex);
    // A rebuilt ROOM selection cannot cross to another camera: ids of a re-mapped or different floor
    // mean other rooms. Keep it only when the preset and its camera stayed the same.
    const roomSelectionFromAnotherCamera =
        presetOrCameraChanged && card._getCurrentMode()?.selectionType === SelectionType.ROOM;
    const keepCurrentSelection = keepMode && !roomSelectionFromAnotherCamera;
    // The selectable objects still describe the preset being left until the icons and tiles have
    // loaded and the rebuild below runs, and Lit renders once in between. Drop them now: the render
    // already shows the new preset, and reading its camera against the old preset's rooms drew every
    // room stale and warned that a run would send nothing, on a map they do not belong to.
    if (!keepMode) {
        clearPresetSelection(card);
    } else if (!keepCurrentSelection) {
        clearRoomSelection(card);
    }
    if (!keepCurrentSelection) card.requestUpdate();

    card.presetIndex = index;
    card.currentPreset = config;
    if (card.hass) advanceCardLivePathOnUpdate(card);
    card.internalVariables = getInternalVariables(config);

    // Every call supersedes the generation of an earlier one, whatever preset it was for.
    const generation = nextPresetGeneration(card);
    setPublicSelectionReady(card, false);
    // Without hass the generators can only answer empty lists and the mode cannot be built (rooms
    // and entity-backed selections read hass); the first hass sets the preset again (`_firstHass`)
    // and does both then, so a mount generates once.
    if (!card.hass) {
        modeAwaitingHass.add(card);
    } else {
        modeAwaitingHass.delete(card);
        // A newer call (another preset, a config set again) owns the card once this answer arrives:
        // writing it would bring back the preset left, its entity and its mode.
        const isCurrent = () =>
            presetGenerations.get(card) === generation &&
            card.presetIndex === index &&
            getAllPresets(card)[index] === config;
        void card
            ._getIconsAndTiles(config, card.internalVariables)
            .then(([icons, tiles]) => {
                if (!isCurrent()) return false;
                card.generationFailed = false;
                setPreset(card, { ...config, tiles: tiles, icons: icons });
                return true;
            })
            // The rebuild must run even when a generator fails, or the card stays on the objects of the
            // preset it left (and a mode that was never set up) until an unrelated update.
            .catch(error => {
                if (!isCurrent()) return false;
                console.error("Could not generate the preset's icons and tiles", error);
                // The generated icons and tiles (and with them the run controls) are missing until the
                // next registry update; the card says so in its warnings instead of showing silently
                // fewer controls, until a generation succeeds.
                card.generationFailed = true;
                setPreset(card, config);
                return true;
            })
            .then(current => {
                if (!current || !isCurrent()) return;
                card._scheduleDelayedCallback(() => card.requestUpdate(), 100);
                // A mode the user picked while the icons and tiles loaded stays, with what they
                // selected in it.
                const pickedMeanwhile = card.selectedMode !== modeIndex;
                setPublicSelectionReady(card, true);
                // The selection is read only now: a tap made while the icons and tiles loaded counts too.
                // After a camera change the rooms (and a held room selection) were dropped above, so this is
                // an empty ROOM snapshot: the rooms start fresh while a manual shape drawn earlier survives.
                setCurrentMode(
                    card,
                    card.selectedMode,
                    false,
                    keepMode || pickedMeanwhile ? captureCurrentSelection(card) : undefined,
                );
            })
            .catch(error => {
                console.error("Could not set up the preset's mode", error);
                card.generationFailed = true;
            });
    }

    if (user && card.currentPreset?.activate_on_switch) {
        executePresetsActivation(card);
    }
    selectionChanged(card);
}

export function getInternalVariables(config: CardPresetConfig): VariablesStorage {
    return {
        ...(PlatformGenerator.getVariables(config.vacuum_platform) ?? {}),
        ...(config.internal_variables ?? {}),
    };
}

function cameraHasRooms(card: XiaomiVacuumMapCard, config: CardPresetConfig): boolean {
    if (PlatformGenerator.getPlatformName(config.vacuum_platform).startsWith("Setup")) return false;
    const rooms = card.hass?.states[config.map_source?.camera ?? ""]?.attributes?.["rooms"];
    return typeof rooms === "object" && rooms !== null && Object.keys(rooms).length > 0;
}

export function getModes(card: XiaomiVacuumMapCard, config: CardPresetConfig) {
    const vacuumPlatform = PlatformGenerator.getPlatformName(config.vacuum_platform);
    return (
        (config.map_modes?.length ?? -1) === -1 || vacuumPlatform.startsWith("Setup")
            ? PlatformGenerator.generateDefaultModes(vacuumPlatform, cameraHasRooms(card, config))
            : (config.map_modes ?? [EMPTY_MAP_MODE])
    ).map(m => new MapMode(vacuumPlatform, m, cardLanguage(card.hass, card.config)));
}

/**
 * Adds the generated room mode to a preset without `map_modes` once the camera's room metadata
 * appears after the preset was set (a camera that was unavailable at startup, or a map that gains
 * rooms after the first cleaning). Configured `map_modes` are never touched.
 *
 * It only ever adds. A camera without `rooms` (unavailable, restarting) says nothing about the
 * rooms - `isCameraRoomsKnown`, the rule stale rooms and the selection follow too - so a room
 * mode that is already there stays, and with it the selected mode and the selection. The
 * existing mode objects are kept and the new mode is appended, so the current mode is untouched;
 * it is only set up when there was no mode before.
 */
export function refreshDefaultModes(card: XiaomiVacuumMapCard): void {
    const preset = card.currentPreset;
    if (!preset || !card.config || card.configErrors.length > 0 || preset.map_modes !== undefined) return;
    // The shared source rule (`isCameraRoomsKnown`): an unavailable camera, or one that dropped
    // rooms it reported before, carries no information, so nothing changes. A known camera
    // without rooms has nothing to add either; the mode list is only ever extended.
    const camera = card.hass?.states[preset.map_source?.camera ?? ""];
    if (!isCameraRoomsKnown(camera, card.roomMetadataSeen) || !cameraHasRooms(card, preset)) return;
    // Runs on every hass update, so compare template names before building any mode.
    const platform = PlatformGenerator.getPlatformName(preset.vacuum_platform);
    const present = new Set(card.modes.map(m => m.config.template));
    const missing = PlatformGenerator.generateDefaultModes(platform, true).filter(m => !present.has(m.template));
    if (missing.length === 0) return;
    const hadModes = card.modes.length > 0;
    card.modes = [...card.modes, ...missing.map(m => new MapMode(platform, m, cardLanguage(card.hass, card.config)))];
    if (!hadModes) setCurrentMode(card, 0, false);
}

/**
 * Runs the preset's `activate` call. The preset's name shows it is working past the busy delay and
 * a check once it was accepted (`control-activity.ts`); a failure is said in the map's pill and marks
 * the name (#148). A tap while the activation is still out is ignored.
 */
export function executePresetsActivation(card: XiaomiVacuumMapCard): void {
    const preset = card.currentPreset;
    if (!preset?.activate || isActivityRunning(card, PRESET_PLACE, "tap")) return;
    const key = activationKey(preset);
    const sent = sentActivations.get(card) ?? new Map<string, number>();
    if ((sent.get(key) ?? 0) > Date.now()) return;
    sentActivations.set(card, sent);
    clearPresetWaiting(card);
    const schema = new ServiceCallSchema(preset.activate);
    const serviceCall = schema.apply(preset.entity, [], 0, {});
    const name = preset.preset_name ?? "";
    const activity = beginActivity(card, PRESET_PLACE, {
        variant: "control",
        action: "tap",
        name: name || undefined,
        runs: serviceCall.domain === "script",
        deferAnswerTimeout: true,
    });
    activations.set(card, activity);
    const failed = (reason: string): void => {
        activity.failed();
        const title = card._localize(["feedback.activation_failed", "{0}", name]);
        const current = activations.get(card) === activity;
        reportFailure(card, { place: current ? PRESET_PLACE : { kind: "previous-preset" }, title }, reason);
    };
    const send = async ({ domain, service, serviceData, target }: ServiceCall): Promise<void> => {
        if (activations.get(card) !== activity) return;
        const unchanged = unchangedTitle(card, domain, serviceData, target);
        const deadline = activity.startAnswerTimeout();
        sent.set(key, deadline);
        const failure = await callServiceForReason(card, domain, service, serviceData, target);
        if (sent.get(key) === deadline) sent.delete(key);
        if (activations.get(card) === activity) clearPresetWaiting(card);
        if (failure !== undefined) failed(failure);
        else if (activations.get(card) === activity) activity.accepted(unchanged);
    };
    if (schema.evaluateDataAsTemplate && serviceCall.serviceData && card.hass) {
        renderServiceCall(card.hass, serviceCall).then(send, (e: unknown) => {
            if (activations.get(card) === activity) failed(errorMessage(e));
        });
    } else {
        void send(serviceCall);
    }
}

export function setPreset(card: XiaomiVacuumMapCard, config: CardPresetConfig): void {
    card.currentPreset = config;
    card.watchedEntities = getWatchedEntities({ type: "", ...config });
}

/** The calibration each converter was built from; render calls `updateCalibration` every time. */
const converterCalibrations = new WeakMap<CoordinatesConverter, string>();

/**
 * Builds the converter `render()` reads, and `calibrationProblem`, the reason the warning gives when
 * there is no mapping. A runtime calibration (an entity's state or attribute, the camera's
 * attribute) is not checked by the config validator, and a configured one is checked only for its
 * shape: every source goes through `normalizeCalibration`, and a value no mapping can be built from
 * leaves the card uncalibrated, so it shows the invalid-calibration warning instead of throwing
 * inside `render()` or sending zones through a broken mapping. Every value that built a correct
 * mapping before builds the same one.
 */
export function updateCalibration(card: XiaomiVacuumMapCard, config: CardPresetConfig): void {
    const previous = card.coordinatesConverter;
    card.coordinatesConverter = undefined;
    let result: CalibrationResult | undefined;
    try {
        result = getCalibration(card, config);
    } catch {
        result = undefined;
    }
    const calibration = JSON.stringify(result ?? null);
    if (previous && converterCalibrations.get(previous) === calibration) {
        card.coordinatesConverter = previous;
        return;
    }
    const points = result && "points" in result ? result.points : undefined;
    let converter: CoordinatesConverter;
    try {
        converter = new CoordinatesConverter(points);
    } catch {
        converter = new CoordinatesConverter(undefined);
    }
    converterCalibrations.set(converter, calibration);
    card.coordinatesConverter = converter;
    card.calibrationProblem =
        result && "problem" in result
            ? result.problem
            : points && !converter.calibrated
              ? { reason: "degenerate" }
              : undefined;
}

export function setInternalVariable(card: XiaomiVacuumMapCard, variable: string, value: ReplacedKey) {
    const newValues: Record<string, ReplacedKey> = { ...card.internalVariables };
    newValues[variable] = value;
    card.internalVariables = newValues;
    card.requestUpdate();
}

/** Builds the preset's icons and tiles: the platform's generated ones merged with the configured ones. */
export function generateIconsAndTiles(
    card: XiaomiVacuumMapCard,
    config: CardPresetConfig,
    internalVariables: VariablesStorage,
): Promise<[IconActionConfig[], TileConfig[]]> {
    const vacuumPlatform = PlatformGenerator.getPlatformName(config.vacuum_platform);
    const language = cardLanguage(card.hass, card.config);
    const iconsPromise = GeneratorWrapper.generate(
        card.hass,
        config.icons,
        config.entity,
        vacuumPlatform,
        internalVariables,
        language,
        config.append_icons ?? false,
        (t: IconActionConfig) => t.icon_id,
        sortByOrder,
        IconListGenerator.generate,
    );
    const tilesPromise = GeneratorWrapper.generate(
        card.hass,
        config.tiles,
        config.entity,
        vacuumPlatform,
        internalVariables,
        language,
        config.append_tiles ?? false,
        (t: TileConfig) => t.tile_id,
        sortByOrder,
        TilesGenerator.generate,
    );
    return Promise.all([iconsPromise, tilesPromise]);
}
