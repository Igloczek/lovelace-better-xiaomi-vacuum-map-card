import { svg, SVGTemplateResult } from "lit";
import { forwardHaptic } from "custom-card-helpers";
import type { PredefinedPointConfig, RoomOutlinesMode } from "../types/types";
import { PredefinedZoneConfig, VariablesStorage } from "../types/types";
import { EVENT_PUBLIC_SELECTION, EVENT_SELECTION_CHANGED } from "../const";
import { dispatchEditorEvent } from "./editor-protocol";
import { ManualRectangle } from "../model/map_objects/manual-rectangle";
import { Context } from "../model/map_objects/context";
import { PredefinedPoint } from "../model/map_objects/predefined-point";
import { PredefinedMultiRectangle } from "../model/map_objects/predefined-multi-rectangle";
import { Room } from "../model/map_objects/room";
import { MapMode } from "../model/map_mode/map-mode";
import { SelectionType } from "../model/map_mode/selection-type";
import { RepeatsType } from "../model/map_mode/repeats-type";
import { MapObject } from "../model/map_objects/map-object";
import type { XiaomiVacuumMapCard } from "../xiaomi-vacuum-map-card";
import { dismissActiveRoomRun, getActiveRunZones } from "./active-run";
import { getActiveRoomOrder, isActiveRoomRunShownLocked } from "./active-run";
import { isAreaId } from "../model/room-config";
import { configuredRoomIds, getAreas, getLiveRoomIds, isRoomIdSendable, modeTargetsAreas } from "./rooms";
import { getAllAvailablePresets, getAllPresets } from "./presets";
import { areaOutlinesKey } from "./area-mapping";
import { buildSelectableRooms } from "./rooms";
import { placeDefaultRectangle } from "./zones";
import { getStaleRoomIds } from "./rooms";
import { captureSelection, restoreSelection, SelectionSnapshot } from "../model/selection-rebuild";
import { getWatchedEntitiesForMapMode } from "../watched-entities";
import { isCameraRoomsKnown, isEntitySourceKnown } from "../model/source-availability";
import { callServiceForReason, runSelection } from "./run";
import {
    ACTION_REFUSAL_MS,
    MAP_PLACE,
    reportFailure,
    selectionChangedFeedback,
    showActionFeedback,
} from "./action-feedback";
import { beginActivity, unavailableTitle } from "./control-activity";

export function createContext(card: XiaomiVacuumMapCard): Context {
    return new Context(
        () => card.mapScale,
        () => card.realScale,
        event => card._getMousePosition(event),
        () => card.requestUpdate(),
        () => selectionChanged(card),
        () => card.coordinatesConverter,
        () => card.selectedManualRectangles,
        () => card.selectedPredefinedRectangles,
        () => card.selectedRooms,
        () => card.selectedPredefinedPoints,
        () => card._getCurrentMode()?.coordinatesRounding ?? false,
        () => card._getCurrentMode()?.coordinatesToMetersDivider ?? 1,
        () => card._getCurrentMode()?.maxSelections ?? 0,
        property => card._getCssProperty(property),
        () => runImmediately(card),
        string => card._localize(string),
        // A missing entity reads as unavailable instead of throwing: its toggle is refused.
        entity => card._hass?.states[entity]?.state ?? "unavailable",
        entity => toggleStateEntity(card, entity),
        () => getActiveRoomOrder(card),
        () => isActiveRoomRunShownLocked(card),
        () => dismissActiveRoomRun(card),
        () => card._getCurrentMode()?.showsRoomOrder() ?? false,
        () => card.roomPillPalette,
        roomId => {
            // No metadata is "unknown", not "every room is gone": the configured rooms stay the
            // documented fallback. A Home Assistant area id is live while the area exists (#120).
            return isRoomIdSendable(card, roomId, card._getCurrentMode());
        },
        () => card.mapRotation,
        () => card._getCurrentPreset()?.map_source?.room_labels !== false,
        () => resolveRoomOutlinesMode(card._getCurrentPreset()?.map_source?.room_outlines),
    );
}

