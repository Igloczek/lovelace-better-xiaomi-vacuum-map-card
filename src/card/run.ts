import { ActionHandlerEvent, forwardHaptic } from "custom-card-helpers";
import { ActionHandlerFunction, CardPresetConfig, VariablesStorage } from "../types/types";
import type { HomeAssistantFixed } from "../types/fixes";
import type { MapMode } from "../model/map_mode/map-mode";
import { EVENT_SERVICE_CALL, EVENT_SERVICE_CALL_GET } from "../const";
import { dispatchEditorEvent, isRequestFor, readEditorEvent } from "./editor-protocol";
import { getShownMap, prepareActiveRoomRun, startActiveRoomRun } from "./active-run";
import { AMBIGUOUS_RUN_MAP, UNKNOWN_RUN_FLOOR } from "../model/active-room-run";
import type { ServiceCall } from "../model/map_mode/service-call";
import { SelectionType } from "../model/map_mode/selection-type";
import type { XiaomiVacuumMapCard } from "../xiaomi-vacuum-map-card";
import { errorMessage } from "../utils";
import { copyMessage } from "../clipboard";
import {
    dismissFeedbackAt,
    FailureReport,
    FeedbackPlace,
    MAP_PLACE,
    reportFailure,
    reportFeedback,
    RUN_PLACE,
    activateFeedbackAt,
    ACTION_REFUSAL_MS,
    showActionFeedback,
} from "./action-feedback";
import {
    clearRoomSelection,
    rebuildSelection,
    getUsableSelectedRooms,
    selectionChanged,
    setCurrentMode,
} from "./selection";
import { ACTIVITY_SUCCESS_MS, ActivityHandle, beginActivity } from "./control-activity";
import { getUnsendableRoomIds } from "./rooms";
import { getCameraReportedMapId } from "./map-view";

/** How long the run button keeps its icon-only success (a check), in ms: every control's. */
export const RUN_FEEDBACK_MS = ACTIVITY_SUCCESS_MS;

/**
 * How long after a tap that sent a run the run button ignores another tap, in ms: the second tap of
 * a double tap (a common double-click interval). Counted from the tap, so it never delays a run; a
 * call Home Assistant answers at once would otherwise let that second tap send the run again.
 */
export const RUN_REPEAT_GUARD_MS = 500;

/**
 * Where a run's result is shown: on the run button, or, in a `run_immediately` mode (which has no
 * run button: the tap on the map runs), in the map's pill.
 */
function runPlace(card: XiaomiVacuumMapCard): FeedbackPlace {
    return card._getCurrentMode()?.runImmediately ? MAP_PLACE : RUN_PLACE;
}

/** Why a run was refused, as the run button or the map's pill says it. */
type Refusal = "no_selection" | "vacuum_unavailable" | "rooms_unavailable";

const REFUSALS: Record<Refusal, { tone: "neutral" | "failure"; icon: string; title: string }> = {
    // Guidance, not an error: the run button's own surface and an information icon.
    no_selection: { tone: "neutral", icon: "mdi:information-outline", title: "feedback.select_first" },
    vacuum_unavailable: { tone: "failure", icon: "mdi:close", title: "feedback.vacuum_unavailable" },
    rooms_unavailable: { tone: "failure", icon: "mdi:close", title: "feedback.rooms_unavailable" },
};

function refuse(card: XiaomiVacuumMapCard, refusal: Refusal): void {
    const { tone, icon, title } = REFUSALS[refusal];
    reportFeedback(card, runPlace(card), { tone, icon, title: card._localize(title), duration: ACTION_REFUSAL_MS });
}

/** A run's failure (Home Assistant rejected it, or its template could not be rendered). */
function sendFailure(card: XiaomiVacuumMapCard): FailureReport {
    return { place: runPlace(card), title: card._localize("feedback.send_failed") };
}

/**
 * Refuses a run while the preset's vacuum is missing or `unavailable` (offline, a dead battery after
 * a failed dock). Home Assistant skips an unavailable entity without an error, so the call would
 * "succeed", the card would report success, clear the selection and show a run that never started.
 * `unknown` is not refused: the entity is available and Home Assistant still delivers the call.
 * Returns true when the run was refused.
 */
