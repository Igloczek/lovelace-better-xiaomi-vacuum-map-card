import { type PointType } from "../../types/types";
import { polygonContains, signedPolygonArea } from "../geometry";
import { type BoundaryEdge, type PixelBounds } from "./shared";

/**
 * How well two outlines in image pixels agree, ignoring concavities: the intersection over
 * union of their convex hulls, counted at pixel centres.
 */
export function hullAgreement(first: PointType[], second: PointType[]): number {
    const hulls = [convexHull(first), convexHull(second)];
    if (hulls.some(hull => hull.length < 3)) return 0;
    const all = [...hulls[0], ...hulls[1]];
    const left = Math.floor(Math.min(...all.map(point => point[0])));
    const right = Math.ceil(Math.max(...all.map(point => point[0])));
    const top = Math.floor(Math.min(...all.map(point => point[1])));
    const bottom = Math.ceil(Math.max(...all.map(point => point[1])));
    let intersection = 0;
    let union = 0;
    for (let y = top; y < bottom; y++) {
        for (let x = left; x < right; x++) {
            const inFirst = polygonContains(hulls[0], x + 0.5, y + 0.5);
            const inSecond = polygonContains(hulls[1], x + 0.5, y + 0.5);
            if (inFirst || inSecond) union++;
            if (inFirst && inSecond) intersection++;
        }
    }
    return union === 0 ? 0 : intersection / union;
}

/** The convex hull of a polygon's points (monotone chain). */
export function convexHull(points: PointType[]): PointType[] {
    const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o: PointType, a: PointType, b: PointType): number =>
        (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const half = (list: PointType[]): PointType[] => {
        const chain: PointType[] = [];
        for (const point of list) {
            while (chain.length >= 2 && cross(chain[chain.length - 2], chain[chain.length - 1], point) <= 0) {
                chain.pop();
            }
            chain.push(point);
        }
        chain.pop();
        return chain;
    };
    return [...half(sorted), ...half([...sorted].reverse())];
}

export function getBounds(points: PointType[], imageWidth: number, imageHeight: number): PixelBounds | undefined {
    const left = Math.max(0, Math.floor(Math.min(...points.map(point => point[0]))));
    const top = Math.max(0, Math.floor(Math.min(...points.map(point => point[1]))));
    const right = Math.min(imageWidth - 1, Math.ceil(Math.max(...points.map(point => point[0]))));
    const bottom = Math.min(imageHeight - 1, Math.ceil(Math.max(...points.map(point => point[1]))));
    if (!(right >= left) || !(bottom >= top)) return undefined;
    return { left, top, right, bottom };
}

/**
 * The Chebyshev depth of a pixel inside the mask (0 when it is outside), counted up to `limit`:
 * how many square rings around it lie fully in the mask, plus one.
 */
export function squareDepth(
    mask: Uint8Array,
    width: number,
    height: number,
    x: number,
    y: number,
    limit: number,
): number {
    if (x < 0 || y < 0 || x >= width || y >= height || !mask[y * width + x]) return 0;
    for (let ring = 1; ring <= limit; ring++) {
        if (x - ring < 0 || y - ring < 0 || x + ring >= width || y + ring >= height) return ring;
        for (let offset = -ring; offset <= ring; offset++) {
            if (
                !mask[(y - ring) * width + x + offset] ||
                !mask[(y + ring) * width + x + offset] ||
                !mask[(y + offset) * width + x - ring] ||
                !mask[(y + offset) * width + x + ring]
            ) {
                return ring;
            }
        }
    }
    return limit + 1;
}

/** Sets every pixel the mask encloses (4-connected background not reaching the window edge). */
export function fillHoles(mask: Uint8Array, width: number, height: number): void {
    const outside = new Uint8Array(mask.length);
    const queue = new Int32Array(mask.length);
    let tail = 0;
    const push = (index: number): void => {
        if (mask[index] || outside[index]) return;
        outside[index] = 1;
        queue[tail++] = index;
    };
    for (let x = 0; x < width; x++) {
        push(x);
        push((height - 1) * width + x);
    }
    for (let y = 0; y < height; y++) {
        push(y * width);
        push(y * width + width - 1);
    }
    for (let head = 0; head < tail; head++) {
        const index = queue[head];
        const x = index % width;
        const y = (index - x) / width;
        if (x > 0) push(index - 1);
        if (x < width - 1) push(index + 1);
        if (y > 0) push(index - width);
        if (y < height - 1) push(index + width);
    }
    for (let index = 0; index < mask.length; index++) if (!outside[index]) mask[index] = 1;
}