function resolveRoomOutlinesMode(value: RoomOutlinesMode | undefined): RoomOutlinesMode {
    if (value === false || value === "selected" || value === "never") return value;
    return true;
}

/**
 * Drops every selectable object and the selections that refer to them. Called when they are about to
 * be rebuilt for a new mode.
 */
function clearSelectionObjects(card: XiaomiVacuumMapCard): void {
    card.selectedPredefinedRectangles = [];
    card.selectedRooms = [];
    card.selectedPredefinedPoints = [];
    card.selectablePredefinedRectangles = [];
    card.selectableRooms = [];
    card.unavailableRooms = [];
    card.selectablePredefinedPoints = [];
}

/**
 * Drops everything built for the preset being left, because a preset switch starts a fresh
 * selection anyway. The render between the switch and the rebuild of the new preset's objects must
 * not show the old preset's rooms, zones or points on the new preset's map.
 */
export function clearPresetSelection(card: XiaomiVacuumMapCard): void {
    card.defaultRectanglePending = card._getCurrentMode()?.isManualRectangleSelection() ? "preset" : false;
    card.selectionRevision++;
    card.selectedManualRectangles = [];
    card.selectedManualPoint = undefined;
    card.selectedManualPath.clear();
    clearSelectionObjects(card);
    // A selection held while the preset being left had no room metadata belongs to that preset. A
    // rebuild before the new preset's icons and tiles load would otherwise restore it there, and
    // multi-floor maps reuse room ids, so it would select (and send) a room the user never tapped.
    card.heldSelection = undefined;
}

/**
 * Drops the rooms built for a camera the card no longer shows. Only the rooms: a manual shape does
 * not refer to the camera's metadata and survives a re-set of the same preset.
 */
export function clearRoomSelection(card: XiaomiVacuumMapCard): void {
    card.selectionRevision++;
    card.selectedRooms = [];
    card.selectableRooms = [];
    card.unavailableRooms = [];
    // A room selection held while the old camera was unavailable names ids of that camera's map; on
    // another camera the same ids are other rooms, so it must not be restored there.
    if (card.heldSelection?.selectionType === SelectionType.ROOM) card.heldSelection = undefined;
}

export function setSelectedModeIndex(card: XiaomiVacuumMapCard, index: number): void {
    card.selectedMode = index;
    const mode = card.modes[index];
    if (mode) card.repeats = Math.min(card.repeats, mode.maxRepeats);
}

/**
 * Shows the mode at `newModeIndex` and builds its selectable objects.
 *
 * Without `keep` the selection starts fresh (a mode switch, the clear action, a run with
 * `clean_selection_on_start`): manual shapes are removed and predefined objects take their
 * `default_state` or `state_entity` state. With `keep` (a rebuild, see `rebuildSelection`) the
 * user's selection survives: manual shapes stay, predefined objects that still exist keep their
 * selection and its order, and only objects that disappeared leave it.
 */