function refuseUnavailableVacuum(card: XiaomiVacuumMapCard): boolean {
    const entity = card._getCurrentPreset()?.entity;
    const state = entity === undefined ? undefined : card.hass?.states?.[entity];
    if (state && state.state !== "unavailable") return false;
    refuse(card, "vacuum_unavailable");
    return true;
}

/**
 * Whether a ROOM run's selected rooms would reach the service call as an empty room list. The
 * card's warning names the ids; the refusal is the feedback at the moment of the tap, so the run
 * never appears to have been sent.
 */
function hasUnsendableRoomSelection(card: XiaomiVacuumMapCard, mode: MapMode | undefined): boolean {
    return getUnsendableRoomIds(card, mode).length > 0;
}

/**
 * The visual editor's "copy service call" (only the editor's preview cards listen for it, and only
 * the card the request names answers): the call, or why there is none, goes back to the editor in
 * `EVENT_SERVICE_CALL` (`serviceCall` or `error`, with the request id), and the editor says it next
 * to its button. The card itself shows nothing.
 */
export async function handleServiceCallGet(card: XiaomiVacuumMapCard, e?: Event): Promise<void> {
    const request = e ? readEditorEvent(EVENT_SERVICE_CALL_GET, e) : {};
    // A card attached before its config has no call to show.
    if (!card.config || !isRequestFor(request, card.config.entity, card.config.map_source?.camera)) return;
    const currentPreset = card._getCurrentPreset();
    const currentMode = card._getCurrentMode();
    const answer = (detail: { serviceCall?: string; error?: string }): void => {
        dispatchEditorEvent(EVENT_SERVICE_CALL, { ...detail, requestId: request.requestId });
    };
    if (hasUnsendableRoomSelection(card, currentMode)) {
        answer({ error: card._localize("feedback.rooms_unavailable") });
        return;
    }
    const { selection, variables } = card._getSelection(currentMode);
    // Modes are built from a preset once hass is there; without them there is nothing selected.
    const hass = card.hass;
    if (selection.length === 0 || !currentMode || !currentPreset || !hass) {
        answer({ error: card._localize("feedback.select_first") });
        return;
    }
    let serviceCalls: ServiceCall[];
    try {
        serviceCalls = await currentMode.getServiceCalls(hass, currentPreset.entity, selection, card.repeats, {
            ...card.internalVariables,
            ...variables,
        });
    } catch (e) {
        answer({ error: `${card._localize("feedback.send_failed")}: ${errorMessage(e)}` });
        return;
    }
    answer({ serviceCall: JSON.stringify(serviceCalls.length === 1 ? serviceCalls[0] : serviceCalls, null, 2) });
}

const pendingMaps = new WeakMap<
    XiaomiVacuumMapCard,
    {
        origin: ReturnType<typeof getShownMap>;
        lastFloor?: string;
        leftCamera: boolean;
    }
>();

export function updatePendingRunMap(card: XiaomiVacuumMapCard): void {
    const pending = pendingMaps.get(card);
    if (!pending) return;
    const { origin } = pending;
    if (!origin.camera) return;
    const visible = card._getCurrentPreset()?.map_source.camera === origin.camera;
    if (!visible) pending.leftCamera = true;
    const floor = getCameraReportedMapId(card._hass?.states[origin.camera]?.attributes);
    if (!floor || floor === pending.lastFloor) return;
    const previous = pending.lastFloor;
    pending.lastFloor = floor;
    // A first report from a camera we already left cannot identify the submitted floor.
    if (!previous) {
        if (!pending.leftCamera) origin.mapId = floor;
        return;
    }
    const mode = card._getCurrentMode();
    if (visible && mode?.selectionType === SelectionType.ROOM && !mode.hasPredefinedRooms()) {
        clearRoomSelection(card);
        rebuildSelection(card);
    }
}

