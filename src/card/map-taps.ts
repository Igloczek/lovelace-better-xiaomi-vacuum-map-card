import { forwardHaptic } from "custom-card-helpers";
import { SelectionType } from "../model/map_mode/selection-type";
import { ManualPoint } from "../model/map_objects/manual-point";
import { getMousePosition } from "../pointer";
import { stopEvent } from "../utils";
import type { XiaomiVacuumMapCard } from "../xiaomi-vacuum-map-card";
import { createContext, runImmediately, selectionChanged } from "./selection";

/**
 * Taps on the map that add a point or a path vertex. A tap is a primary press released without a
 * drag in between: a drag moves the selected rectangles instead.
 */
export function mapPressStarted(card: XiaomiVacuumMapCard, event: PointerEvent | MouseEvent | TouchEvent): void {
    if (event instanceof MouseEvent && event.button !== 0) {
        return;
    }
    card.shouldHandleMouseUp = true;
}

export function mapPressMoved(card: XiaomiVacuumMapCard, event: MouseEvent | TouchEvent): void {
    if ((<Element>event.target).classList.contains("draggable")) {
        return;
    }
    card.selectedManualRectangles.filter(r => r.isSelected()).forEach(r => r.externalDrag(event));
    card.shouldHandleMouseUp = false;
}

export async function mapPressEnded(
    card: XiaomiVacuumMapCard,
    event: PointerEvent | MouseEvent | TouchEvent,
): Promise<void> {
    const currentMode = card._getCurrentMode();
    // A tap is kept in vacuum coordinates, so it needs the calibration (the map shows a warning without it).
    const calibrated = !!card.coordinatesConverter?.calibrated;
    if (!(event instanceof MouseEvent && event.button !== 0) && card.shouldHandleMouseUp && currentMode && calibrated) {
        const { x, y } = getMousePosition(event, card._getSvgWrapper(), 1);
        switch (currentMode.selectionType) {
            case SelectionType.MANUAL_PATH:
                forwardHaptic("selection");
                card.selectedManualPath.addPoint(x, y);
                selectionChanged(card);
                break;
            case SelectionType.MANUAL_POINT:
                forwardHaptic("selection");
                card.selectedManualPoint = new ManualPoint(x, y, createContext(card));
                selectionChanged(card);
                if (card._getCurrentMode()?.runImmediately ?? false) {
                    await runImmediately(card);
                }
                break;
            default:
                return;
        }
        stopEvent(event);
        card.requestUpdate();
    }
    card.shouldHandleMouseUp = false;
}