export function setCurrentMode(
    card: XiaomiVacuumMapCard,
    newModeIndex: number,
    manual = true,
    keep?: SelectionSnapshot,
): void {
    const newMode = card.modes[newModeIndex];
    const snapshot = keep && keep.selectionType === newMode?.selectionType ? keep : undefined;
    // The rooms the user had selected before a rebuild, in click order. A selected room the camera no
    // longer reports is kept aside (ROOM branch) instead of vanishing silently.
    const previousSelectedRooms =
        snapshot && newMode?.selectionType === SelectionType.ROOM
            ? [...card.selectedRooms, ...card.unavailableRooms].filter(room => room.selected)
            : [];
    // The camera's rooms metadata was seen when the rooms of this build were created. A camera
    // change starts a new map: rooms of the old camera must not be carried onto it.
    const cameraRoomsSeenBefore = card.roomMetadataSeen;
    let held: SelectionSnapshot | undefined;
    const maxSelections = newMode?.maxSelections;
    if (!snapshot) {
        card.selectionRevision++;
        card.selectedManualRectangles = [];
        card.selectedManualPoint = undefined;
        card.selectedManualPath.clear();
        // A fresh zone selection starts with one zone on the map (see `placeDefaultRectangle`).
        card.defaultRectanglePending = !!newMode?.isManualRectangleSelection();
    }
    clearSelectionObjects(card);

    switch (newMode?.selectionType) {
        case SelectionType.PREDEFINED_RECTANGLE:
            const zonesFromEntities = PredefinedMultiRectangle.getFromEntities(newMode, card.hass, () =>
                createContext(card),
            );
            const manualZones = newMode.predefinedSelections
                .map(ps => ps as PredefinedZoneConfig)
                .filter(pzc => typeof pzc.zones !== "string")
                .map(pzc => new PredefinedMultiRectangle(pzc, createContext(card)));
            card.selectablePredefinedRectangles = zonesFromEntities.concat(manualZones);
            ({ selected: card.selectedPredefinedRectangles, held } = restoreSelection(
                card.selectablePredefinedRectangles,
                snapshot,
                { maxSelections, sourceUnknown: isEntitySourceUnknown(card, newMode, "zones") },
            ));
            break;
        case SelectionType.ROOM:
            const { rooms, sendsAreaIds } = buildSelectableRooms(card, newMode);
            card.selectableRooms = rooms;
            // A rebuild keeps the click order of the rooms that still exist: the order is the
            // cleaning order sent to the platform, and the rebuilt list is in room-id order.
            // The rooms of a mode with ids of its own come from its config, which is always known.
            const ownIds = newMode.hasPredefinedRooms();
            ({ selected: card.selectedRooms, held } = restoreSelection(card.selectableRooms, snapshot, {
                maxSelections,
                sourceUnknown: !ownIds && isRoomMetadataUnknown(card),
            }));
            // A room picked from the camera metadata whose id the camera no longer reports cannot
            // reach a service call, but dropping it silently leaves a card that looks ready and
            // sends nothing. Keep it aside while the selection would otherwise be empty: it is
            // drawn stale (outside the selection machinery, which must not see it as an object it
            // can restore) and the card's warning names it, so the refused run is reported.
            // An area that left a mode built from the area mapping (another floor, re-mapped) is still
            // a sendable id but no longer on this map: it leaves the selection like any room that
            // is no longer offered, and is not kept aside as unsendable.
            if (!ownIds && cameraRoomsSeenBefore && !isRoomMetadataUnknown(card) && card.selectedRooms.length === 0) {
                const presentKeys = new Set(card.selectableRooms.map(room => room.selectionKey()));
                card.unavailableRooms = previousSelectedRooms.filter(room => {
                    if (presentKeys.has(room.selectionKey())) return false;
                    if (sendsAreaIds && isRoomIdSendable(card, room.selectionKey(), newMode)) return false;
                    presentKeys.add(room.selectionKey());
                    return true;
                });
            }
            break;
        case SelectionType.PREDEFINED_POINT:
            const pointsFromEntities = PredefinedPoint.getFromEntities(newMode, card.hass, () => createContext(card));
            const manualPoints = newMode.predefinedSelections
                .map(ps => ps as PredefinedPointConfig)
                .filter(ppc => typeof ppc.position !== "string")
                .map(ppc => new PredefinedPoint(ppc, createContext(card)));
            card.selectablePredefinedPoints = pointsFromEntities.concat(manualPoints);
            // A tap selects one point at a time, so a rebuild never keeps more than one either.
            ({ selected: card.selectedPredefinedPoints, held } = restoreSelection(
                card.selectablePredefinedPoints,
                snapshot,
                { maxSelections: 1, sourceUnknown: isEntitySourceUnknown(card, newMode, "position") },
            ));
            break;
    }
    // Every entity a selectable object is built from: a `state_entity` and the source of
    // entity-backed zones and points. A change of any of them rebuilds the mode.
    card.entitiesToManuallyUpdate = newMode ? [...getWatchedEntitiesForMapMode(newMode)] : [];
    card.heldSelection = held;
    card.builtRoomIdsKey = getLiveRoomIdsKey(card, newMode);
    if (card.builtRoomIdsKey !== undefined) card.roomMetadataSeen = true;
    if (card.selectedMode !== newModeIndex && manual) forwardHaptic("selection");
    setSelectedModeIndex(card, newModeIndex);
    placeDefaultRectangle(card);
    selectionChanged(card);
    // The selected objects were replaced; without this the map keeps drawing the old ones until
    // an unrelated update arrives.
    card.requestUpdate();
}

