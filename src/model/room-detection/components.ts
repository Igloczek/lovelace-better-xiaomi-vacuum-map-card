import { CoordinatesConverter } from "../map_objects/coordinates-converter";
import { type CameraRoom } from "../camera-rooms";
import { polygonContains } from "../geometry";
import {
    BOUNDS_MARGIN,
    type ColorComponent,
    type DetectedRoomColor,
    ENCLOSED_AREA_LIMIT,
    GAP_CLOSING_RADIUS,
    type GrowLimits,
    type ImageDataLike,
    MIN_COVERAGE,
    type PixelBounds,
    type RoomArea,
    type RoomEntry,
    type RoomOption,
    TAP_REACH,
} from "./shared";
import { chebyshevDistance, fillHoles, floodFill8, getBounds, getOutline, labelPoint } from "./geometry";
import { colorKeysIn, getColorKey, nearKey } from "./colours";
import { roomWindow } from "./shared-floor";

export function toImageIndex(area: RoomArea, index: number, imageWidth: number): number {
    const x = index % area.width;
    const y = (index - x) / area.width;
    return (area.bounds.top + y) * imageWidth + area.bounds.left + x;
}

export function getEntry(
    room: CameraRoom,
    imageData: ImageDataLike,
    converter: CoordinatesConverter,
    keptOutlines: ReadonlySet<string>,
    isBackground: (offset: number) => boolean,
): RoomEntry | undefined {
    const polygon = room.outline.map(point => converter.vacuumToMap(point[0], point[1]));
    if (polygon.some(point => !Number.isFinite(point[0]) || !Number.isFinite(point[1]))) return undefined;
    const bounds = getBounds(polygon, imageData.width, imageData.height);
    if (!bounds) return undefined;
    const { colorKeys, backgroundKeys } = colorKeysIn(bounds, imageData, isBackground);
    return {
        id: room.id,
        bounds,
        polygon,
        detectable: room.fromBounds || !keptOutlines.has(room.id),
        ownOutline: !room.fromBounds,
        colorKeys,
        backgroundKeys,
    };
}

/**
 * How well a colour patch matches a room's camera bounds: the share of the patch inside the
 * bounds times the share of the bounds it fills. A patch that continues past the margin is a
 * neighbour seen through the room's bounding box.
 */
export function score(component: ColorComponent, bounds: PixelBounds): number {
    if (component.inside < 8 || !component.solid) return 0;
    const boundsArea = (bounds.right - bounds.left + 1) * (bounds.bottom - bounds.top + 1);
    const precision = component.inside / component.pixels.length;
    const coverage = Math.min(1, component.inside / boundsArea);
    // A room's fill covers a fair share of its own bounding box; a wall or a path running
    // through the bounds of a room drawn without colour does not.
    if (precision < 0.5 || coverage < MIN_COVERAGE) return 0;
    return precision * coverage * (component.clipped ? 0.25 : 1);
}

/**
 * The room's pixels after closing small gaps: its own colour, plus pixels of anything drawn over
 * it (a path, the robot) in gaps up to 2 * GAP_CLOSING_RADIUS wide. This is a morphological
 * closing with a square element: grow the colour mask by the radius, then shrink it back, so the
 * outer border does not grow. A foreign room colour is never claimed. `distance` is how far a
 * claimed pixel is from the room's own colour (0 for its own pixels).
 */
