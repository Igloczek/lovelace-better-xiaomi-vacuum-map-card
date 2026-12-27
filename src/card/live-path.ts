import { css, svg, SVGTemplateResult } from "lit";
import type { CardPresetConfig, LivePathConfig } from "../types/types";
import {
    advanceLivePath,
    classifiedTrack,
    pendingTrack,
    isRunState,
    LIVE_PATH_STORE_KEY,
    LIVE_PATH_MAX_POINTS,
    loadLivePath,
    recordedRunEnd,
    LivePathTrack,
    readVacuumPosition,
    saveLivePath,
    VacuumPosition,
} from "../model/live-path";
import type { XiaomiVacuumMapCard } from "../xiaomi-vacuum-map-card";

export const DEFAULT_LIVE_PATH_ATTRIBUTE = "vacuum_position";

/** The robot marker's radius in screen pixels, at any zoom. */
const ROBOT_RADIUS = 9;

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

function storeKey(preset: CardPresetConfig, entity: string): string {
    return `${preset.entity}|${entity}`;
}

function currentPosition(card: XiaomiVacuumMapCard, preset: CardPresetConfig): VacuumPosition | undefined {
    const entity = getLivePathEntity(preset);
    if (!entity) return undefined;
    const attribute = getLivePathConfig(preset)?.attribute ?? DEFAULT_LIVE_PATH_ATTRIBUTE;
    return readVacuumPosition(card._hass?.states[entity]?.attributes?.[attribute]);
}

/** A Home Assistant timestamp in ms, or undefined when there is none. */
function timestamp(value: string | undefined): number | undefined {
    const time = Date.parse(value ?? "");
    return Number.isNaN(time) ? undefined : time;
}