/** The current selection, so a rebuild can keep it. Undefined when no mode is shown. */
export function captureCurrentSelection(card: XiaomiVacuumMapCard): SelectionSnapshot | undefined {
    const mode = card._getCurrentMode();
    if (!mode) return undefined;
    switch (mode.selectionType) {
        case SelectionType.PREDEFINED_RECTANGLE:
            return captureSelection(
                mode.selectionType,
                card.selectablePredefinedRectangles,
                card.selectedPredefinedRectangles,
                card.heldSelection,
            );
        case SelectionType.ROOM: {
            // A kept unavailable room is still the user's selection (see `unavailableRooms`): put it
            // in the snapshot too, so when its id comes back within the same camera the rebuild
            // restores it in the place it had instead of silently dropping it.
            const rooms = [...card.selectableRooms, ...card.unavailableRooms];
            const selectedRooms = [...card.selectedRooms, ...card.unavailableRooms.filter(room => room.selected)];
            return captureSelection(mode.selectionType, rooms, selectedRooms, card.heldSelection);
        }
        case SelectionType.PREDEFINED_POINT:
            return captureSelection(
                mode.selectionType,
                card.selectablePredefinedPoints,
                card.selectedPredefinedPoints,
                card.heldSelection,
            );
        default:
            return { selectionType: mode.selectionType, selectedKeys: [], known: new Map() };
    }
}

/**
 * Rebuilds the current mode's selectable objects from the current hass and config, keeping the
 * user's selection. Used for every rebuild the user did not ask for: an entity behind a selection
 * changed, the camera's rooms or colours changed.
 */
export function rebuildSelection(card: XiaomiVacuumMapCard): void {
    setCurrentMode(card, card.selectedMode, false, captureCurrentSelection(card));
}

/**
 * The camera's room metadata is unknown (see `isCameraRoomsKnown`): selected rooms are then held
 * until the metadata returns (FORK.md, stale room selections: missing metadata means "unknown").
 */
function isRoomMetadataUnknown(card: XiaomiVacuumMapCard): boolean {
    const camera = card.hass?.states[card.currentPreset?.map_source?.camera ?? ""];
    return !isCameraRoomsKnown(camera, card.roomMetadataSeen);
}

/** An entity that lists this mode's zones or points is unknown (see `isEntitySourceKnown`). */
function isEntitySourceUnknown(card: XiaomiVacuumMapCard, mode: MapMode, field: "zones" | "position"): boolean {
    return mode.predefinedSelections
        .map(selection => (selection as unknown as Record<string, unknown>)[field])
        .filter((source): source is string => typeof source === "string")
        .some(source => !isEntitySourceKnown(card.hass?.states, source));
}

/**
 * The live camera room ids as one comparable value, with the mode's configured ids that are Home
 * Assistant areas (#120): a deleted area must rebuild the rooms like a vanished segment.
 * Undefined without camera metadata.
 */
function getLiveRoomIdsKey(card: XiaomiVacuumMapCard, mode: MapMode | undefined): string | undefined {
    if (!card.hass || !card.currentPreset) return undefined;
    const ids = getLiveRoomIds(card);
    if (!ids) return undefined;
    const areas = getAreas(card);
    const areaIds =
        mode?.selectionType === SelectionType.ROOM
            ? configuredRoomIds(mode)
                  .map(String)
                  .filter(id => isAreaId(id, areas))
            : [];
    // The outlines an area mode was drawn from: a re-mapped area or another floor redraws it.
    const outlines = mode && modeTargetsAreas(card, mode) ? areaOutlinesKey(card) : undefined;
    return JSON.stringify([[...ids].sort(), areaIds.sort(), outlines ?? null]);
}