export function closeRoomArea(
    colorKey: number,
    foreignColors: Set<number>,
    roomBounds: PixelBounds,
    barriers: PixelBounds[],
    imageData: ImageDataLike,
): RoomArea {
    const radius = GAP_CLOSING_RADIUS;
    const bounds = roomWindow(roomBounds, imageData);
    const width = bounds.right - bounds.left + 1;
    const height = bounds.bottom - bounds.top + 1;
    // The bounds of a room that may share this colour, outside this room's own (or inside it, for
    // a smaller room): map sources reuse a colour for rooms that do not touch, often only a thin
    // wall apart. The closing would bridge that wall and run into the same-coloured neighbour,
    // so the neighbour's area is a barrier, never own colour.
    const otherOwned = new Uint8Array(width * height);
    const area = (box: PixelBounds): number => (box.right - box.left + 1) * (box.bottom - box.top + 1);
    barriers.forEach(other => {
        // Where the bounds overlap, the smaller room owns the overlap: a closet inside a room's
        // bounding box is the closet's, even when it has the room's colour.
        const ownsOverlap = area(other) < area(roomBounds);
        const left = Math.max(other.left, bounds.left);
        const right = Math.min(other.right, bounds.right);
        const top = Math.max(other.top, bounds.top);
        const bottom = Math.min(other.bottom, bounds.bottom);
        for (let y = top; y <= bottom; y++) {
            for (let x = left; x <= right; x++) {
                const inOwn =
                    x >= roomBounds.left && x <= roomBounds.right && y >= roomBounds.top && y <= roomBounds.bottom;
                if (!inOwn || ownsOverlap) otherOwned[(y - bounds.top) * width + x - bounds.left] = 1;
            }
        }
    });
    const own = new Uint8Array(width * height);
    const near = new Uint8Array(width * height);
    const foreignRoom = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const index = y * width + x;
            if (otherOwned[index]) {
                foreignRoom[index] = 1;
                continue;
            }
            const imageOffset = ((bounds.top + y) * imageData.width + bounds.left + x) * 4;
            if (imageData.data[imageOffset + 3] < 128) continue;
            const key = getColorKey(
                imageData.data[imageOffset],
                imageData.data[imageOffset + 1],
                imageData.data[imageOffset + 2],
            );
            if (key === colorKey) own[index] = 1;
            else if (foreignColors.has(key)) foreignRoom[index] = 1;
            if (nearKey(key, colorKey)) near[index] = 1;
        }
    }

    // Grow: Chebyshev distance to the room's own colour, up to the radius.
    const distance = chebyshevDistance(own, width, height, radius + 1);
    const grown = new Uint8Array(width * height);
    for (let index = 0; index < grown.length; index++) grown[index] = distance[index] <= radius ? 1 : 0;

    // Shrink back: keep a grown pixel only when no pixel outside the grown area (or outside the
    // window) is within the radius.
    const outside = new Uint8Array(width * height);
    for (let index = 0; index < outside.length; index++) outside[index] = grown[index] ? 0 : 1;
    const toOutside = chebyshevDistance(outside, width, height, radius + 1);
    const mask = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const index = y * width + x;
            if (own[index]) {
                mask[index] = 1;
                continue;
            }
            if (!grown[index]) continue;
            const toEdge = Math.min(x + 1, y + 1, width - x, height - y);
            if (Math.min(toOutside[index], toEdge) <= radius) continue;
            // Solidity ignores colour barriers: lanes of a path colour that is a candidate
            // colour still close into a solid fill there.
            near[index] = 1;
            if (!foreignRoom[index]) mask[index] = 1;
        }
    }
    for (let index = 0; index < near.length; index++) if (mask[index]) near[index] = 1;
    return { bounds, width, height, mask, near, distance };
}

/** 8-connected patches of an area's mask, with how much of each lies inside `roomBounds`. */
export function colorComponents(area: RoomArea, roomBounds: PixelBounds, imageData: ImageDataLike): ColorComponent[] {
    const { width, height, mask, bounds } = area;
    const edgeLeft = bounds.left === 0;
    const edgeTop = bounds.top === 0;
    const edgeRight = bounds.right === imageData.width - 1;
    const edgeBottom = bounds.bottom === imageData.height - 1;
    const visited = new Uint8Array(mask.length);
    const queue = new Int32Array(mask.length);
    const solidAt = solidBlocks(area.near, width, height);
    const components: ColorComponent[] = [];
    // A window side that is not the image's own edge: a patch touching it runs past the margin.
    const clipLeft = bounds.left < roomBounds.left - (BOUNDS_MARGIN - 1);
    const clipTop = bounds.top < roomBounds.top - (BOUNDS_MARGIN - 1);
    const clipRight = bounds.right > roomBounds.right + (BOUNDS_MARGIN - 1);
    const clipBottom = bounds.bottom > roomBounds.bottom + (BOUNDS_MARGIN - 1);
    for (let start = 0; start < mask.length; start++) {
        if (!mask[start] || visited[start]) continue;
        const tail = floodFill8(mask, visited, width, height, start, queue);
        let inside = 0;
        let clipped = false;
        let edge = false;
        let solid = false;
        for (let position = 0; position < tail; position++) {
            const index = queue[position];
            const x = index % width;
            const y = (index - x) / width;
            const imageX = bounds.left + x;
            const imageY = bounds.top + y;
            if (
                imageX >= roomBounds.left &&
                imageX <= roomBounds.right &&
                imageY >= roomBounds.top &&
                imageY <= roomBounds.bottom
            ) {
                inside++;
            }
            if (solidAt[index]) solid = true;
            if (
                (clipLeft && x === 0) ||
                (clipTop && y === 0) ||
                (clipRight && x === width - 1) ||
                (clipBottom && y === height - 1)
            ) {
                clipped = true;
            }
            if (
                (edgeLeft && x === 0) ||
                (edgeTop && y === 0) ||
                (edgeRight && x === width - 1) ||
                (edgeBottom && y === height - 1)
            ) {
                edge = true;
            }
        }
        components.push({ pixels: queue.slice(0, tail), inside, clipped, edge, solid });
    }
    return components;
}