// A write for any vacuum reparses every track in the shared storage entry.
function sameTrack(a: LivePathTrack | undefined, b: LivePathTrack | undefined): boolean {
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

interface PendingHistory {
    key: string;
    stored: LivePathTrack;
    unsavedBase?: LivePathTrack;
    legacy?: LivePathTrack;
    retryBoundary?: number;
    start: number;
    end: number;
}

const pendingHistory = new WeakMap<XiaomiVacuumMapCard, PendingHistory>();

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

function reconcileHistory(pending: PendingHistory, current: LivePathTrack | undefined): boolean {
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
function acceptCandidate(pending: PendingHistory, current: LivePathTrack | undefined): boolean {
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

async function resolveHistory(card: XiaomiVacuumMapCard, pending: PendingHistory, entity: string): Promise<void> {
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

function restorePosition(card: XiaomiVacuumMapCard, track: LivePathTrack | undefined): void {
    const preset = card._getCurrentPreset();
    const sourceTime = timestamp(card.livePathReadFor?.position?.last_updated);
    if (preset && sourceTime !== undefined) {
        card.livePosition = outdatedPosition(track, sourceTime) ? undefined : currentPosition(card, preset);
    }
}

function outdatedPosition(track: LivePathTrack | undefined, time: number): boolean {
    return (
        (track?.lastRunEnd !== undefined && time <= track.lastRunEnd) ||
        (track?.positionAt !== undefined && time < track.positionAt)
    );
}

/**
 * Records the current position into the preset's track. Called on Home Assistant updates that
 * change the vacuum or the position entity (see `advanceCardLivePathOnUpdate`); stores the track
 * only when it changed and re-renders only then.
 */
export function advanceCardLivePath(card: XiaomiVacuumMapCard): void {
    const preset = card._getCurrentPreset?.();
    const entity = getLivePathEntity(preset);
    if (!preset || !entity) {
        pendingHistory.delete(card);
        card.livePathReadFor = undefined;
        if (card.livePath || card.livePosition) {
            card.livePath = undefined;
            card.livePosition = undefined;
            card.requestUpdate();
        }
        return;
    }
    const key = storeKey(preset, entity);
    const stored = loadLivePath(key);
    const vacuum = card._hass?.states[preset.entity];
    const source = card._hass?.states[entity];
    const previous = card.livePathReadFor;
    card.livePathReadFor = { key, vacuum, position: source, attribute: getLivePathConfig(preset)?.attribute };
    const seenAt = timestamp(vacuum?.last_updated);
    const changedAt = timestamp(vacuum?.last_changed);
    let pending = pendingHistory.get(card);
    const stale =
        (stored?.pending && changedAt !== undefined && changedAt < stored.pending.end) ||
        (stored?.seenAt !== undefined && seenAt !== undefined && seenAt < stored.seenAt);
    const state = stale ? stored?.vacuumState : vacuum?.state;
    const observed = stale ? stored?.seenAt : seenAt;
    if (
        pending &&
        (pending.key !== key ||
            (!reconcileHistory(pending, stored) && !acceptCandidate(pending, stored)) ||
            (isRunState(vacuum?.state) && changedAt !== undefined && changedAt > pending.end) ||
            (!isRunState(pending.stored.vacuumState) && isRunState(vacuum?.state)))
    ) {
        pendingHistory.delete(card);
        pending = undefined;
    }
    const reopened = previous?.key !== key || !isRunState(previous.vacuum?.state);
    const start = stored?.pending?.start ?? stored?.seenAt;
    const end = stored?.pending ? Math.max(stored.pending.end, changedAt ?? 0) : changedAt;
    if (
        !pending &&
        (reopened || stored?.pending) &&
        card._hass?.callApi &&
        stored &&
        isRunState(state) &&
        isRunState(stored.vacuumState) &&
        start !== undefined &&
        end !== undefined &&
        end > start
    ) {
        pending = { key, stored, start, end };
        pendingHistory.set(card, pending);
        void resolveHistory(card, pending, preset.entity);
    }
    const sourceTime = timestamp(source?.last_updated);
    const base = pending?.stored ?? stored;
    const stalePosition = sourceTime === undefined ? stale : outdatedPosition(base, sourceTime);
    const position = stalePosition ? undefined : currentPosition(card, preset);
    let next = advanceLivePath(base, position, state, observed);
    if (next && position && isRunState(state) && sourceTime !== undefined && next.positionAt !== sourceTime) {
        next = { ...next, positionAt: sourceTime };
    }
    if (pending && next) {
        // Persist the continuation for older readers, but draw only the unclassified samples.
        pending.stored = pendingTrack(
            { ...next, pending: base?.pending },
            isRunState(state) ? position : undefined,
            pending.start,
            pending.end,
            sourceTime,
        );
        if (!sameTrack(pending.stored, stored)) {
            if (saveLivePath(key, pending.stored)) {
                pending.unsavedBase = undefined;
                pending.legacy = undefined;
            } else pending.unsavedBase = stored;
        }
        next = classifiedTrack(pending.stored, pending.start);
        if (pending.retryBoundary !== undefined && card._hass?.callApi)
            void resolveHistory(card, pending, preset.entity);
    } else if (next !== stored) saveLivePath(key, next);
    const changed =
        next !== card.livePath ||
        position?.x !== card.livePosition?.x ||
        position?.y !== card.livePosition?.y ||
        position?.a !== card.livePosition?.a;
    card.livePath = next;
    card.livePosition = pending && sourceTime !== undefined && sourceTime < pending.end ? undefined : position;
    if (changed) card.requestUpdate();
}

/**
 * `advanceCardLivePath` for a Home Assistant update: skipped when neither the vacuum's nor the
 * position entity's state object changed since the track was last read, because only those move
 * it. Home Assistant keeps the state objects of the entities that did not change. A track another
 * tab stored arrives through the `storage` event, and attaching the card reads again.
 */
export function advanceCardLivePathOnUpdate(card: XiaomiVacuumMapCard): void {
    const read = card.livePathReadFor;
    if (read) {
        const preset = card._getCurrentPreset?.();
        const entity = getLivePathEntity(preset);
        if (
            preset &&
            entity &&
            storeKey(preset, entity) === read.key &&
            getLivePathConfig(preset)?.attribute === read.attribute &&
            card._hass?.states[preset.entity] === read.vacuum &&
            card._hass?.states[entity] === read.position
        ) {
            return;
        }
    }
    advanceCardLivePath(card);
}

/**
 * Handles the `storage` event: another tab stored a track. It is shown as stored, not advanced: the
 * tabs see the same Home Assistant states, and this one records its own next position itself.
 */
export function handleLivePathStorage(card: XiaomiVacuumMapCard, event: StorageEvent): void {
    if (event.key !== null && event.key !== LIVE_PATH_STORE_KEY) return;
    const key = card.livePathReadFor?.key;
    if (key === undefined) return;
    const stored = loadLivePath(key);
    const pending = pendingHistory.get(card);
    if (pending && reconcileHistory(pending, stored)) {
        const continued = stored && !stored.pending && sameTrack(stored, classifiedTrack(pending.stored));
        const fresh = continued ? stored : classifiedTrack(pending.stored, pending.start);
        const previous = card.livePosition;
        if (continued) restorePosition(card, stored);
        if (!sameTrack(fresh, card.livePath) || previous !== card.livePosition) {
            card.livePath = fresh;
            card.requestUpdate();
        }
        return;
    }
    if (pending && acceptCandidate(pending, stored)) return;
    if (!pending && sameTrack(stored, card.livePath)) return;
    pendingHistory.delete(card);
    const preset = card._getCurrentPreset();
    if (stored?.pending && preset && card._hass?.callApi) {
        const sourceTime =
            timestamp(card.livePathReadFor?.position?.last_updated) ??
            timestamp(card.livePathReadFor?.vacuum?.last_changed);
        if (sourceTime !== undefined && sourceTime < stored.pending.end) card.livePosition = undefined;
        const inherited = { key, stored, start: stored.pending.start, end: stored.pending.end };
        pendingHistory.set(card, inherited);
        void resolveHistory(card, inherited, preset.entity);
    }
    if (!stored?.pending) restorePosition(card, stored);
    card.livePath = stored?.pending ? classifiedTrack(stored, stored.pending.start) : stored;
    card.requestUpdate();
}

export function connectLivePath(card: XiaomiVacuumMapCard): void {
    window.addEventListener("storage", card._handleLivePathStorage);
}

export function disconnectLivePath(card: XiaomiVacuumMapCard): void {
    pendingHistory.delete(card);
    window.removeEventListener("storage", card._handleLivePathStorage);
    // A track stored while detached raises no event here, so the next update reads the store again.
    card.livePathReadFor = undefined;
}

function toLayout(card: XiaomiVacuumMapCard, x: number, y: number): [number, number] | undefined {
    const converter = card.coordinatesConverter;
    if (!converter?.calibrated) return undefined;
    try {
        const [mx, my] = converter.vacuumToMap(x, y);
        const scale = card.realScale;
        if (!Number.isFinite(mx) || !Number.isFinite(my) || !Number.isFinite(scale)) return undefined;
        return [mx * scale, my * scale];
    } catch {
        return undefined;
    }
}

/** The robot's heading on screen, in degrees clockwise from the layout's +x axis. */
function layoutHeading(card: XiaomiVacuumMapCard, position: VacuumPosition): number | undefined {
    if (position.a === undefined) return undefined;
    // The heading is a direction in vacuum coordinates; a calibration can mirror or rotate it, so
    // it is converted by mapping a point one step ahead of the robot.
    const radians = (position.a * Math.PI) / 180;
    const step = 100;
    const from = toLayout(card, position.x, position.y);
    const to = toLayout(card, position.x + Math.cos(radians) * step, position.y + Math.sin(radians) * step);
    if (!from || !to || (from[0] === to[0] && from[1] === to[1])) return undefined;
    return (Math.atan2(to[1] - from[1], to[0] - from[0]) * 180) / Math.PI;
}

/**
 * The path and the robot marker, drawn in the map's layout pixels inside `#svg-wrapper`, so they
 * share the map's zoom and rotation. The line width is divided by `--map-scale` and the marker is
 * scaled by `1 / mapScale`, so both stay the same on screen at any zoom. Nothing is drawn without a calibration.
 */
export function renderLivePath(card: XiaomiVacuumMapCard): SVGTemplateResult | null {
    if (!getLivePathEntity(card._getCurrentPreset?.())) return null;
    const track: LivePathTrack | undefined = card.livePath;
    const position = card.livePosition;
    const points = (track?.points ?? []).map(([x, y]) => toLayout(card, x, y)).filter(p => p !== undefined);
    const head = position ? toLayout(card, position.x, position.y) : undefined;
    // While the run goes on, the line reaches the robot. After it, the stored track ends where the
    // last run did; a later position (the robot carried elsewhere) is not part of that run.
    if (head && track && track.points.length > 0 && isRunState(track.vacuumState)) {
        const last = points[points.length - 1];
        if (!last || last[0] !== head[0] || last[1] !== head[1]) points.push(head);
    }
    const heading = position && head ? layoutHeading(card, position) : undefined;
    return svg`
        <g class="live-path" pointer-events="none">
            ${
                points.length > 1
                    ? svg`<polyline class="live-path-line" points="${points.map(p => `${p[0]},${p[1]}`).join(" ")}"></polyline>`
                    : null
            }
            ${
                head
                    ? svg`<g class="live-path-robot"
                          transform="translate(${head[0]} ${head[1]}) scale(${1 / (card.mapScale || 1)})">
                        <circle class="live-path-robot-body" cx="0" cy="0" r="${ROBOT_RADIUS}"></circle>
                        ${
                            heading !== undefined
                                ? svg`<path class="live-path-robot-heading" transform="rotate(${heading})"
                                          d="M 4 -4.5 L 9.5 0 L 4 4.5"></path>`
                                : null
                        }
                    </g>`
                    : null
            }
        </g>
    `;
}

export const livePathStyles = css`
    .live-path-line {
        fill: none;
        stroke: var(--map-card-internal-live-path-color);
        stroke-opacity: var(--map-card-internal-live-path-opacity);
        stroke-width: calc(var(--map-card-internal-live-path-width) / var(--map-scale));
        stroke-linecap: round;
        stroke-linejoin: round;
    }

    .live-path-robot-body {
        fill: var(--map-card-internal-live-path-robot-color);
        stroke: var(--map-card-internal-live-path-robot-outline-color);
        stroke-width: 2px;
    }

    .live-path-robot-heading {
        fill: none;
        stroke: var(--map-card-internal-live-path-robot-outline-color);
        stroke-width: 2px;
        stroke-linecap: round;
        stroke-linejoin: round;
    }
`;