/** The centroid, or the deepest point nearest to it when the centroid is near an edge. */
export function labelPoint(mask: Uint8Array, width: number, height: number): PointType {
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    for (let index = 0; index < mask.length; index++) {
        if (!mask[index]) continue;
        const x = index % width;
        sumX += x + 0.5;
        sumY += (index - x) / width + 0.5;
        count++;
    }
    const centroid: PointType = [sumX / count, sumY / count];
    const centroidX = Math.floor(centroid[0]);
    const centroidY = Math.floor(centroid[1]);
    // Fast path: the deepest point of any shape is at most half its bounding box's shorter side
    // from the edge, so a centroid at least a quarter of that side deep is deep enough.
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    for (let index = 0; index < mask.length; index++) {
        if (!mask[index]) continue;
        const x = index % width;
        const y = (index - x) / width;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
    }
    const shorterSide = Math.min(maxX - minX + 1, maxY - minY + 1);
    if (squareDepth(mask, width, height, centroidX, centroidY, Math.ceil(shorterSide / 4)) >= shorterSide / 4) {
        return centroid;
    }
    const outside = new Uint8Array(mask.length);
    for (let index = 0; index < mask.length; index++) outside[index] = mask[index] ? 0 : 1;
    const depth = chebyshevDistance(outside, width, height, 255);
    // The window edge counts as outside too.
    const depthAt = (index: number): number => {
        const x = index % width;
        const y = (index - x) / width;
        return Math.min(depth[index], x + 1, y + 1, width - x, height - y);
    };
    let maximum = 0;
    for (let index = 0; index < mask.length; index++) if (mask[index]) maximum = Math.max(maximum, depthAt(index));
    const centroidIndex = Math.floor(centroid[1]) * width + Math.floor(centroid[0]);
    if (mask[centroidIndex] && depthAt(centroidIndex) * 2 >= maximum) return centroid;

    let best: PointType = centroid;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let index = 0; index < mask.length; index++) {
        if (!mask[index] || depthAt(index) * 4 < maximum * 3) continue;
        const x = index % width;
        const y = (index - x) / width;
        const distance = (x + 0.5 - centroid[0]) ** 2 + (y + 0.5 - centroid[1]) ** 2;
        if (distance < bestDistance) {
            bestDistance = distance;
            best = [x + 0.5, y + 0.5];
        }
    }
    return best;
}

/**
 * Chebyshev (8-neighbour) distance to the nearest set pixel, capped at `cap` (at most 255). Two
 * raster passes (a chamfer transform), which is exact for the chessboard metric.
 */
export function chebyshevDistance(source: Uint8Array, width: number, height: number, cap: number): Uint8Array {
    const distance = new Uint8Array(source.length);
    for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
            const index = row + x;
            if (source[index]) continue;
            let best = cap;
            if (x > 0 && distance[index - 1] + 1 < best) best = distance[index - 1] + 1;
            if (y > 0) {
                const above = index - width;
                if (distance[above] + 1 < best) best = distance[above] + 1;
                if (x > 0 && distance[above - 1] + 1 < best) best = distance[above - 1] + 1;
                if (x < width - 1 && distance[above + 1] + 1 < best) best = distance[above + 1] + 1;
            }
            distance[index] = best;
        }
    }
    for (let y = height - 1; y >= 0; y--) {
        const row = y * width;
        for (let x = width - 1; x >= 0; x--) {
            const index = row + x;
            let best = distance[index];
            if (best === 0) continue;
            if (x < width - 1 && distance[index + 1] + 1 < best) best = distance[index + 1] + 1;
            if (y < height - 1) {
                const below = index + width;
                if (distance[below] + 1 < best) best = distance[below] + 1;
                if (x > 0 && distance[below - 1] + 1 < best) best = distance[below - 1] + 1;
                if (x < width - 1 && distance[below + 1] + 1 < best) best = distance[below + 1] + 1;
            }
            distance[index] = best;
        }
    }
    return distance;
}

/**
 * Flood-fills the 8-connected patch of `mask` that contains `start` into `queue` and marks it in
 * `visited`. Returns the patch's size; its pixels are `queue[0..size)`.
 */
export function floodFill8(
    mask: Uint8Array,
    visited: Uint8Array,
    width: number,
    height: number,
    start: number,
    queue: Int32Array,
): number {
    const length = width * height;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    while (head < tail) {
        const index = queue[head++];
        const x = index % width;
        const hasLeft = x > 0;
        const hasRight = x < width - 1;
        for (let row = -1; row <= 1; row++) {
            const centre = index + row * width;
            if (centre < 0 || centre >= length) continue;
            if (hasLeft && mask[centre - 1] && !visited[centre - 1]) {
                visited[centre - 1] = 1;
                queue[tail++] = centre - 1;
            }
            if (row !== 0 && mask[centre] && !visited[centre]) {
                visited[centre] = 1;
                queue[tail++] = centre;
            }
            if (hasRight && mask[centre + 1] && !visited[centre + 1]) {
                visited[centre + 1] = 1;
                queue[tail++] = centre + 1;
            }
        }
    }
    return tail;
}