/**
 * Called after every card update. Rebuilds the current mode, keeping the selection, when an entity
 * a selectable object is built from changed (`entitiesChanged`) or, in a ROOM mode, when the
 * camera's room ids changed. Colour detection also rebuilds the rooms on a camera refresh, but it
 * is unavailable without a canvas or calibration; a room that left the metadata must still leave
 * the selection and its badge, and a new room must appear.
 */
export function updateSelectables(card: XiaomiVacuumMapCard, entitiesChanged: boolean): void {
    const roomsChanged =
        card._getCurrentMode()?.selectionType === SelectionType.ROOM &&
        getLiveRoomIdsKey(card, card._getCurrentMode()) !== card.builtRoomIdsKey;
    if (entitiesChanged || roomsChanged) rebuildSelection(card);
}

/**
 * The selected rooms that may be sent. The configured-id audit cannot see a room that was
 * picked from the detected metadata in a template-only mode. Its `stale` flag was captured when
 * the room was built, so the id is also checked against the live metadata here; otherwise a
 * selection held across an id shift would still be sent. A Home Assistant area id is usable while
 * the area exists (#120). Undefined metadata means the camera
 * reports no rooms, where the configured fallback must keep working.
 */
export function getUsableSelectedRooms(card: XiaomiVacuumMapCard, mode: MapMode): Room[] {
    const staleRoomIds = new Set(getStaleRoomIds(card, mode));
    return card.selectedRooms.filter(room => {
        const id = String(room.toVacuum());
        return !room.stale && !staleRoomIds.has(id) && isRoomIdSendable(card, id, mode);
    });
}

export function getSelection(
    card: XiaomiVacuumMapCard,
    mode: MapMode | undefined,
): { selection: unknown[]; variables: VariablesStorage } {
    if (!mode) {
        return { selection: [], variables: {} };
    }
    const repeats = mode.repeatsType === RepeatsType.INTERNAL ? card.repeats : null;
    let selection: unknown[] = [];
    let variables: VariablesStorage = {};
    const variablesExtractor = (mos: Array<MapObject | undefined>): VariablesStorage => ({
        ...(mos[0]?.variables ?? {}),
        variables: mos.map(r => r?.variables ?? {}),
    });
    switch (mode.selectionType) {
        case SelectionType.MANUAL_RECTANGLE:
        case SelectionType.MANUAL_ROTATABLE_RECTANGLE:
            selection = card.selectedManualRectangles.map(r => r.toVacuum(repeats));
            variables = variablesExtractor(card.selectedManualRectangles);
            break;
        case SelectionType.PREDEFINED_RECTANGLE:
            selection = card.selectedPredefinedRectangles
                .map(r => r.toVacuum(repeats))
                .reduce((a, v) => a.concat(v), [] as unknown[]);
            variables = variablesExtractor(card.selectedPredefinedRectangles);
            break;
        case SelectionType.ROOM:
            const usableRooms = getUsableSelectedRooms(card, mode);
            // `getRoomSelection` also applies REPEAT, so it returns before the generic step below.
            return {
                selection: mode.getRoomSelection(
                    usableRooms.map(r => r.toVacuum()),
                    card.repeats,
                ),
                variables: variablesExtractor(usableRooms),
            };
        case SelectionType.MANUAL_PATH:
            selection = card.selectedManualPath.toVacuum(repeats);
            variables = variablesExtractor([card.selectedManualPath]);
            break;
        case SelectionType.MANUAL_POINT:
            selection = card.selectedManualPoint?.toVacuum(repeats) ?? [];
            variables = variablesExtractor([card.selectedManualPoint]);
            break;
        case SelectionType.PREDEFINED_POINT:
            selection = card.selectedPredefinedPoints
                .map(p => p.toVacuum(repeats))
                .reduce((a, v) => a.concat(v), [] as unknown[]);
            variables = variablesExtractor(card.selectedPredefinedPoints);
            break;
    }
    return { selection: mode.repeatSelection(selection, card.repeats), variables };
}

