import {
    type ColorMean,
    type ColorSums,
    GAP_CLOSING_RADIUS,
    type ImageDataLike,
    MIN_PATCH,
    type RoomOption,
    TINT_GAMUT_SLACK,
    TINT_MIN_CONTRAST,
    TINT_MIN_SHIFT,
    TINT_RESIDUAL,
} from "./shared";
import { chebyshevDistance, floodFill8 } from "./geometry";
import { getColorKey, isTinted, nearKey } from "./colours";
import { hasSolidBlock } from "./components";
import { roomWindow } from "./shared-floor";

/**
 * Gives a room the part of its floor a translucent overlay covers where the overlay reaches over
 * the room's edge (a no-go zone across a wall, #154). Map sources draw such a zone last, as a fill
 * blended over whatever is below it, often with a solid outline: the room's fill `C` becomes one
 * colour `P = a F + (1 - a) C`, the wall or neighbour `W` beside it becomes `W' = a F + (1 - a) W`.
 * Enclosed-area filling cannot take it, because the zone's part over the wall joins the outside.
 *
 * A patch of one colour that no room uses, inside the room's bounds and beside its fill, is the
 * room's floor under an overlay only when the blend model holds for a colour pair seen across
 * the zone's edge: `P - W'` is `C - W` scaled by `1 - a`, with `W'` not `W` (an anti-aliased
 * edge is a blend of `C` and `W`, but nothing tints the wall), and the overlay colour `F` it
 * solves to is a real colour. The zone's outline and anything else drawn over the floor inside
 * the zone (a path) is bridged as the room's gap closing bridges it. A map with no such overlay
 * labels nothing here.
 */
