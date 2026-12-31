import { forwardHaptic } from "custom-card-helpers";
import { ManualRectangle } from "../model/map_objects/manual-rectangle";
import { MapMode } from "../model/map_mode/map-mode";
import { SelectionType } from "../model/map_mode/selection-type";
import type { XiaomiVacuumMapCard } from "../xiaomi-vacuum-map-card";
import { dismissActiveRoomRun, getActiveRunZones, isActiveZoneRunShownLocked } from "./active-run";
import { calculateBasicScale } from "./map-view";
import { createContext, selectionChanged } from "./selection";

/**
 * Puts one zone on the map when a zone mode starts a fresh selection, so the user sees what to
 * drag instead of an empty map with a `+` they have to find first (upstream starts empty). The `+`
 * adds further zones. The zone is placed once per fresh selection: a mode or preset switch, the
 * clear action and a run with `clean_selection_on_start` start one; a rebuild keeps the user's
 * zones, and a zone the user deleted stays deleted until the next fresh selection.
 *
 * The zone is sized from the rendered map, so it waits until the image is measured and the
 * calibration is valid; the image load calls this again.
 */
export function placeDefaultRectangle(card: XiaomiVacuumMapCard): void {
    if (card.defaultRectanglePending !== true) return;
    const mode = card._getCurrentMode();
    if (!mode?.isManualRectangleSelection() || card.selectedManualRectangles.length > 0) {
        card.defaultRectanglePending = false;
        return;
    }
    // A started zone run holds the map: the default zone waits until the run is over or dismissed.
    if (getActiveRunZones(card).length > 0) return;
    if (!card.coordinatesConverter?.calibrated) return;
    calculateBasicScale(card);
    if (!((card.realImageWidth ?? 0) > 0) || !((card.realImageHeight ?? 0) > 0) || !(card.realScale > 0)) return;
    card.defaultRectanglePending = false;
    pushRectangle(card, mode);
    selectionChanged(card);
    card.requestUpdate();
}

export function addRectangle(card: XiaomiVacuumMapCard): void {
    // While the vacuum works through the zone run shown, a new zone is refused, as a room tap is
    // during a room run. Before the start is reported, or while paused, it replaces the run.
    if (isActiveZoneRunShownLocked(card)) {
        forwardHaptic("failure");
        return;
    }
    dismissActiveRoomRun(card);
    const currentMode = card._getCurrentMode();
    calculateBasicScale(card);
    if (!currentMode || card.selectedManualRectangles.length >= currentMode.maxSelections) {
        forwardHaptic("failure");
        return;
    }
    // The user chose their zones; a late image load must not add the default one on top.
    card.defaultRectanglePending = false;
    pushRectangle(card, currentMode);
    selectionChanged(card);
    forwardHaptic("selection");
    card.requestUpdate();
}

/** A new zone a third of the visible map in size, a third of the way in from its top left. */
function pushRectangle(card: XiaomiVacuumMapCard, currentMode: MapMode): void {
    const preset = card._getCurrentPreset();
    if (!preset) return;
    const marginTop = preset.map_source.crop?.top ?? 0;
    const marginBottom = preset.map_source.crop?.bottom ?? 0;
    const marginLeft = preset.map_source.crop?.left ?? 0;
    const marginRight = preset.map_source.crop?.right ?? 0;
    // An image not measured yet gives NaN sizes, as it always has.
    const actualHeight = (card.realImageHeight ?? NaN) * card.realScale - marginTop - marginBottom;
    const actualWidth = (card.realImageWidth ?? NaN) * card.realScale - marginLeft - marginRight;
    const name = (card.selectedManualRectangles.length + 1).toString();
    const x = (actualWidth / 3 + marginLeft - card.mapX) / card.mapScale;
    const y = (actualHeight / 3 + marginTop - card.mapY) / card.mapScale;
    const width = actualWidth / 3 / card.mapScale;
    const height = actualHeight / 3 / card.mapScale;
    const rotatable = currentMode.selectionType === SelectionType.MANUAL_ROTATABLE_RECTANGLE;
    card.selectedManualRectangles.push(new ManualRectangle(x, y, width, height, name, createContext(card), rotatable));
}