/**
 * Toggles a selection's `state_entity` (the object's selection lives in it). Returns false, with
 * nothing sent, when the entity is unavailable or gone: Home Assistant would skip the toggle, so the
 * object must not flip; the map's pill says nothing changed. Otherwise the object flips at the tap,
 * the map's pill spins past the busy delay with no success mark (the flip already shows it), and a
 * failure gives the selection back to the entity's state and says why.
 */
export function toggleStateEntity(card: XiaomiVacuumMapCard, entity: string): boolean {
    const state = card._hass?.states?.[entity];
    if (!state || state.state === "unavailable") {
        showActionFeedback(card, MAP_PLACE, {
            tone: "neutral",
            icon: "mdi:information-outline",
            title: unavailableTitle(card, entity),
            duration: ACTION_REFUSAL_MS,
        });
        return false;
    }
    const activity = beginActivity(card, MAP_PLACE, { variant: "toggle" });
    void callServiceForReason(card, "homeassistant", "toggle", { entity_id: entity }).then(failure => {
        if (failure === undefined) {
            activity.accepted();
            return;
        }
        activity.failed();
        rebuildSelection(card);
        reportFailure(card, { place: MAP_PLACE, title: card._localize("feedback.toggle_failed") }, failure);
    });
    return true;
}

export async function runImmediately(card: XiaomiVacuumMapCard): Promise<boolean> {
    if (card._getCurrentMode()?.runImmediately ?? false) {
        await runSelection(card, false);
        return true;
    }
    return false;
}

/**
 * A kept unavailable room reports a selection that would send nothing (FORK.md, stale ROOM
 * selections). Once the selection holds a room a run would send, that report is over: drop it, or
 * its stale marker would stay red for the life of the card after the user picks a live room. Runs on
 * every selection change, including a room tap, so it goes at once.
 */
function dropKeptUnavailableRooms(card: XiaomiVacuumMapCard): void {
    if (card.unavailableRooms.length === 0) return;
    const mode = card._getCurrentMode();
    if (mode?.selectionType !== SelectionType.ROOM || getUsableSelectedRooms(card, mode).length > 0) {
        card.unavailableRooms = [];
        card.requestUpdate();
    }
}

export interface SelectionEventDetail {
    readonly entity: string | undefined;
    readonly camera: string | undefined;
    readonly preset_index: number | undefined;
    readonly preset_name: string | undefined;
    readonly action_handler_id: string | undefined;
    readonly selection_type: string | undefined;
    readonly selection: unknown[];
    readonly repeats: number;
}

interface PublicSelectionRecord {
    /** The payload last sent; empty once the card was detached, so the next one is always sent. */
    readonly key: string;
    readonly identityKey: string;
    readonly hasSelection: boolean;
    readonly clearDetail: SelectionEventDetail;
}

interface PublicSelectionState {
    /** The current preset reached its final mode; until then an empty selection says nothing yet. */
    presetReady: boolean;
    /** The announcement queued by the latest attach has run; changes before it are part of it. */
    attachSettled: boolean;
    /** An empty state was held back; the update that makes the preset available sends it. */
    owed: boolean;
    /** Listeners are running; a change they make is sent after all of them heard this event. */
    dispatching: boolean;
    last?: PublicSelectionRecord;
}

const publicSelectionStates = new WeakMap<XiaomiVacuumMapCard, PublicSelectionState>();

function publicSelectionState(card: XiaomiVacuumMapCard): PublicSelectionState {
    let state = publicSelectionStates.get(card);
    if (!state) {
        state = { presetReady: false, attachSettled: false, owed: false, dispatching: false };
        publicSelectionStates.set(card, state);
    }
    return state;
}

/**
 * Unrepeated, defensively copied selection items for the public selection event. Unlike
 * `getSelection`, this never duplicates items under `RepeatsType.REPEAT` or appends the repeat
 * count under `RepeatsType.INTERNAL` (`repeats` is carried as its own field).
 */
