import { html, TemplateResult } from "lit";
import { forwardHaptic } from "custom-card-helpers";
import { actionHandler } from "../action-handler-directive";
import { pressable } from "../pressable-directive";
import type { PresetSelectorLabels } from "../components/preset-selector";
import { CARD_VERSION } from "../const";
import { SelectionType } from "../model/map_mode/selection-type";
import { RepeatsType } from "../model/map_mode/repeats-type";
import { feedbackAt, RUN_PLACE } from "./action-feedback";
import { busyGlyph, ControlFeedback } from "./control-feedback";
import type { XiaomiVacuumMapCard } from "../xiaomi-vacuum-map-card";
import type { CalibrationProblem } from "../model/map_objects/calibration";
import { addRectangle } from "./zones";
import { handleRunAction } from "./run";
import { selectionChanged } from "./selection";

export function createMapControls(card: XiaomiVacuumMapCard): TemplateResult[] {
    const controls: TemplateResult[] = [];
    const currentMode = card._getCurrentMode();
    if (!currentMode) {
        return [];
    }
    if (currentMode.isManualRectangleSelection()) {
        controls.push(html`
            <paper-button
                class="map-actions-item clickable ripple"
                ${pressable({ label: card._localize("controls.add_zone") })}
                @click="${(): void => addRectangle(card)}">
                <ha-icon icon="mdi:plus"></ha-icon>
            </paper-button>
        `);
    }
    if (currentMode.selectionType === SelectionType.MANUAL_PATH) {
        controls.push(html`
            <paper-button
                class="map-actions-item clickable ripple"
                ${pressable({ label: card._localize("controls.undo_point") })}
                @click="${(): void => {
                    card.selectedManualPath.removeLast();
                    forwardHaptic("selection");
                    selectionChanged(card);
                    card.requestUpdate();
                }}">
                <ha-icon icon="mdi:undo-variant"></ha-icon>
            </paper-button>
            <paper-button
                class="map-actions-item clickable ripple"
                ${pressable({ label: card._localize("controls.clear_path") })}
                @click="${(): void => {
                    card.selectedManualPath.clear();
                    forwardHaptic("selection");
                    selectionChanged(card);
                    card.requestUpdate();
                }}">
                <ha-icon icon="mdi:delete-empty"></ha-icon>
            </paper-button>
        `);
    }
    if (currentMode.repeatsType !== RepeatsType.NONE) {
        controls.push(html`
            <paper-button
                class="map-actions-item clickable ripple"
                ${pressable({ label: card._localize(["controls.repeats", "{0}", `${card.repeats}`]) })}
                @click="${(): void => {
                    card.repeats = (card.repeats % currentMode.maxRepeats) + 1;
                    selectionChanged(card);
                    forwardHaptic("selection");
                }}">
                <div>×${card.repeats}</div>
            </paper-button>
        `);
    }
    if (!currentMode.runImmediately) {
        // The run button answers on itself: a spinner while the call is out, then an icon-only
        // check, or the pill with the words of a refusal or failure (`action-feedback.ts`), whose
        // icon the button shows under it. Its hover tooltip carries the same words as its name
        // ("Start: Rooms" at rest), so it is not mistaken for an icon that starts a full clean.
        const busy = card.serviceCallInFlight;
        const message = busy ? undefined : feedbackAt(card, RUN_PLACE);
        const feedback = busy ? "busy" : message?.tone;
        const runIcon = busy ? busyGlyph() : (message?.icon ?? "mdi:play");
        const label = busy
            ? card._localize("feedback.sending")
            : ControlFeedback.spoken(message) || card._localize(["controls.run", "{0}", currentMode.name]);
        controls.push(html`
            <paper-button
                class="map-actions-item main clickable ripple ${feedback ? `run-${feedback}` : ""}"
                role="button"
                tabindex="0"
                aria-busy="${busy ? "true" : "false"}"
                aria-label="${label}"
                title="${label}"
                @action="${handleRunAction(card)}"
                .actionHandler="${actionHandler({
                    hasHold: true,
                    // The debug double tap (the preset's config) is bound only with `debug: true`,
                    // where a tap sends nothing: a double tap holds every tap back 250 ms.
                    hasDoubleClick: card.config?.debug === true,
                })}">
                <ha-icon class="run-icon" icon="${runIcon}"></ha-icon>
                ${
                    feedback
                        ? ""
                        : html`<ha-icon
                          icon="${currentMode.icon}"
                          style="position: absolute; transform: scale(0.5) translate(15px, -20px)"></ha-icon>`
                }
            </paper-button>
        `);
    }

    return controls;
}

