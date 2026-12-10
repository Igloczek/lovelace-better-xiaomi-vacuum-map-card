import { applyToPoint, fromTriangles, Matrix } from "transformation-matrix";
import { default as transformer, QuadPoints } from "change-perspective";

import { CalibrationPoint, Point, PointType } from "../../types/types";
import { USED_CALIBRATION_POINTS } from "./calibration";

/**
 * How far a mapped calibration point may land from its partner, relative to the extent of the
 * target space (both axes). `change-perspective` solves its system on raw coordinates and loses
 * precision at large ones: valid calibrations with vacuum coordinates near 50000 round-trip to about
 * 3e-6. A broken mapping is off by NaN, Infinity or the order of the extent.
 */
const ROUND_TRIP_TOLERANCE = 1e-4;

function reproduces(from: Point[], to: Point[], map: (x: number, y: number) => PointType): boolean {
    const xs = to.map(p => p.x);
    const ys = to.map(p => p.y);
    const extent = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
    const tolerance = ROUND_TRIP_TOLERANCE * Math.max(1, extent);
    return from.every((p, i) => {
        let mapped: PointType;
        try {
            mapped = map(p.x, p.y);
        } catch {
            return false;
        }
        const [x, y] = mapped;
        return (
            Number.isFinite(x) &&
            Number.isFinite(y) &&
            Math.abs(x - to[i].x) <= tolerance &&
            Math.abs(y - to[i].y) <= tolerance
        );
    });
}

enum TransformMode {
    AFFINE,
    PERSPECTIVE,
}

export class CoordinatesConverter {
    public readonly calibrated: boolean;
    public readonly transformMode?: TransformMode;
    public readonly mapToVacuumMatrix?: Matrix;
    public readonly vacuumToMapMatrix?: Matrix;
    private readonly mapToVacuumTransformer: ((x: number, y: number) => [number, number]) | undefined;
    private readonly vacuumToMapTransformer: ((x: number, y: number) => [number, number]) | undefined;

    /**
     * Three points give an affine mapping, four or more a perspective one from the first four (the
     * transform reads only those). `calibrated` is true only when the mapping is finite and carries
     * each point it was built from onto its partner, both ways: fewer than three points, collinear
     * points or a flat quad build no usable mapping and leave the card uncalibrated.
     */
    constructor(calibrationPoints: CalibrationPoint[] | undefined) {
        const used = calibrationPoints?.slice(0, USED_CALIBRATION_POINTS);
        const mapPoints = used?.map(cp => cp.map);
        const vacuumPoints = used?.map(cp => cp.vacuum);
        if (mapPoints && vacuumPoints && mapPoints.length >= 3) {
            if (mapPoints.length === 3) {
                this.transformMode = TransformMode.AFFINE;
                this.mapToVacuumMatrix = fromTriangles(mapPoints, vacuumPoints);
                this.vacuumToMapMatrix = fromTriangles(vacuumPoints, mapPoints);
            } else {
                this.transformMode = TransformMode.PERSPECTIVE;
                const mapMerged = mapPoints.flatMap(p => [p.x, p.y]);
                const vacuumMerged = vacuumPoints.flatMap(p => [p.x, p.y]);
                this.mapToVacuumTransformer = transformer(mapMerged as QuadPoints, vacuumMerged as QuadPoints);
                this.vacuumToMapTransformer = transformer(vacuumMerged as QuadPoints, mapMerged as QuadPoints);
            }
            this.calibrated =
                reproduces(mapPoints, vacuumPoints, (x, y) => this.mapToVacuum(x, y)) &&
                reproduces(vacuumPoints, mapPoints, (x, y) => this.vacuumToMap(x, y));
        } else {
            this.calibrated = false;
        }
    }

    public mapToVacuum(x: number, y: number): PointType {
        if (this.transformMode === TransformMode.AFFINE && this.mapToVacuumMatrix) {
            return applyToPoint(this.mapToVacuumMatrix, [x, y]);
        }
        if (this.transformMode === TransformMode.PERSPECTIVE && this.mapToVacuumTransformer) {
            return this.mapToVacuumTransformer(x, y);
        }
        throw Error("Missing calibration");
    }

    public vacuumToMap(x: number, y: number): PointType {
        if (this.transformMode === TransformMode.AFFINE && this.vacuumToMapMatrix) {
            return applyToPoint(this.vacuumToMapMatrix, [x, y]);
        }
        if (this.transformMode === TransformMode.PERSPECTIVE && this.vacuumToMapTransformer) {
            return this.vacuumToMapTransformer(x, y);
        }
        throw Error("Missing calibration");
    }
}
