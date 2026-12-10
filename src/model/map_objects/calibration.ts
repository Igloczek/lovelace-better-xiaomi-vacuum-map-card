import { CalibrationPoint, Point } from "../../types/types";

/**
 * Why a calibration builds no mapping. The card shows it as a second line under the
 * invalid-calibration warning; tests check the code, not the wording.
 *
 * - `no_value`: the source has nothing to read (the entity is missing, `unavailable` or `unknown`,
 *   or it has no such attribute).
 * - `not_json`: a text value that is not JSON.
 * - `not_list`: a value that is not a list of points.
 * - `count`: fewer than three points.
 * - `point`: a point without `map` or `vacuum`, or a coordinate that is no number.
 * - `degenerate`: three of the points used lie on one line (`side`), or the points give no usable
 *   mapping (no `side`).
 */
export type CalibrationProblem =
    | { reason: "no_value"; entity: string; state?: string; attribute?: string; missing?: boolean }
    | { reason: "not_json"; source: string }
    | { reason: "not_list"; source: string }
    | { reason: "count"; count: number }
    | { reason: "point"; index: number; field: string; missing: boolean }
    | { reason: "degenerate"; side?: "map" | "vacuum" };

export type CalibrationResult = { points: CalibrationPoint[] } | { problem: CalibrationProblem };

/** Three points give an affine mapping, four a perspective one; a longer list uses its first four. */
export const MIN_CALIBRATION_POINTS = 3;
export const USED_CALIBRATION_POINTS = 4;

/** A number written as text: `"25500"`, `" -1.5 "`, `"2e3"`. Not `""`, `"0x10"`, `"25,5"` or `"Infinity"`. */
const NUMERIC_TEXT = /^\s*[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?\s*$/;

/** Collinearity tolerance relative to the squared extent of the points (see `collinearSide`). */
const COLLINEAR_TOLERANCE = 1e-9;

function isMapping(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A finite number, or a number written as text; anything else (null, a boolean, `""`) is none. */
function toCoordinate(value: unknown): number | undefined {
    if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
    if (typeof value === "string" && NUMERIC_TEXT.test(value)) {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : undefined;
    }
    return undefined;
}

function toPoint(value: unknown, index: number, side: "map" | "vacuum"): Point | CalibrationProblem {
    if (!isMapping(value)) return { reason: "point", index, field: side, missing: true };
    const x = toCoordinate(value.x);
    if (x === undefined) return { reason: "point", index, field: `${side}.x`, missing: false };
    const y = toCoordinate(value.y);
    if (y === undefined) return { reason: "point", index, field: `${side}.y`, missing: false };
    return { x, y };
}

function isProblem(value: Point | CalibrationProblem): value is CalibrationProblem {
    return "reason" in value;
}

/** True when any three of the points lie on one line, relative to the points' extent. */
function hasCollinearTriple(points: Point[]): boolean {
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const tolerance = COLLINEAR_TOLERANCE * Math.max(1, extent) ** 2;
    for (let i = 0; i < points.length; i++) {
        for (let j = i + 1; j < points.length; j++) {
            for (let k = j + 1; k < points.length; k++) {
                const [a, b, c] = [points[i], points[j], points[k]];
                const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
                if (Math.abs(cross) <= tolerance) return true;
            }
        }
    }
    return false;
}

/**
 * Reads a calibration from any source (configured points, a platform's, an entity's state or
 * attribute, the camera's attribute) into numeric points, or says why none can be built:
 *
 * - text is parsed as JSON, so an attribute may hold the list or its JSON text, as a state does;
 * - a list needs at least three points; a longer one than four maps from its first four, as it
 *   always has (the perspective transform reads only those), but every point must be well formed;
 * - each point needs `map` and `vacuum` with `x` and `y` as finite numbers or numbers written as
 *   text (`"25500"`), which are read as numbers; extra keys are ignored;
 * - the points used must not have three on one line, on either side.
 *
 * `CoordinatesConverter` still checks that the mapping it builds reproduces those points.
 */
export function normalizeCalibration(raw: unknown, source: string): CalibrationResult {
    let value = raw;
    if (typeof value === "string") {
        try {
            value = JSON.parse(value);
        } catch {
            return { problem: { reason: "not_json", source } };
        }
    }
    if (!Array.isArray(value)) return { problem: { reason: "not_list", source } };
    if (value.length < MIN_CALIBRATION_POINTS) return { problem: { reason: "count", count: value.length } };
    const points: CalibrationPoint[] = [];
    for (const [i, item] of value.entries()) {
        const index = i + 1;
        if (!isMapping(item)) return { problem: { reason: "point", index, field: "map", missing: true } };
        const map = toPoint(item.map, index, "map");
        if (isProblem(map)) return { problem: map };
        const vacuum = toPoint(item.vacuum, index, "vacuum");
        if (isProblem(vacuum)) return { problem: vacuum };
        points.push({ map, vacuum });
    }
    const used = points.slice(0, USED_CALIBRATION_POINTS);
    for (const side of ["map", "vacuum"] as const) {
        if (hasCollinearTriple(used.map(p => p[side]))) return { problem: { reason: "degenerate", side } };
    }
    return { points };
}