export async function runSelection(card: XiaomiVacuumMapCard, debug: boolean): Promise<void> {
    const currentPreset = card._getCurrentPreset();
    const currentMode = card._getCurrentMode();
    const { presetIndex, selectedMode, selectionRevision } = card;
    // One run at a time, from the first tap until Home Assistant answered: a templated mode
    // renders through the websocket first, so a guard placed after the render would let a quick
    // second tap render and send the same run again once the first call finished. The spinning
    // run button already says a run is out, so the second tap is ignored without a word.
    const showOnly = debug || (card.config?.debug ?? false);
    if (!showOnly && card.serviceCallInFlight) return;
    // The second tap of a double tap on the run button. Placed after `activateFeedbackAt` (in
    // `runAction`), so a tap on a quick failure still opens its reason; a `run_immediately` map tap
    // is a new selection and is never held back.
    if (
        !showOnly &&
        !currentMode?.runImmediately &&
        card.lastRunSentAt !== undefined &&
        Date.now() - card.lastRunSentAt < RUN_REPEAT_GUARD_MS
    )
        return;
    // A ROOM mode whose whole selection is unavailable sends nothing: refuse before the template
    // render or the service call, and keep the selection so the user can see what happened.
    if (hasUnsendableRoomSelection(card, currentMode)) {
        refuse(card, "rooms_unavailable");
        return;
    }
    const { selection, variables } = card._getSelection(currentMode);
    // Modes are built from a preset once hass is there, so a mode without either cannot happen;
    // the check narrows them.
    const hass = card.hass;
    const nothingSelected = selection.length === 0 || !currentMode || !currentPreset || !hass;
    if (nothingSelected) {
        // Said after the reset below, which gives a zone mode its default zone back: the hint is
        // about the selection the user now sees.
    } else {
        // Showing the call (hold, `debug`) sends nothing, so it works while the vacuum is offline.
        if (!showOnly && refuseUnavailableVacuum(card)) return;
        const place = runPlace(card);
        // A run_immediately tap has no run button: the map's pill says "Sending…" past the busy
        // delay and "Sent" once accepted, the run button's words (`control-activity.ts`).
        let activity: ActivityHandle | undefined;
        if (!showOnly) {
            card.serviceCallInFlight = true;
            if (place.kind === "run") card.lastRunSentAt = Date.now();
            // The spinner replaces an older message on the run button.
            dismissFeedbackAt(card, place);
            if (place.kind === "map") activity = beginActivity(card, place, { variant: "run" });
        }
        let sent = false;
        try {
            sent = await sendSelection(card, hass, currentPreset, currentMode, selection, variables, showOnly);
        } finally {
            if (!showOnly) {
                pendingMaps.delete(card);
                card.serviceCallInFlight = false;
            }
        }
        if (!sent) {
            activity?.failed();
            return;
        }
        // Showing the call ran nothing: the selection stays, so a tap after it runs what was shown.
        if (showOnly) return;
        // Accepted: an icon-only check on the run button for a moment. It replaces an older refusal.
        if (activity) {
            activity.accepted();
        } else if (!showOnly) {
            showActionFeedback(card, place, {
                tone: "success",
                icon: "mdi:check",
                title: "",
                duration: RUN_FEEDBACK_MS,
            });
        }
    }
    // Switching away and back starts a fresh selection even when both indices match again.
    const sameMode = card.presetIndex === presetIndex && card.selectedMode === selectedMode;
    if (sameMode && card.selectionRevision === selectionRevision && (currentPreset?.clean_selection_on_start ?? true)) {
        setCurrentMode(card, card.selectedMode);
    }
    selectionChanged(card);
    if (nothingSelected) refuse(card, "no_selection");
}

/**
 * Builds (and renders) the service call and sends it, or only shows it when `showOnly`. Resolves to
 * whether the run went through; on a failure the run button (or the map's pill) says why and the
 * selection stays for another attempt.
 */