export function claimTintedFloor(
    option: RoomOption,
    label: number,
    labels: Int16Array,
    reserved: Uint8Array,
    usedKeys: Set<number>,
    imageData: ImageDataLike,
): void {
    const { data, width: imageWidth } = imageData;
    const roomBounds = option.candidate.bounds;
    // The window reaches past the bounds to see the walls around the room; only pixels inside
    // the bounds are taken.
    const bounds = roomWindow(roomBounds, imageData);
    const width = bounds.right - bounds.left + 1;
    const height = bounds.bottom - bounds.top + 1;
    const toImage = (index: number): number => {
        const x = index % width;
        return (bounds.top + (index - x) / width) * imageWidth + bounds.left + x;
    };
    const keyAt = (imageIndex: number): number | undefined => {
        const offset = imageIndex * 4;
        if (data[offset + 3] < 128) return undefined;
        return getColorKey(data[offset], data[offset + 1], data[offset + 2]);
    };
    const insideRoom = (index: number): boolean => {
        const x = bounds.left + (index % width);
        const y = bounds.top + Math.floor(index / width);
        return x >= roomBounds.left && x <= roomBounds.right && y >= roomBounds.top && y <= roomBounds.bottom;
    };
    const own = new Uint8Array(width * height);
    // The free pixels (unlabelled, of no room's colour, inside the room's bounds: what the room
    // may take) in window order with their colour keys: the passes below walk these
    // instead of the whole window (a room's window is mostly its own floor).
    const freeIndexes: number[] = [];
    const freeKeys: number[] = [];
    let ownCount = 0;
    const fillSums = [0, 0, 0];
    for (let y = 0; y < height; y++) {
        const imageY = bounds.top + y;
        const rowInside = imageY >= roomBounds.top && imageY <= roomBounds.bottom;
        for (let x = 0; x < width; x++) {
            const index = y * width + x;
            const imageIndex = imageY * imageWidth + bounds.left + x;
            const pixelLabel = labels[imageIndex];
            if (pixelLabel === label) {
                if (keyAt(imageIndex) === option.colorKey) {
                    own[index] = 1;
                    ownCount++;
                    fillSums[0] += data[imageIndex * 4];
                    fillSums[1] += data[imageIndex * 4 + 1];
                    fillSums[2] += data[imageIndex * 4 + 2];
                }
                continue;
            }
            if (pixelLabel >= 0 || reserved[imageIndex] || !rowInside) continue;
            const imageX = bounds.left + x;
            if (imageX < roomBounds.left || imageX > roomBounds.right) continue;
            const key = keyAt(imageIndex);
            if (key === undefined || usedKeys.has(key)) continue;
            freeIndexes.push(index);
            freeKeys.push(key);
        }
    }
    if (freeIndexes.length === 0 || ownCount === 0) return;
    const freeByKey = new Map<number, number[]>();
    freeIndexes.forEach((index, at) => {
        const indexes = freeByKey.get(freeKeys[at]);
        if (indexes) indexes.push(index);
        else freeByKey.set(freeKeys[at], [index]);
    });
    const nearOwn = chebyshevDistance(own, width, height, 4);
    const seeds = new Map<number, number>();
    freeIndexes.forEach((index, at) => {
        if (nearOwn[index] > 3) return;
        const key = freeKeys[at];
        seeds.set(key, (seeds.get(key) ?? 0) + 1);
    });
    const tintKeys = [...seeds]
        .filter(([, count]) => count >= 3)
        .sort((left, right) => right[1] - left[1])
        .map(([tintKey]) => tintKey);
    if (tintKeys.length === 0) return;

    // Neighbouring pixels mostly share a colour: the last entry saves a map lookup.
    let lastSums: ColorSums | undefined;
    let lastKey = -1;
    let lastEntry: ColorMean | undefined;
    /** Adds the image pixel to its colour's sums `times` times (`onlyKey`: only that colour). */
    const addColor = (sums: ColorSums, imageIndex: number, onlyKey?: number, times = 1): void => {
        const key = keyAt(imageIndex);
        if (key === undefined || (onlyKey !== undefined && key !== onlyKey)) return;
        let entry = sums === lastSums && key === lastKey ? lastEntry : sums.get(key);
        if (!entry) sums.set(key, (entry = { rgb: [0, 0, 0], count: 0 }));
        lastSums = sums;
        lastKey = key;
        lastEntry = entry;
        const offset = imageIndex * 4;
        entry.rgb[0] += data[offset] * times;
        entry.rgb[1] += data[offset + 1] * times;
        entry.rgb[2] += data[offset + 2] * times;
        entry.count += times;
    };
    /** The mean colour and count per colour key of what `sums` collected. */
    const means = (sums: ColorSums): ColorSums => {
        lastSums = undefined;
        sums.forEach(entry => (entry.rgb = entry.rgb.map(sum => sum / entry.count)));
        return sums;
    };
    // The colours beside the room's fill (its walls) are needed only once a tint forms a solid
    // patch, so they are measured then, once per room.
    const fill = fillSums.map(sum => sum / ownCount);
    let ownWalls: Array<[number, ColorMean]> | undefined;
    const roomWalls = (): Array<[number, ColorMean]> => {
        if (ownWalls) return ownWalls;
        // The pixels beside the room's fill, each counted once per fill pixel it touches: the
        // ones a step from the fill.
        const besideOwn: ColorSums = new Map();
        for (let index = 0; index < own.length; index++) {
            if (nearOwn[index] !== 1) continue;
            const x = index % width;
            const touching =
                (x > 0 ? own[index - 1] : 0) +
                (x < width - 1 ? own[index + 1] : 0) +
                (index >= width ? own[index - width] : 0) +
                (index + width < own.length ? own[index + width] : 0);
            if (touching) addColor(besideOwn, toImage(index), undefined, touching);
        }
        ownWalls = [...means(besideOwn)].filter(([, entry]) => entry.count >= 3);
        return ownWalls;
    };

    const claimed = new Uint8Array(width * height);
    let anyClaimed = false;
    const queue = new Int32Array(width * height);
    const mask = new Uint8Array(width * height);
    const visited = new Uint8Array(width * height);
    tintKeys.forEach(tintKey => {
        const maskIndexes: number[] = [];
        freeByKey.forEach((indexes, key) => {
            if (!nearKey(key, tintKey)) return;
            indexes.forEach(index => {
                if (claimed[index]) return;
                mask[index] = 1;
                maskIndexes.push(index);
            });
        });
        // The tint's patches beside the room. One solid patch proves the overlay; then every
        // patch of the tint beside the room is its floor (a strip a path cuts off at the wall).
        // The patches are what the fill visits; which patch is tested first does not change the
        // result.
        let overlay = false;
        for (const start of maskIndexes) {
            if (visited[start] || nearOwn[start] > 3) continue;
            const size = floodFill8(mask, visited, width, height, start, queue);
            if (overlay || size < MIN_PATCH) continue;
            const patch = queue.subarray(0, size);
            if (!hasSolidBlock(patch, mask, width, height)) continue;
            const tintSums: ColorSums = new Map();
            patch.forEach(index => addColor(tintSums, toImage(index), tintKey));
            const tint = means(tintSums).get(tintKey);
            if (!tint) continue;
            // A neighbour in the mask is in the same 8-connected patch.
            const besidePatch: ColorSums = new Map();
            patch.forEach(index => {
                const x = index % width;
                if (x > 0 && !mask[index - 1]) addColor(besidePatch, toImage(index - 1));
                if (x < width - 1 && !mask[index + 1]) addColor(besidePatch, toImage(index + 1));
                if (index >= width && !mask[index - width]) addColor(besidePatch, toImage(index - width));
                if (index + width < mask.length && !mask[index + width]) addColor(besidePatch, toImage(index + width));
            });
            const tinted = [...means(besidePatch)].filter(
                ([key, entry]) => entry.count >= 3 && key !== option.colorKey,
            );
            // `isOverlay` needs a coloured pair across the patch's edge and a visible tint
            // before it looks at the room's walls.
            if (tinted.length === 0 || !isTinted(fill, tint.rgb)) continue;
            const beside = roomWalls().filter(([key]) => !nearKey(key, tintKey));
            overlay = isOverlay(fill, tint.rgb, beside, tinted);
        }
        maskIndexes.forEach(index => {
            if (overlay && visited[index]) {
                claimed[index] = 1;
                anyClaimed = true;
            }
            mask[index] = 0;
            visited[index] = 0;
        });
    });
    if (!anyClaimed) return;

    // Bridge what is drawn over the floor inside the zone (its outline, a path) the way the
    // closing bridges it elsewhere: a free pixel near the claimed floor with this room's floor on
    // both sides within the closing radius, along a row or a column.
    const nearClaimed = chebyshevDistance(claimed, width, height, GAP_CLOSING_RADIUS + 1);
    const room = new Uint8Array(width * height);
    for (let index = 0; index < room.length; index++)
        room[index] = claimed[index] || labels[toImage(index)] === label ? 1 : 0;
    const reach = GAP_CLOSING_RADIUS * 2;
    const bridged: number[] = [];
    for (let index = 0; index < room.length; index++) {
        if (room[index] || nearClaimed[index] > GAP_CLOSING_RADIUS || !insideRoom(index)) continue;
        const imageIndex = toImage(index);
        if (labels[imageIndex] >= 0 || reserved[imageIndex]) continue;
        const key = keyAt(imageIndex);
        if (key !== undefined && usedKeys.has(key)) continue;
        const x = index % width;
        const y = (index - x) / width;
        const hit = (dx: number, dy: number): boolean => {
            for (let step = 1; step <= reach; step++) {
                const nx = x + dx * step;
                const ny = y + dy * step;
                if (nx < 0 || ny < 0 || nx >= width || ny >= height) return false;
                if (room[ny * width + nx]) return true;
            }
            return false;
        };
        if ((hit(-1, 0) && hit(1, 0)) || (hit(0, -1) && hit(0, 1))) bridged.push(index);
    }
    claimed.forEach((value, index) => {
        if (value) labels[toImage(index)] = label;
    });
    bridged.forEach(index => (labels[toImage(index)] = label));
}