/** 1 at the centre of every 5 x 5 block that lies wholly in the mask. */
export function solidBlocks(mask: Uint8Array, width: number, height: number): Uint8Array {
    const horizontal = new Uint8Array(mask.length);
    for (let y = 0; y < height; y++) {
        let run = 0;
        for (let x = 0; x < width; x++) {
            run = mask[y * width + x] ? run + 1 : 0;
            if (run >= 5) horizontal[y * width + x - 2] = 1;
        }
    }
    const solid = new Uint8Array(mask.length);
    for (let x = 0; x < width; x++) {
        let run = 0;
        for (let y = 0; y < height; y++) {
            run = horizontal[y * width + x] ? run + 1 : 0;
            if (run >= 5) solid[(y - 2) * width + x] = 1;
        }
    }
    return solid;
}

/**
 * Writes a room's chosen patch into the image-wide label map. A pixel two rooms claim goes to the
 * one whose own colour is nearer, then to the one whose bounds contain it.
 */
export function labelChosen(
    area: RoomArea,
    components: ColorComponent[],
    option: RoomOption,
    label: number,
    labels: Int16Array,
    priority: Uint8Array,
    imageWidth: number,
): void {
    const roomBounds = option.candidate.bounds;
    const chosen = findChosen(components, option);
    if (!chosen) return;
    chosen.pixels.forEach(index => {
        const x = index % area.width;
        const y = (index - x) / area.width;
        const imageX = area.bounds.left + x;
        const imageY = area.bounds.top + y;
        const imageIndex = imageY * imageWidth + imageX;
        const inside =
            imageX >= roomBounds.left &&
            imageX <= roomBounds.right &&
            imageY >= roomBounds.top &&
            imageY <= roomBounds.bottom;
        const rank = area.distance[index] * 2 + (inside ? 0 : 1);
        if (rank < priority[imageIndex]) {
            labels[imageIndex] = label;
            priority[imageIndex] = rank;
        }
    });
}

/**
 * Adds the other patches of a room's colour that lie almost wholly inside its bounds (a room split
 * by a wide obstacle). Written after every room's chosen patch, and only where nothing is
 * labelled: a patch that touches another room's pixels or an undetected room's shape is that
 * room's, not this one's (a same-coloured closet inside the room's bounding box).
 */
export function labelSecondary(
    area: RoomArea,
    components: ColorComponent[],
    option: RoomOption,
    label: number,
    labels: Int16Array,
    reserved: Uint8Array,
    imageWidth: number,
): void {
    const chosen = findChosen(components, option);
    components.forEach(component => {
        if (component === chosen || component.clipped || component.inside * 10 < component.pixels.length * 9) return;
        const imageIndexes = component.pixels.map(index => toImageIndex(area, index, imageWidth));
        if (imageIndexes.some(index => reserved[index] || (labels[index] >= 0 && labels[index] !== label))) return;
        imageIndexes.forEach(index => {
            if (labels[index] < 0) labels[index] = label;
        });
    });
}

