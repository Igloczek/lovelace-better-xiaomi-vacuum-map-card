/** Plane geometry on `[x, y]` polygons, shared by room detection, hit-testing and area mapping. */

export type Polygon = ReadonlyArray<readonly [number, number]>;

/** Whether a point lies inside a polygon (even-odd ray casting). */
export function polygonContains(polygon: Polygon, x: number, y: number): boolean {
    let inside = false;
    for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
        const [xi, yi] = polygon[index];
        const [xj, yj] = polygon[previous];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

/** The shoelace area, signed by winding direction; take `Math.abs` for the size. */
export function signedPolygonArea(polygon: Polygon): number {
    let area = 0;
    polygon.forEach((point, index) => {
        const next = polygon[(index + 1) % polygon.length];
        area += point[0] * next[1] - next[0] * point[1];
    });
    return area / 2;
}