function getRawSelection(card: XiaomiVacuumMapCard, mode: MapMode | undefined): unknown[] {
    if (!mode) return [];
    let selection: unknown[] = [];
    switch (mode.selectionType) {
        case SelectionType.MANUAL_RECTANGLE:
        case SelectionType.MANUAL_ROTATABLE_RECTANGLE:
            selection = card.selectedManualRectangles.map(r => [...r.toVacuum(null)]);
            break;
        case SelectionType.PREDEFINED_RECTANGLE:
            selection = card.selectedPredefinedRectangles.flatMap(r => r.toVacuum(null).map(z => [...z]));
            break;
        case SelectionType.ROOM:
            selection = getUsableSelectedRooms(card, mode).map(r => mode.toServiceRoomId(r.toVacuum()));
            break;
        case SelectionType.MANUAL_PATH:
            selection = card.selectedManualPath.toVacuum(null).map(p => [...p]);
            break;
        case SelectionType.MANUAL_POINT:
            selection = card.selectedManualPoint ? [...card.selectedManualPoint.toVacuum(null)] : [];
            break;
        case SelectionType.PREDEFINED_POINT:
            selection = card.selectedPredefinedPoints.flatMap(p => [...p.toVacuum(null)]);
            break;
    }
    return selection;
}

function buildSelectionEventDetail(card: XiaomiVacuumMapCard): SelectionEventDetail {
    const preset = card._getCurrentPreset();
    const mode = card._getCurrentMode();
    return {
        entity: preset?.entity,
        camera: preset?.map_source?.camera,
        preset_index: card.presetIndex,
        preset_name: preset?.preset_name,
        action_handler_id: card.config?.action_handler_id,
        selection_type: mode ? SelectionType[mode.selectionType] : undefined,
        selection: getRawSelection(card, mode),
        repeats: card.repeats,
    };
}

function dispatchPublicSelection(card: XiaomiVacuumMapCard, detail: SelectionEventDetail): void {
    card.dispatchEvent(
        new CustomEvent<SelectionEventDetail>(EVENT_PUBLIC_SELECTION, {
            bubbles: true,
            composed: true,
            detail,
        }),
    );
}

/**
 * Sends the public selection event when the card is live (attached, outside the editor, with a
 * valid config and `hass`) and its state differs from the last one sent, so the last event always
 * describes what the card shows now. Every attach and every new identity (preset, vacuum, camera)
 * is announced once, even when empty; leaving an identity with a selection clears it first.
 */
export function emitPublicSelection(card: XiaomiVacuumMapCard): void {
    const state = publicSelectionState(card);
    if (state.dispatching) return;
    let detail = nextPublicSelection(card, state);
    while (detail) {
        state.dispatching = true;
        dispatchPublicSelection(card, detail);
        state.dispatching = false;
        // A listener may have changed or detached the card.
        detail = nextPublicSelection(card, state);
    }
}

/** Sends the empty state held back by `isPresetSettled` once an update made the preset available. */
export function emitOwedPublicSelection(card: XiaomiVacuumMapCard): void {
    if (publicSelectionState(card).owed) emitPublicSelection(card);
}

/** The event that is due, recorded as sent; undefined when listeners already know the state. */
function nextPublicSelection(card: XiaomiVacuumMapCard, state: PublicSelectionState): SelectionEventDetail | undefined {
    if (
        !card.connected ||
        !state.attachSettled ||
        card.isInEditor ||
        !card.config ||
        !card.hass ||
        card.oldConfig ||
        card.configErrors.length > 0
    ) {
        return undefined;
    }
    const detail = buildSelectionEventDetail(card);
    const key = JSON.stringify(detail);
    const identityKey = JSON.stringify([
        detail.entity ?? null,
        detail.camera ?? null,
        detail.preset_index ?? null,
        detail.action_handler_id ?? null,
    ]);
    const hasSelection = detail.selection.length > 0;
    const last = state.last;
    state.owed = false;
    if (last?.key === key) return undefined;
    if (last?.hasSelection && last.identityKey !== identityKey) {
        state.last = undefined;
        return last.clearDetail;
    }
    const announced = !!last?.key && last.identityKey === identityKey;
    if (!announced && !hasSelection && !isPresetSettled(card, state)) {
        state.owed = true;
        return undefined;
    }
    state.last = { key, identityKey, hasSelection, clearDetail: { ...detail, selection: [] } };
    return detail;
}