async function sendSelection(
    card: XiaomiVacuumMapCard,
    hass: HomeAssistantFixed,
    preset: CardPresetConfig,
    currentMode: MapMode,
    selection: unknown[],
    variables: VariablesStorage,
    showOnly: boolean,
): Promise<boolean> {
    const entity = preset.entity;
    // `runSelection` refuses a ROOM selection that would send nothing before it gets here, and an
    // empty `selection` takes the `no_selection` path, so a ROOM run always carries a room id.
    const runRoomIds =
        currentMode.selectionType === SelectionType.ROOM
            ? getUsableSelectedRooms(card, currentMode).map(room => String(room.toVacuum()))
            : [];
    // A zone run is shown on the map in place of the selection it clears, so the map shows the sent
    // zones, not a new editable one; taken before the template render awaits, as the room ids are.
    // A selection that stays (`clean_selection_on_start: false`) is the run's area already.
    const runZones =
        currentMode.isManualRectangleSelection() && (preset.clean_selection_on_start ?? true)
            ? card.selectedManualRectangles.map(r => ({ zone: r.vacuumZone, angle: r.angle }))
            : [];
    // Another preset can be opened during the template render; the run belongs to this map.
    const shownMap = getShownMap(card);
    const pending = { origin: shownMap, lastFloor: shownMap.mapId, leftCamera: false };
    if (!showOnly) pendingMaps.set(card, pending);
    let serviceCalls: ServiceCall[];
    try {
        serviceCalls = await currentMode.getServiceCalls(hass, entity, selection, card.repeats, {
            ...card.internalVariables,
            ...variables,
        });
    } catch (e) {
        reportFailure(card, sendFailure(card), errorMessage(e));
        return false;
    }
    if (showOnly) {
        await showCopied(card, serviceCalls.length === 1 ? serviceCalls[0] : serviceCalls, "call");
        return true;
    }
    // The run's baseline is the state shown when the call goes out, not when it is answered.
    const run =
        runRoomIds.length > 0
            ? prepareActiveRoomRun(card, entity, runRoomIds, currentMode, undefined, shownMap)
            : runZones.length > 0
              ? prepareActiveRoomRun(card, entity, [], currentMode, runZones, shownMap)
              : undefined;
    // A sequence goes out one call at a time, each after Home Assistant accepted the one before; a
    // failed step stops the rest, so a vacuum never gets a start without the zone it was given.
    for (const serviceCall of serviceCalls) {
        const accepted = await callServiceReported(
            card,
            sendFailure(card),
            serviceCall.domain,
            serviceCall.service,
            serviceCall.serviceData,
            serviceCall.target,
        );
        if (!accepted) return false;
    }
    // Accepted: the run button shows it (a check), right where the user tapped.
    forwardHaptic("success");
    if (run) {
        if (shownMap.mapId === undefined && pending.lastFloor !== undefined) run.map = AMBIGUOUS_RUN_MAP;
        else if (shownMap.camera) run.mapId = shownMap.mapId ?? UNKNOWN_RUN_FLOOR;
        startActiveRoomRun(card, run);
    }
    return true;
}

/**
 * Calls a Home Assistant service and resolves to whether it was accepted. A rejection, or a
 * `callService` that throws before returning a promise, is shown on the card where `report` says
 * (the control that started it), and never rejects, so no caller can drop the error on the floor.
 * Every service call the card makes goes through it or through `callServiceForReason`. Home
 * Assistant's own failure notification is turned off (`notifyOnError`), so a failure is reported
 * once, with Home Assistant's translated message when the error carries one. An accepted call takes
 * away an older failure of the same control.
 */
export async function callServiceReported(
    card: XiaomiVacuumMapCard,
    report: FailureReport,
    domain: string,
    service: string,
    serviceData?: Record<string, unknown>,
    target?: Record<string, unknown>,
): Promise<boolean> {
    const failure = await callServiceForReason(card, domain, service, serviceData, target);
    if (failure === undefined) {
        dismissFeedbackAt(card, report.place);
        return true;
    }
    reportFailure(card, report, failure);
    return false;
}

/**
 * Calls a Home Assistant service for a control that reports its own outcome on itself. Resolves to
 * undefined when the call was accepted, or to the reason it failed (Home Assistant's translated
 * message when the error carries one); never rejects, and shows nothing.
 */
