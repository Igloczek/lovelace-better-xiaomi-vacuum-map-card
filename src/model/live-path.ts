/**
 * The robot's live position and the path it drove, accumulated from a position attribute.
 *
 * Integrations such as Tasshack/dreame-vacuum and the Xiaomi Cloud Map Extractor publish only the
 * robot's current position (`vacuum_position: {x, y, a}`, in vacuum coordinates); the path exists
 * only as pixels painted into their own camera image. To draw the path over any map, a static
 * floorplan included, the card records the positions it sees. The track is kept in vacuum
 * coordinates, never in map pixels: a camera's pixel calibration moves between frames when its
 * image grows, while the vacuum coordinates of a point stay put, so the track is converted with
 * the calibration of the frame being drawn.
 */

export interface VacuumPosition {
    readonly x: number;
    readonly y: number;
    /** Heading in degrees, counter-clockwise from the vacuum's +x axis, when the integration reports one. */
    readonly a?: number;
}

export interface LivePathTrack {
    /** Visited positions, oldest first, as `[x, y]` in vacuum coordinates. */
    readonly points: [number, number][];
    /** The vacuum state when the track last advanced; a change into a run starts a new track. */
    readonly vacuumState?: string;
    /** When the track last advanced (ms, Home Assistant's clock); missing on tracks stored before it was kept. */
    readonly seenAt?: number;
    /** Position sources can lag behind a confirmed run boundary. */
    readonly lastRunEnd?: number;
    readonly positionAt?: number;
    /** Unclassified positions and their source timestamps, until history resolves. */
    readonly pending?: { start: number; end: number; legacy?: boolean; samples: [number, number, number][] };
}

/** A reload can span more than one gap. Only positions after the last recorded end belong to the run. */
export function recordedRunEnd(history: unknown, entity: string, start: number, end: number): number | undefined {
    let latest: number | undefined;
    if (!Array.isArray(history)) return undefined;
    for (const group of history) {
        if (!Array.isArray(group)) continue;
        for (const row of group) {
            if (row?.entity_id !== entity || (row.state !== "docked" && row.state !== "idle")) continue;
            const time = Date.parse(row.last_changed);
            if (time > (latest ?? start) && time < end) latest = time;
        }
    }
    return latest;
}

export function pendingTrack(
    track: LivePathTrack,
    position: VacuumPosition | undefined,
    start: number,
    end: number,
    sampleTime = end,
): LivePathTrack {
    let samples = track.pending?.samples ?? [];
    const last = samples.at(-1);
    if (
        position &&
        isRunState(track.vacuumState) &&
        (!last || last[0] !== position.x || last[1] !== position.y || last[2] !== sampleTime)
    ) {
        samples = thin([...samples, [position.x, position.y, sampleTime] as [number, number, number]]);
    }
    return { ...track, pending: { start, end, samples, legacy: track.pending?.legacy } };
}

export function classifiedTrack(track: LivePathTrack, boundary?: number): LivePathTrack {
    const { pending, ...result } = track;
    if (pending && boundary !== undefined) {
        const points: [number, number][] = [];
        for (const [x, y, time] of pending.samples) {
            const last = points.at(-1);
            if (time > boundary && (!last || last[0] !== x || last[1] !== y)) points.push([x, y]);
        }
        result.points = points;
        result.lastRunEnd = boundary;
    }
    return result;
}

/** Vacuum states in which the robot is on a run: the track grows. */
const RUN_STATES = new Set(["cleaning", "returning", "paused"]);

/** True for the vacuum states of a run in progress. */
export function isRunState(state: string | undefined): boolean {
    return state !== undefined && RUN_STATES.has(state);
}

/** Above this many points the track is thinned to every second point, keeping both ends. */
export const LIVE_PATH_MAX_POINTS = 2000;

function finite(value: unknown): number | undefined {
    const number = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
    return typeof number === "number" && Number.isFinite(number) ? number : undefined;
}

/**
 * Reads a position attribute: a mapping `{x, y, a?}` (Dreame, Xiaomi Cloud Map Extractor, Valetudo
 * camera) or a list `[x, y, a?]`. Anything else, including missing or non-numeric coordinates, is
 * no position.
 */
export function readVacuumPosition(value: unknown): VacuumPosition | undefined {
    let x: number | undefined;
    let y: number | undefined;
    let a: number | undefined;
    if (Array.isArray(value)) {
        [x, y, a] = [finite(value[0]), finite(value[1]), finite(value[2])];
    } else if (value && typeof value === "object") {
        const record = value as Record<string, unknown>;
        [x, y, a] = [finite(record.x), finite(record.y), finite(record.a ?? record.angle)];
    }
    if (x === undefined || y === undefined) return undefined;
    return a === undefined ? { x, y } : { x, y, a };
}

function thin<T>(points: T[]): T[] {
    if (points.length <= LIVE_PATH_MAX_POINTS) return points;
    const last = points[points.length - 1];
    const thinned = points.filter((_, i) => i % 2 === 0);
    if (thinned[thinned.length - 1] !== last) thinned.push(last);
    return thinned;
}