/**
 * The chosen patch in an area's components. The final area can differ from the one the patch was
 * scored in (fewer colours are barriers once rooms are assigned); there it is the patch that
 * contains the same seed pixel.
 */
export function findChosen(components: ColorComponent[], option: RoomOption): ColorComponent | undefined {
    if (components.includes(option.component)) return option.component;
    const seed = option.component.pixels[0];
    return components.find(component => component.pixels.includes(seed));
}

/** Marks the metadata shapes of rooms that were not detected. */
export function reserve(entries: RoomEntry[], width: number, height: number): Uint8Array {
    const reserved = new Uint8Array(width * height);
    entries.forEach(entry => {
        const { bounds, polygon } = entry;
        for (let y = bounds.top; y <= bounds.bottom; y++) {
            for (let x = bounds.left; x <= bounds.right; x++) {
                if (polygonContains(polygon, x + 0.5, y + 0.5)) reserved[y * width + x] = 1;
            }
        }
    });
    return reserved;
}

/**
 * Whether a 5 x 5 block lies wholly in the 8-connected `patch` of `mask`: a block wholly in the
 * mask is connected, so it is in the patch of any of its pixels (`solidBlocks` over the patch
 * without a mask of its own).
 */
export function hasSolidBlock(patch: Int32Array, mask: Uint8Array, width: number, height: number): boolean {
    if (patch.length < 25) return false;
    return patch.some(index => {
        const x = index % width;
        const y = (index - x) / width;
        if (x + 4 >= width || y + 4 >= height) return false;
        for (let dy = 0; dy < 5; dy++) for (let dx = 0; dx < 5; dx++) if (!mask[index + dy * width + dx]) return false;
        return true;
    });
}

/**
 * Gives an unlabelled area that rooms enclose on every side (it does not reach the image edge)
 * to the nearest enclosing room whose bounds contain it: the robot, a room icon or name,
 * furniture, a no-go zone. Floor outside every room's bounds (an unsegmented hallway) stays
 * unlabelled, and so does an undetected room's shape. The robot on a threshold is split between
 * the two rooms it covers.
 */
export function fillEnclosedAreas(labels: Int16Array, width: number, height: number, grow: GrowLimits): void {
    const visited = new Uint8Array(labels.length);
    const queue = new Int32Array(labels.length);
    const limit = Math.max(ENCLOSED_AREA_LIMIT, Math.floor(labels.length * 0.002));
    for (let start = 0; start < labels.length; start++) {
        if (labels[start] >= 0 || visited[start]) continue;
        let head = 0;
        let tail = 0;
        let open = false;
        queue[tail++] = start;
        visited[start] = 1;
        while (head < tail) {
            const index = queue[head++];
            const x = index % width;
            const y = (index - x) / width;
            if (x === 0 || y === 0 || x === width - 1 || y === height - 1) open = true;
            if (x > 0 && !visited[index - 1] && labels[index - 1] < 0) {
                visited[index - 1] = 1;
                queue[tail++] = index - 1;
            }
            if (x < width - 1 && !visited[index + 1] && labels[index + 1] < 0) {
                visited[index + 1] = 1;
                queue[tail++] = index + 1;
            }
            if (y > 0 && !visited[index - width] && labels[index - width] < 0) {
                visited[index - width] = 1;
                queue[tail++] = index - width;
            }
            if (y < height - 1 && !visited[index + width] && labels[index + width] < 0) {
                visited[index + width] = 1;
                queue[tail++] = index + width;
            }
        }
        if (open || tail > limit) continue;
        growLabels(labels, width, height, queue.subarray(0, tail), Number.MAX_SAFE_INTEGER, grow);
    }
}

/**
 * Lets a tap on something drawn at a room's edge reach the room: unlabelled pixels that are not
 * the image background take the nearest room label within `TAP_REACH` pixels, inside that room's
 * bounds. The background is the colour that dominates the image border (or transparency),
 * matched with a tolerance so a lossy image's noise is still background.
 */