const presetLabels = new WeakMap<XiaomiVacuumMapCard, PresetSelectorLabels>();

/**
 * The preset selector's names for a screen reader, in the card's language. The same object while
 * the words stay the same, so the selector does not render again for nothing.
 */
export function presetSelectorLabels(card: XiaomiVacuumMapCard, presetName: string): PresetSelectorLabels {
    const labels: PresetSelectorLabels = {
        previous: card._localize("controls.previous_preset"),
        next: card._localize("controls.next_preset"),
        activate: presetName.trim()
            ? card._localize(["controls.activate_preset", "{0}", presetName])
            : card._localize("controls.activate_preset_unnamed"),
    };
    const last = presetLabels.get(card);
    if (last && last.previous === labels.previous && last.next === labels.next && last.activate === labels.activate)
        return last;
    presetLabels.set(card, labels);
    return labels;
}

/** The errors each card last showed and how; `setConfig` replaces the list when it validates again. */
const shownConfigErrors = new WeakMap<XiaomiVacuumMapCard, { errors: string[]; result: TemplateResult }>();

/** The error card for the config's errors, logged and built once per validated config, not per render. */
export function showConfigErrors(card: XiaomiVacuumMapCard, errors: string[]): TemplateResult {
    const shown = shownConfigErrors.get(card);
    if (shown?.errors === errors) return shown.result;
    const result = buildConfigErrors(card, errors);
    shownConfigErrors.set(card, { errors, result });
    return result;
}

function buildConfigErrors(card: XiaomiVacuumMapCard, errors: string[]): TemplateResult {
    errors.forEach(e => console.error(e));
    const errorCard = document.createElement("hui-error-card");
    try {
        errorCard.setConfig({
            type: "error",
            error: errors[0],
            origConfig: card.config,
        });
        return html` ${errorCard} `;
    } catch {
        return html`
            <pre style="padding: 10px; background-color: red;">${errors[0]}</pre>
        `;
    }
}

export function showOldConfig(card: XiaomiVacuumMapCard): TemplateResult {
    return html`
        <hui-warning>
            <h1>Xiaomi Vacuum Map Card ${CARD_VERSION}</h1>
            <p>${card._localize("common.old_configuration")}</p>
            <p>
                <a
                    href="https://github.com/PiotrMachowski/lovelace-xiaomi-vacuum-map-card#migrating-from-v1xx"
                    target="_blank"
                    >${card._localize("common.old_configuration_migration_link")}</a
                >
            </p>
        </hui-warning>
    `;
}

export function showInvalidEntities(card: XiaomiVacuumMapCard, entities: string[]): TemplateResult {
    return html`
        <hui-warning>
            <h1>${card._localize("validation.invalid_entities")}</h1>
            <ul>
                ${entities.map(
                    e =>
                        html` <li>
                        <pre>${e}</pre>
                    </li>`,
                )}
            </ul>
        </hui-warning>
    `;
}

/**
 * The card has no usable calibration. The second line says why (`calibrationProblem`): a source with
 * no value yet calls for waiting, a broken one for fixing it. It wraps like the stale-room warning,
 * so a long entity id stays readable at phone width.
 */
export function showInvalidCalibrationWarning(card: XiaomiVacuumMapCard): TemplateResult {
    const reason = card.calibrationProblem ? describeCalibrationProblem(card, card.calibrationProblem) : undefined;
    return html`
        <hui-warning class="calibration-warning">
            <span class="calibration-warning-text">${card._localize("validation.invalid_calibration")}</span>
            ${reason ? html`<span class="calibration-warning-text calibration-warning-reason">${reason}</span>` : null}
        </hui-warning>
    `;
}