export function getOutline(
    mask: Uint8Array,
    width: number,
    height: number,
    offsetX: number,
    offsetY: number,
): PointType[] {
    const edges: BoundaryEdge[] = [];
    const outgoing = new Map<number, number[]>();
    const vertexKey = (x: number, y: number): number => y * (width + 1) + x;
    const addEdge = (startX: number, startY: number, endX: number, endY: number, direction: number): void => {
        const edgeId = edges.length;
        edges.push({ startX, startY, endX, endY, direction });
        const key = vertexKey(startX, startY);
        outgoing.set(key, [...(outgoing.get(key) ?? []), edgeId]);
    };
    const filled = (x: number, y: number): boolean =>
        x >= 0 && x < width && y >= 0 && y < height && mask[y * width + x] === 1;

    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (!filled(x, y)) continue;
            if (!filled(x, y - 1)) addEdge(x, y, x + 1, y, 0);
            if (!filled(x + 1, y)) addEdge(x + 1, y, x + 1, y + 1, 1);
            if (!filled(x, y + 1)) addEdge(x + 1, y + 1, x, y + 1, 2);
            if (!filled(x - 1, y)) addEdge(x, y + 1, x, y, 3);
        }
    }

    const used = new Uint8Array(edges.length);
    let largestLoop: PointType[] = [];
    let largestArea = 0;
    for (let start = 0; start < edges.length; start++) {
        if (used[start]) continue;
        const first = edges[start];
        const loop: PointType[] = [[first.startX, first.startY]];
        let current = start;
        let closed = false;
        let steps = 0;
        while (!used[current] && steps <= edges.length) {
            steps++;
            used[current] = 1;
            const edge = edges[current];
            loop.push([edge.endX, edge.endY]);
            if (edge.endX === first.startX && edge.endY === first.startY) {
                closed = true;
                break;
            }
            const nextEdges = (outgoing.get(vertexKey(edge.endX, edge.endY)) ?? []).filter(edgeId => !used[edgeId]);
            if (nextEdges.length === 0) break;
            nextEdges.sort((left, right) => {
                const leftTurn = (edges[left].direction - edge.direction + 4) % 4;
                const rightTurn = (edges[right].direction - edge.direction + 4) % 4;
                const priority = (turn: number): number => (turn === 1 ? 0 : turn === 0 ? 1 : turn === 3 ? 2 : 3);
                return priority(leftTurn) - priority(rightTurn);
            });
            current = nextEdges[0];
        }
        if (!closed || loop.length < 4) continue;
        const area = Math.abs(signedPolygonArea(loop));
        if (area > largestArea) {
            largestArea = area;
            largestLoop = loop;
        }
    }

    return simplifyClosed(largestLoop, 2.5).map(point => [point[0] + offsetX, point[1] + offsetY]);
}

export function simplifyClosed(points: PointType[], tolerance: number): PointType[] {
    if (points.length < 5) return points.slice(0, -1);
    const ring = points.slice(0, -1);
    let split = 1;
    let distance = 0;
    ring.forEach((point, index) => {
        const dx = point[0] - ring[0][0];
        const dy = point[1] - ring[0][1];
        const currentDistance = dx * dx + dy * dy;
        if (currentDistance > distance) {
            split = index;
            distance = currentDistance;
        }
    });
    const first = simplifyOpen(ring.slice(0, split + 1), tolerance);
    const second = simplifyOpen([...ring.slice(split), ring[0]], tolerance);
    return [...first.slice(0, -1), ...second.slice(0, -1)];
}

export function simplifyOpen(points: PointType[], tolerance: number): PointType[] {
    if (points.length <= 2) return points;
    const keep = new Uint8Array(points.length);
    const stack: Array<[number, number]> = [[0, points.length - 1]];
    const threshold = tolerance * tolerance;
    keep[0] = 1;
    keep[points.length - 1] = 1;
    while (stack.length > 0) {
        const [start, end] = stack.pop() as [number, number];
        const first = points[start];
        const last = points[end];
        const dx = last[0] - first[0];
        const dy = last[1] - first[1];
        const lengthSquared = dx * dx + dy * dy;
        let farthest = -1;
        let farthestDistance = threshold;
        for (let index = start + 1; index < end; index++) {
            const point = points[index];
            const position =
                lengthSquared === 0
                    ? 0
                    : Math.max(
                          0,
                          Math.min(1, ((point[0] - first[0]) * dx + (point[1] - first[1]) * dy) / lengthSquared),
                      );
            const nearestX = first[0] + position * dx;
            const nearestY = first[1] + position * dy;
            const distanceX = point[0] - nearestX;
            const distanceY = point[1] - nearestY;
            const currentDistance = distanceX * distanceX + distanceY * distanceY;
            if (currentDistance > farthestDistance) {
                farthestDistance = currentDistance;
                farthest = index;
            }
        }
        if (farthest >= 0) {
            keep[farthest] = 1;
            stack.push([start, farthest], [farthest, end]);
        }
    }
    return points.filter((_point, index) => keep[index] === 1);
}
