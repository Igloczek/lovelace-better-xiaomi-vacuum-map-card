import {
    advanceLivePath,
    classifiedTrack,
    isRunState,
    LIVE_PATH_MAX_POINTS,
    LivePathTrack,
    loadLivePath,
    pendingTrack,
    recordedRunEnd,
    saveLivePath,
} from "../model/live-path";
import type { XiaomiVacuumMapCard } from "../xiaomi-vacuum-map-card";
import { restorePosition, timestamp } from "./live-path-position";

// A write for any vacuum reparses every track in the shared storage entry.
export function sameTrack(a: LivePathTrack | undefined, b: LivePathTrack | undefined): boolean {
    if (a === b) return true;
    if (
        !a ||
        !b ||
        a.vacuumState !== b.vacuumState ||
        a.seenAt !== b.seenAt ||
        a.lastRunEnd !== b.lastRunEnd ||
        a.positionAt !== b.positionAt ||
        JSON.stringify(a.pending) !== JSON.stringify(b.pending)
    )
        return false;
    return (
        a.points.length === b.points.length &&
        a.points.every(([x, y], i) => x === b.points[i][0] && y === b.points[i][1])
    );
}

/** A lookup that decides whether a run ended between the stored track and the vacuum state shown now. */
export interface PendingHistory {
    key: string;
    stored: LivePathTrack;
    unsavedBase?: LivePathTrack;
    legacy?: LivePathTrack;
    retryBoundary?: number;
    start: number;
    end: number;
}

export const pendingHistory = new WeakMap<XiaomiVacuumMapCard, PendingHistory>();

async function vacuumHistory(card: XiaomiVacuumMapCard, entity: string, start: number, end: number): Promise<unknown> {
    const query = new URLSearchParams({ filter_entity_id: entity, end_time: new Date(end).toISOString() });
    const path = `history/period/${new Date(start).toISOString()}?${query}&no_attributes&skip_initial_state`;
    try {
        return await card._hass?.callApi("GET", path);
    } catch {
        // Recorder can be disabled or inaccessible. A gap alone cannot distinguish a pause from a new run.
        return undefined;
    }
}

export function reconcileHistory(pending: PendingHistory, current: LivePathTrack | undefined): boolean {
    const { stored, start, end } = pending;
    if (sameTrack(current, stored) || (sameTrack(current, pending.unsavedBase) && pending.unsavedBase)) return true;
    // A peer without Recorder access may have saved the identical continuation as final.
    if (stored.pending && sameTrack(current, classifiedTrack(stored))) return true;
    if (!current) return false;
    if (current.pending?.start === start && current.pending.end === end) {
        pending.unsavedBase = undefined;
        pending.legacy = undefined;
        pending.stored = current;
        return true;
    }
    return false;
}

/** Legacy writers strip timestamps and thin a full track on append. Matching points only identify a candidate. */
function legacyAppend(stored: LivePathTrack, current: LivePathTrack | undefined) {
    if (
        !current ||
        current.pending ||
        current.seenAt !== undefined ||
        !stored.points.length ||
        !isRunState(current.vacuumState) ||
        stored.vacuumState !== current.vacuumState
    )
        return undefined;
    const prefix =
        stored.points.length === LIVE_PATH_MAX_POINTS && current.points.length < stored.points.length
            ? stored.points.filter((_, i) => i % 2 === 0)
            : stored.points;
    if (
        prefix.length > current.points.length ||
        !prefix.every(([x, y], i) => current.points[i][0] === x && current.points[i][1] === y)
    )
        return undefined;
    return current.points.slice(prefix.length);
}

// A persisted continuation still needs validation after a reload or a change of state.
export function acceptCandidate(pending: PendingHistory, current: LivePathTrack | undefined): boolean {
    const appended = legacyAppend(pending.legacy ?? pending.stored, current);
    if (!appended) return false;
    pending.legacy = current;
    for (const [x, y] of appended) {
        const previous = pending.stored;
        const next = advanceLivePath(previous, { x, y }, previous.vacuumState, previous.seenAt)!;
        pending.stored = pendingTrack({ ...next, pending: previous.pending }, { x, y }, pending.start, pending.end);
    }
    const interval = pending.stored.pending;
    if (interval) pending.stored = { ...pending.stored, pending: { ...interval, legacy: true } };
    return true;
}

async function stillInState(card: XiaomiVacuumMapCard, entity: string, pending: PendingHistory): Promise<boolean> {
    try {
        const state = await card._hass?.callApi<{ entity_id: string; state: string; last_changed: string }>(
            "GET",
            "states/" + encodeURIComponent(entity),
        );
        return (
            state?.entity_id === entity &&
            state.state === pending.stored.vacuumState &&
            timestamp(state.last_changed) === pending.end
        );
    } catch {
        return false;
    }
}

export async function resolveHistory(
    card: XiaomiVacuumMapCard,
    pending: PendingHistory,
    entity: string,
): Promise<void> {
    const { start, end, key } = pending;
    const retry = pending.retryBoundary;
    pending.retryBoundary = undefined;
    const history = retry === undefined ? await vacuumHistory(card, entity, start, end) : undefined;
    if (pendingHistory.get(card) !== pending) return;
    const boundary = retry ?? recordedRunEnd(history, entity, start, end);
    let current = loadLivePath(key);
    let classified: LivePathTrack | undefined;
    while (current) {
        const reconciled = reconcileHistory(pending, current);
        if (reconciled && !pending.stored.pending?.legacy) {
            classified = classifiedTrack(pending.stored, boundary);
            break;
        }
        if (!reconciled && !acceptCandidate(pending, current)) break;
        const continuous = await stillInState(card, entity, pending);
        if (pendingHistory.get(card) !== pending) return;
        const latest = loadLivePath(key);
        if (
            !continuous &&
            boundary !== undefined &&
            latest &&
            (reconcileHistory(pending, latest) || acceptCandidate(pending, latest))
        ) {
            // Keep the full route until a later update can confirm it belongs to this run.
            pending.retryBoundary = boundary;
            card.livePath = pending.unsavedBase ? classifiedTrack(pending.stored) : classifiedTrack(latest);
            card.requestUpdate();
            return;
        }
        if (sameTrack(current, latest)) {
            if (continuous) classified = classifiedTrack(pending.stored, boundary);
            else if (reconciled) classified = classifiedTrack(pending.stored);
            break;
        }
        if (!continuous) break;
        current = latest;
    }
    pendingHistory.delete(card);
    if (classified) saveLivePath(key, classified);
    const result = classified ?? loadLivePath(key);
    card.livePath = result?.pending ? classifiedTrack(result, result.pending.start) : result;
    restorePosition(card, result);
    card.requestUpdate();
}