/** False while the preset is set up, or when the next update replaces it with an available one. */
function isPresetSettled(card: XiaomiVacuumMapCard, state: PublicSelectionState): boolean {
    const preset = card.presetIndex === undefined ? undefined : getAllPresets(card)[card.presetIndex];
    return state.presetReady && !!preset && getAllAvailablePresets(card).includes(preset);
}

export function setPublicSelectionReady(card: XiaomiVacuumMapCard, ready: boolean): void {
    publicSelectionState(card).presetReady = ready;
}

/**
 * Queues the announcement of an attach. It is not sent synchronously, so a companion card attached
 * after this one in the same view is already listening; a detach cancels it.
 */
export function announcePublicSelection(card: XiaomiVacuumMapCard): void {
    card._scheduleDelayedCallback(() => {
        publicSelectionState(card).attachSettled = true;
        emitPublicSelection(card);
    }, 0);
}

/** After a detach the next attach announces again, and can still clear what was selected before. */
export function resetPublicSelection(card: XiaomiVacuumMapCard): void {
    const state = publicSelectionState(card);
    state.attachSettled = false;
    if (state.last) state.last = { ...state.last, key: "" };
}

export function selectionChanged(card: XiaomiVacuumMapCard): void {
    dropKeptUnavailableRooms(card);
    selectionChangedFeedback(card);
    emitPublicSelection(card);

    // Only the editor shows the selection; the card computes it when a run starts.
    if (card.isInEditor) {
        const { selection } = card._getSelection(card._getCurrentMode());
        dispatchEditorEvent(EVENT_SELECTION_CHANGED, {
            selection,
            entity: card.config?.entity,
            camera: card.config?.map_source?.camera,
        });
    }
}

export function drawSelection(card: XiaomiVacuumMapCard): SVGTemplateResult | null {
    switch (card._getCurrentMode()?.selectionType) {
        case SelectionType.MANUAL_RECTANGLE:
        case SelectionType.MANUAL_ROTATABLE_RECTANGLE:
            return svg`${renderActiveRunZones(card)}${card.selectedManualRectangles.map(r => r.render())}`;
        case SelectionType.PREDEFINED_RECTANGLE:
            return svg`${card.selectablePredefinedRectangles.map(r => r.render())}`;
        case SelectionType.ROOM:
            // A selected room whose id left the camera metadata is drawn too: it is the warning
            // that the run would send nothing (see `getUnsendableRoomIds`).
            // Every outline first, then every icon, label and stale marker above them, so no room's
            // border crosses a label that reaches over it.
            return svg`${[...card.selectableRooms, ...card.unavailableRooms].map(r => r.render())}${[
                ...card.selectableRooms,
                ...card.unavailableRooms,
            ].map(r => r.renderLabels())}`;
        case SelectionType.MANUAL_PATH:
            return svg`${card.selectedManualPath?.render()}`;
        case SelectionType.MANUAL_POINT:
            return svg`${card.selectedManualPoint?.render()}`;
        case SelectionType.PREDEFINED_POINT:
            return svg`${card.selectablePredefinedPoints.map(p => p.render())}`;
        default:
            return null;
    }
}

/**
 * The zones of the started run in the zone mode shown, drawn without handles or controls. A run
 * clears the selection it sent, so these are all the map shows until the vacuum is done or the user
 * starts a new zone (see `addRectangle`).
 */
function renderActiveRunZones(card: XiaomiVacuumMapCard): SVGTemplateResult[] {
    // Vacuum coordinates need the calibration; a run restored before it arrives is drawn after.
    if (!card.coordinatesConverter?.calibrated) return [];
    const rotatable = card._getCurrentMode()?.selectionType === SelectionType.MANUAL_ROTATABLE_RECTANGLE;
    return getActiveRunZones(card).map(({ zone, angle }, index) =>
        ManualRectangle.fromVacuum(zone, angle, String(index + 1), createContext(card), rotatable).renderRun(),
    );
}