export function extendTapReach(
    labels: Int16Array,
    imageData: ImageDataLike,
    grow: GrowLimits,
    isBackground: (offset: number) => boolean,
): void {
    const { width, height } = imageData;
    const targets: number[] = [];
    for (let index = 0; index < labels.length; index++) {
        if (labels[index] < 0 && !isBackground(index * 4)) targets.push(index);
    }
    growLabels(labels, width, height, Int32Array.from(targets), TAP_REACH, grow);
}

/**
 * Multi-source breadth-first growth of room labels into `targets` (unlabelled pixels), up to
 * `reach` steps (8-connected). Each target takes the label of the nearest room whose bounds
 * contain it and whose colour does not clash: pixels of another detected room's fill colour
 * and reserved pixels (an undetected room's shape) are never taken.
 */
export function growLabels(
    labels: Int16Array,
    width: number,
    height: number,
    targets: Int32Array,
    reach: number,
    grow: GrowLimits,
): void {
    if (targets.length === 0) return;
    const isTarget = new Uint8Array(labels.length);
    targets.forEach(index => {
        if (!grow.reserved[index]) isTarget[index] = 1;
    });
    const data = grow.imageData.data;
    const canTake = (label: number, index: number): boolean => {
        const bounds = grow.labelBounds[label];
        const x = index % width;
        const y = (index - x) / width;
        if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return false;
        // Pixels of another detected room's fill colour are that room's (or an icon in it), never
        // this room's.
        const offset = index * 4;
        if (data[offset + 3] < 128) return true;
        const key = getColorKey(data[offset], data[offset + 1], data[offset + 2]);
        return key === grow.labelColors[label] || !grow.usedKeys.has(key);
    };
    let frontier: number[] = [];
    const seen = new Uint8Array(labels.length);
    // Seed with labelled pixels that touch a target.
    targets.forEach(index => {
        if (!isTarget[index]) return;
        const x = index % width;
        const y = (index - x) / width;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
            for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
                const neighbor = ny * width + nx;
                if (labels[neighbor] >= 0 && !isTarget[neighbor] && !seen[neighbor]) {
                    seen[neighbor] = 1;
                    frontier.push(neighbor);
                }
            }
        }
    });
    for (let step = 0; step < reach && frontier.length > 0; step++) {
        const next: number[] = [];
        frontier.forEach(index => {
            const label = labels[index];
            const x = index % width;
            const y = (index - x) / width;
            for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny++) {
                for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx++) {
                    const neighbor = ny * width + nx;
                    if (!isTarget[neighbor] || labels[neighbor] >= 0 || !canTake(label, neighbor)) continue;
                    labels[neighbor] = label;
                    next.push(neighbor);
                }
            }
        });
        frontier = next;
    }
}

/**
 * The room's outline and label point from the label map. The outline is the outer border of the
 * room's largest connected piece. The label point is that piece's centroid when it lies well
 * inside the room; for an L- or U-shaped room, where the centroid falls on a neighbour or
 * outside, it is the point deepest inside the room nearest to the centroid.
 */
export function extractRegion(
    id: string,
    colorKey: number,
    label: number,
    area: RoomArea,
    labels: Int16Array,
    imageWidth: number,
): DetectedRoomColor | undefined {
    const { bounds, width, height } = area;
    const mask = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if (labels[(bounds.top + y) * imageWidth + bounds.left + x] === label) mask[y * width + x] = 1;
        }
    }

    const visited = new Uint8Array(mask.length);
    const queue = new Int32Array(mask.length);
    let largestComponent = new Int32Array(0);
    for (let start = 0; start < mask.length; start++) {
        if (!mask[start] || visited[start]) continue;
        const tail = floodFill8(mask, visited, width, height, start, queue);
        if (tail > largestComponent.length) largestComponent = queue.slice(0, tail);
    }

    if (largestComponent.length < 8) return undefined;
    const componentMask = new Uint8Array(mask.length);
    largestComponent.forEach(index => (componentMask[index] = 1));
    fillHoles(componentMask, width, height);
    const outline = getOutline(componentMask, width, height, bounds.left, bounds.top);
    if (outline.length < 3) return undefined;
    const center = labelPoint(componentMask, width, height);
    return {
        id,
        colorKey,
        center: [bounds.left + center[0], bounds.top + center[1]],
        outline,
    };
}