function describeCalibrationProblem(card: XiaomiVacuumMapCard, problem: CalibrationProblem): string {
    const text = (key: string, first: string | number = "", second: string | number = ""): string =>
        card._localize([`validation.calibration.${key}`, "{0}", `${first}`]).replace("{1}", () => `${second}`);
    switch (problem.reason) {
        case "no_value":
            if (problem.missing) return text("not_found", problem.entity);
            if (problem.state) return text("no_state", problem.entity, problem.state);
            return text("no_attribute", problem.entity, problem.attribute ?? "");
        case "not_json":
            return text("not_json", problem.source);
        case "not_list":
            return text("not_list", problem.source);
        case "count":
            return text("count", problem.count);
        case "point":
            return problem.missing
                ? text("point_missing", problem.index, problem.field)
                : text("point_not_number", problem.index, problem.field);
    }
    return problem.side ? text(`collinear_${problem.side}`) : text("degenerate");
}

/**
 * Selected areas Home Assistant has no segments for (issue #120): `vacuum.clean_area` would clean the
 * other areas and fail on these with `areas_not_mapped`. Shown while they are selected, before the
 * run; the run still sends them, because which areas are sent is the user's choice, not the card's.
 * It wraps like the stale-room warning.
 */
export function showUnmappedAreasWarning(card: XiaomiVacuumMapCard, areaIds: string[]): TemplateResult {
    const message = card._localize(["validation.areas_not_mapped", "{0}", areaIds.join(", ")]);
    return html`
        <hui-warning class="room-config-warning area-mapping-warning">
            <span class="room-config-warning-text">${message}</span>
        </hui-warning>
    `;
}

/**
 * The preset's generated icons and tiles (and with them its generated run controls) could not be
 * loaded. Not caused by a tap, so it belongs with the card's other warnings rather than on a
 * control; it stays until a later generation succeeds (a registry update or a preset switch).
 */
export function showGenerationFailedWarning(card: XiaomiVacuumMapCard): TemplateResult {
    return html`
        <hui-warning class="room-config-warning generation-warning">
            <span class="room-config-warning-text">${card._localize("popups.generation_failed")}</span>
        </hui-warning>
    `;
}

/**
 * A ROOM selection that would send an empty room list: the selected rooms are no longer on the
 * camera map, so the run button would call the service with nothing to clean. The rooms are drawn
 * stale (see `Room`), and this warning says why the run is refused. The stale configured-id warning
 * (`validation.stale_rooms`) keeps its place; this one covers rooms picked from the metadata, which
 * have no configured id to audit.
 */
export function showUnsendableRoomsWarning(card: XiaomiVacuumMapCard, roomIds: string[]): TemplateResult {
    return html`
        <hui-warning class="room-selection-warning">
            ${card._localize(["validation.rooms_unavailable", "{0}", roomIds.join(", ")])}
        </hui-warning>
    `;
}

/**
 * The warning that names the configured ROOM ids the camera no longer reports (issue #928). An id
 * that is a Home Assistant area is never named (issue #120).
 *
 * The message is a block of its own instead of a bare text node: a `hui-warning` lays its slot out
 * on a single line (Home Assistant 2026.11 sets `white-space: nowrap` and an ellipsis on the alert's
 * header), so in a narrow card the sentence was cut after the first stale id. The card's stylesheet
 * makes `.room-config-warning-text` wrap, which keeps every id readable at phone width and in a
 * narrow sections cell.
 */
export function showStaleRoomsWarning(
    card: XiaomiVacuumMapCard,
    staleRoomIds: string[],
    targetsAreas = false,
): TemplateResult {
    // In a mode that cleans Home Assistant areas (#120), a stale id is either a deleted area or a
    // segment the camera no longer reports; the card cannot tell which, so the message names both.
    const key = targetsAreas ? "validation.stale_rooms_or_areas" : "validation.stale_rooms";
    const message = card._localize([key, "{0}", staleRoomIds.join(", ")]);
    return html`
        <hui-warning class="room-config-warning">
            <span class="room-config-warning-text">${message}</span>
        </hui-warning>
    `;
}