/**
 * The next track for a new position and vacuum state.
 *
 * - A change of the vacuum state into a run (`cleaning`, or `returning`/`paused` seen without the
 *   cleaning before it) from any other state starts a new track at the current position; so does
 *   the first look at a vacuum that is already on a run and has no track.
 * - While the vacuum is on a run, every new position is appended; a repeat of the last position is
 *   not.
 * - Outside a run the track is kept unchanged, so the last run's path stays on the map until the
 *   next run starts, as in the vendor apps; no track is started.
 *
 * Returns the same object when nothing changed, so callers can skip storing it.
 */
export function advanceLivePath(
    track: LivePathTrack | undefined,
    position: VacuumPosition | undefined,
    vacuumState: string | undefined,
    seenAt?: number,
): LivePathTrack | undefined {
    const onRun = isRunState(vacuumState);
    const wasOnRun = isRunState(track?.vacuumState);
    // `unavailable`/`unknown` say nothing about the run: a polling integration drops out mid-clean.
    const stateKnown = vacuumState !== undefined && vacuumState !== "unavailable" && vacuumState !== "unknown";
    if (!stateKnown) return track;
    const time = seenAt !== undefined ? { seenAt } : {};
    if (onRun && (!track || !wasOnRun)) {
        return { points: position ? [[position.x, position.y]] : [], vacuumState, ...time };
    }
    if (!track) return undefined;
    let points = track.points;
    if (onRun && position) {
        const last = points[points.length - 1];
        if (!last || last[0] !== position.x || last[1] !== position.y) {
            points = thin([...points, [position.x, position.y]]);
        }
    }
    if (
        points === track.points &&
        track.vacuumState === vacuumState &&
        (track.seenAt !== undefined || seenAt === undefined)
    )
        return track;
    return { points, vacuumState, ...time, lastRunEnd: track.lastRunEnd, positionAt: track.positionAt };
}

export const LIVE_PATH_STORE_KEY = "better-xiaomi-vacuum-map-card-live-path";

type LivePathStorage = Record<string, LivePathTrack>;

let cachedRaw: string | null | undefined;
let cachedStorage: LivePathStorage = {};

function read(): LivePathStorage {
    try {
        const raw = window.localStorage.getItem(LIVE_PATH_STORE_KEY);
        if (raw === cachedRaw) return cachedStorage;
        const parsed = raw ? JSON.parse(raw) : {};
        cachedStorage = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        cachedRaw = raw;
        return cachedStorage;
    } catch {
        return {};
    }
}

/** The latest time a `Date` can hold (ECMAScript); `toISOString` throws past it. */
const MAX_TIME = 8.64e15;

function isTime(value: unknown): value is number {
    return typeof value === "number" && value >= 0 && value <= MAX_TIME;
}

function isTrack(value: unknown): value is LivePathTrack {
    const track = value as LivePathTrack | undefined;
    return (
        !!track &&
        Array.isArray(track.points) &&
        track.points.every(p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])) &&
        (track.vacuumState === undefined || typeof track.vacuumState === "string") &&
        (track.pending === undefined ||
            (!!track.pending &&
                isTime(track.pending.start) &&
                isTime(track.pending.end) &&
                track.pending.start < track.pending.end &&
                (track.pending.legacy === undefined || typeof track.pending.legacy === "boolean") &&
                Array.isArray(track.pending.samples) &&
                track.pending.samples.every(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)))) &&
        (track.positionAt === undefined || isTime(track.positionAt)) &&
        (track.lastRunEnd === undefined || isTime(track.lastRunEnd)) &&
        (track.seenAt === undefined || isTime(track.seenAt))
    );
}

/** The stored track for a vacuum and position source, kept per browser so a reload keeps the path. */
export function loadLivePath(key: string): LivePathTrack | undefined {
    const track: unknown = read()[key];
    if (!track || typeof track !== "object") return undefined;
    // The parsed storage is kept while its string is unchanged, and it is read on every state
    // update, so each stored track (up to 2,000 points) is validated once.
    let valid = checkedTracks.get(track);
    if (valid === undefined) checkedTracks.set(track, (valid = isTrack(track)));
    return valid ? (track as LivePathTrack) : undefined;
}

const checkedTracks = new WeakMap<object, boolean>();

/** Stores or, with `undefined`, removes a track. Storage failures only lose the path across a reload. */
export function saveLivePath(key: string, track: LivePathTrack | undefined): boolean {
    try {
        const storage = { ...read() };
        if (track) storage[key] = track;
        else delete storage[key];
        if (Object.keys(storage).length === 0) window.localStorage.removeItem(LIVE_PATH_STORE_KEY);
        else window.localStorage.setItem(LIVE_PATH_STORE_KEY, JSON.stringify(storage));
        return true;
    } catch {
        return false;
    }
}