/**
 * Whether `tint` is the room's `fill` under a translucent overlay: for some colour `wall` beside
 * the fill and `tintedWall` beside the tint, `tint - tintedWall = k (fill - wall)` with the
 * overlay's opacity `1 - k` strictly between 0 and 1, `tintedWall` visibly not `wall`, and the
 * overlay colour `(tint - k fill) / (1 - k)` inside the RGB cube.
 */
export function isOverlay(
    fill: number[],
    tint: number[],
    walls: Array<[number, { rgb: number[] }]>,
    tintedWalls: Array<[number, { rgb: number[] }]>,
): boolean {
    if (!isTinted(fill, tint)) return false;
    return walls.some(([, { rgb: wall }]) => {
        const before = fill.map((value, channel) => value - wall[channel]);
        if (Math.max(...before.map(Math.abs)) < TINT_MIN_CONTRAST) return false;
        const squared = before.reduce((sum, value) => sum + value * value, 0);
        return tintedWalls.some(([, { rgb: tintedWall }]) => {
            if (Math.max(...tintedWall.map((value, channel) => Math.abs(value - wall[channel]))) < TINT_MIN_SHIFT)
                return false;
            const after = tint.map((value, channel) => value - tintedWall[channel]);
            const k = after.reduce((sum, value, channel) => sum + value * before[channel], 0) / squared;
            if (!(k > 0.05 && k < 0.95)) return false;
            if (after.some((value, channel) => Math.abs(value - k * before[channel]) > TINT_RESIDUAL)) return false;
            return tint.every((value, channel) => {
                const overlay = (value - k * fill[channel]) / (1 - k);
                return overlay >= -TINT_GAMUT_SLACK && overlay <= 255 + TINT_GAMUT_SLACK;
            });
        });
    });
}
