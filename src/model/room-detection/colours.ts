import {
    BACKGROUND_TOLERANCE,
    type ImageDataLike,
    MIN_BRIGHTNESS,
    MIN_SATURATION,
    PASTEL_MIN_CHANNEL,
    PASTEL_MIN_SATURATION,
    type PixelBounds,
    TINT_MIN_SHIFT,
} from "./shared";

/** A colour quantised to 5 bits per channel, the key the detection compares colours by. */
export function getColorKey(red: number, green: number, blue: number): number {
    return ((red >> 3) << 10) | ((green >> 3) << 5) | (blue >> 3);
}

/**
 * The colours that cover at least 8% of a room's bounds, most frequent first, and which of them
 * are the image background (most of their pixels pass `isBackground`).
 */
export function colorKeysIn(
    bounds: PixelBounds,
    imageData: ImageDataLike,
    isBackground: (offset: number) => boolean,
): { colorKeys: number[]; backgroundKeys: Set<number> } {
    const counts = new Uint32Array(32768);
    const backgroundCounts = new Uint32Array(32768);
    const seen: number[] = [];
    let coloredPixels = 0;
    for (let y = bounds.top; y <= bounds.bottom; y++) {
        for (let x = bounds.left; x <= bounds.right; x++) {
            const offset = (y * imageData.width + x) * 4;
            const key = roomColorKey(imageData, offset);
            if (key === undefined) continue;
            if (counts[key]++ === 0) seen.push(key);
            if (isBackground(offset)) backgroundCounts[key]++;
            coloredPixels++;
        }
    }

    if (coloredPixels < 8) return { colorKeys: [], backgroundKeys: new Set() };
    const colorKeys = seen
        .filter(key => counts[key] >= 8 && counts[key] >= coloredPixels * 0.08)
        .sort((left, right) => counts[right] - counts[left]);
    return {
        colorKeys,
        backgroundKeys: new Set(colorKeys.filter(key => backgroundCounts[key] * 2 > counts[key])),
    };
}

/** The colour key of a pixel that can be a room fill: opaque, and saturated and not too dark or a pastel. */
export function roomColorKey(imageData: ImageDataLike, offset: number): number | undefined {
    if (imageData.data[offset + 3] < 128) return undefined;
    const red = imageData.data[offset];
    const green = imageData.data[offset + 1];
    const blue = imageData.data[offset + 2];
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    if (!isPastel(red, green, blue) && (maximum - minimum < MIN_SATURATION || maximum < MIN_BRIGHTNESS))
        return undefined;
    return getColorKey(red, green, blue);
}

/** Colour keys at most one quantisation step apart on every channel. */
export function nearKey(key: number, other: number): boolean {
    return (
        Math.abs((key >> 10) - (other >> 10)) <= 1 &&
        Math.abs(((key >> 5) & 31) - ((other >> 5) & 31)) <= 1 &&
        Math.abs((key & 31) - (other & 31)) <= 1
    );
}

/** Whether `tint` differs visibly from the room's `fill` (the first test of `isOverlay`). */
export function isTinted(fill: number[], tint: number[]): boolean {
    return Math.max(...tint.map((value, channel) => Math.abs(value - fill[channel]))) >= TINT_MIN_SHIFT;
}

/**
 * Whether a pixel is the image background: transparent, or within `BACKGROUND_TOLERANCE` per
 * channel of a colour that covers at least a tenth of the image border. Border colours are
 * grouped coarsely (16 levels per channel) so noise does not split them below that share.
 */
export function backgroundTest(imageData: ImageDataLike): (offset: number) => boolean {
    const { width, height, data } = imageData;
    const groups = new Map<number, { count: number; red: number; green: number; blue: number }>();
    let total = 0;
    const count = (x: number, y: number): void => {
        const offset = (y * width + x) * 4;
        total++;
        if (data[offset + 3] < 128) return;
        const key = ((data[offset] >> 4) << 8) | ((data[offset + 1] >> 4) << 4) | (data[offset + 2] >> 4);
        const group = groups.get(key) ?? { count: 0, red: 0, green: 0, blue: 0 };
        group.count++;
        group.red += data[offset];
        group.green += data[offset + 1];
        group.blue += data[offset + 2];
        groups.set(key, group);
    };
    for (let x = 0; x < width; x++) {
        count(x, 0);
        count(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
        count(0, y);
        count(width - 1, y);
    }
    const colors: Array<[number, number, number]> = [];
    groups.forEach(group => {
        if (group.count * 10 >= total)
            colors.push([group.red / group.count, group.green / group.count, group.blue / group.count]);
    });
    // A pastel room fill is near a white or light grey background, but it is a colour and the
    // background is not: it is background only beside a background that is a pastel itself (#154).
    const pastelColors = colors.map(color => isPastel(color[0], color[1], color[2]));
    return (offset: number): boolean => {
        if (data[offset + 3] < 128) return true;
        const pastel = isPastel(data[offset], data[offset + 1], data[offset + 2]);
        return colors.some(
            (color, index) =>
                (!pastel || pastelColors[index]) &&
                Math.abs(data[offset] - color[0]) <= BACKGROUND_TOLERANCE &&
                Math.abs(data[offset + 1] - color[1]) <= BACKGROUND_TOLERANCE &&
                Math.abs(data[offset + 2] - color[2]) <= BACKGROUND_TOLERANCE,
        );
    };
}

/** A light tint that can be a room fill although it is not saturated (`PASTEL_MIN_SATURATION`). */
export function isPastel(red: number, green: number, blue: number): boolean {
    const maximum = Math.max(red, green, blue);
    const minimum = Math.min(red, green, blue);
    return maximum - minimum >= PASTEL_MIN_SATURATION && minimum >= PASTEL_MIN_CHANNEL;
}