export async function callServiceForReason(
    card: XiaomiVacuumMapCard,
    domain: string,
    service: string,
    serviceData?: Record<string, unknown>,
    target?: Record<string, unknown>,
): Promise<string | undefined> {
    try {
        const callService = card.hass?.callService as CallServiceWithNotify | undefined;
        if (!callService) throw new Error("Home Assistant is not connected");
        await callService(domain, service, serviceData, target, false);
        return undefined;
    } catch (e) {
        console.error(`Service call ${domain}.${service} failed`, serviceData, e);
        return await serviceErrorMessage(card, e);
    }
}

/** `hass.callService` with the frontend's `notifyOnError` argument (Home Assistant 2023.x+). */
type CallServiceWithNotify = (
    domain: string,
    service: string,
    serviceData?: Record<string, unknown>,
    target?: Record<string, unknown>,
    notifyOnError?: boolean,
) => Promise<unknown>;

interface TranslatedServiceError {
    translation_domain?: string;
    translation_key?: string;
    translation_placeholders?: Record<string, string>;
}

/** The message Home Assistant's own notification would show: the translated exception, if any. */
async function serviceErrorMessage(card: XiaomiVacuumMapCard, e: unknown): Promise<string> {
    const error = (e ?? {}) as TranslatedServiceError;
    const load = (
        card.hass as unknown as {
            loadBackendTranslation?: (
                category: string,
                integration?: string,
            ) => Promise<(key: string, placeholders?: Record<string, string>) => string>;
        }
    ).loadBackendTranslation;
    if (error.translation_domain && error.translation_key && typeof load === "function") {
        try {
            const localize = await load.call(card.hass, "exceptions", error.translation_domain);
            const translated = localize(
                `component.${error.translation_domain}.exceptions.${error.translation_key}.message`,
                error.translation_placeholders,
            );
            if (translated) return translated;
        } catch {
            // Fall back to the raw message below.
        }
    }
    return errorMessage(e);
}

export function handleRunAction(card: XiaomiVacuumMapCard): ActionHandlerFunction {
    // `runSelection` reports its own failures, so the action handler drops the promise.
    return (ev?: ActionHandlerEvent): void => void runAction(card, ev);
}

async function runAction(card: XiaomiVacuumMapCard, ev?: ActionHandlerEvent): Promise<void> {
    if (card.hass && ev?.detail?.action) {
        // A tap on a run button that says why a run failed opens the reason, or dismisses it; it
        // never runs again by itself.
        if (activateFeedbackAt(card, RUN_PLACE)) return;
        switch (ev.detail.action) {
            case "tap":
                await runSelection(card, false);
                break;
            case "hold":
                await runSelection(card, true);
                break;
            case "double_tap":
                // Bound only with `debug: true` (`render.ts`): the preset this card runs.
                await showCopied(
                    card,
                    { ...card._getCurrentPreset(), additional_presets: undefined, title: undefined, type: undefined },
                    "preset",
                );
                break;
        }
    }
}

/**
 * The run button's debug output (a hold, a `debug: true` tap or double tap): copies the JSON and says
 * so on the button, with the JSON behind its chevron. When the browser refused the copy (no user
 * gesture left after a template render, a WebKit app) the button says that and opens the JSON at
 * once, to be selected by hand. Logged to the console as well, for developers.
 */
async function showCopied(card: XiaomiVacuumMapCard, value: unknown, what: "call" | "preset"): Promise<void> {
    const code = JSON.stringify(value, null, 2);
    console.log(code);
    const copied = await copyMessage(code);
    forwardHaptic(copied ? "success" : "warning");
    showActionFeedback(
        card,
        RUN_PLACE,
        {
            tone: "neutral",
            icon: copied ? "mdi:content-copy" : "mdi:code-json",
            title: card._localize(`feedback.${what}_${copied ? "copied" : "not_copied"}`),
            code,
            duration: ACTION_REFUSAL_MS,
        },
        !copied,
    );
}
