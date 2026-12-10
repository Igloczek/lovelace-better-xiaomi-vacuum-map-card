import { describe, expect, it } from "vitest";

import { CoordinatesConverter } from "../src/model/map_objects/coordinates-converter";
import type { CalibrationPoint } from "../src/types/types";

/**
 * The converter is calibrated only when its mapping carries each point it was built from onto its
 * partner, both ways. `change-perspective` solves its system on raw coordinates, so a valid
 * calibration with large vacuum coordinates round-trips with errors near 3e-6 of the extent. These
 * real-world shapes must stay calibrated: tightening the tolerance below them turns working maps
 * into the invalid-calibration warning.
 */

function point(mx: number, my: number, vx: number, vy: number): CalibrationPoint {
    return { map: { x: mx, y: my }, vacuum: { x: vx, y: vy } };
}

/** Vacuum coordinates near ±50000, a 4000 px map, rotated by 30°. */
function largeRotated(): CalibrationPoint[] {
    const angle = Math.PI / 6;
    return [
        [0, 0],
        [4000, 0],
        [0, 4000],
        [4000, 4000],
    ].map(([x, y]) =>
        point(
            x,
            y,
            (x * Math.cos(angle) - y * Math.sin(angle)) * 25 - 30000,
            (x * Math.sin(angle) + y * Math.cos(angle)) * 25 - 50000,
        ),
    );
}

/** A real perspective quad: a 1000 px map onto vacuum coordinates 25000-35000. */
const PERSPECTIVE = [
    point(0, 0, 25000, 25000),
    point(1000, 0, 35000, 25400),
    point(0, 1000, 25300, 35000),
    point(1000, 1000, 34100, 34600),
];

describe("the calibration round-trip tolerance", () => {
    it.each([
        ["large rotated coordinates", largeRotated()],
        ["a real perspective quad", PERSPECTIVE],
    ])("keeps %s calibrated", (_name, points) => {
        const converter = new CoordinatesConverter(points);
        expect(converter.calibrated).toBe(true);
        for (const p of points) {
            const [mx, my] = converter.vacuumToMap(p.vacuum.x, p.vacuum.y);
            expect(Math.abs(mx - p.map.x)).toBeLessThan(0.01);
            expect(Math.abs(my - p.map.y)).toBeLessThan(0.01);
        }
    });

    it.each([0, 1, 2])("is not calibrated from %i points", count => {
        expect(new CoordinatesConverter(PERSPECTIVE.slice(0, count)).calibrated).toBe(false);
    });
});
