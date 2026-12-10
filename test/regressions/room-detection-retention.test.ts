import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";

import { CoordinatesConverter } from "../../src/model/map_objects/coordinates-converter";
import { ImageDataLike, RoomColorDetection, RoomColorDetector } from "../../src/model/room-color-detector";
import type { MapExtractorRoom } from "../../src/types/types";

/**
 * A room detection lives on the card for up to ten minutes and is reused for newer snapshots. It
 * must keep only what taps and outlines read (the label map, the regions, the image size), never
 * the snapshot's RGBA pixels: four bytes per pixel, about 4 MB for a 1024 x 1024 map, per card.
 */

setFlagsFromString("--expose-gc");
const collectGarbage = runInNewContext("gc") as () => void;

const FIXTURE = join(__dirname, "..", "fixtures", "apartment");
const ATTRIBUTES = JSON.parse(readFileSync(join(FIXTURE, "camera.json"), "utf8")).attributes;

function apartmentImageData(): ImageDataLike {
    const png = PNG.sync.read(readFileSync(join(FIXTURE, "map.png")));
    return { width: png.width, height: png.height, data: new Uint8ClampedArray(png.data) };
}

function detectApartment(imageData: ImageDataLike): RoomColorDetection {
    const converter = new CoordinatesConverter(ATTRIBUTES.calibration_points);
    const rooms = ATTRIBUTES.rooms as Record<string, MapExtractorRoom>;
    const detection = RoomColorDetector.detectFromImageData(imageData, rooms, converter);
    expect(detection).toBeDefined();
    return detection!;
}

/** Every typed array and array buffer reachable from a value through its own properties. */
function reachableBuffers(root: unknown): ArrayBufferView[] {
    const found: ArrayBufferView[] = [];
    const seen = new Set<unknown>();
    const visit = (value: unknown): void => {
        if (value === null || typeof value !== "object" || seen.has(value)) return;
        seen.add(value);
        if (ArrayBuffer.isView(value)) {
            found.push(value);
            return;
        }
        const children = value instanceof Map ? [...value.keys(), ...value.values()] : Object.values(value);
        children.forEach(visit);
    };
    visit(root);
    return found;
}

/**
 * Whether `target` is collected once nothing but the weak reference holds it. A WeakRef target stays
 * alive until the current job ends, and the engine's background work (a concurrent compile of the
 * detection's loops, finishing late on a loaded machine) can hold it a little longer, so this
 * collects after each of a few turns of the event loop. Something that keeps the target reachable,
 * the leak this proves absent, keeps it through every round.
 */
async function collected(target: WeakRef<object>, rounds = 20): Promise<boolean> {
    for (let round = 0; round < rounds; round++) {
        await new Promise(resolve => setTimeout(resolve, round === 0 ? 0 : 10));
        collectGarbage();
        if (target.deref() === undefined) return true;
    }
    return false;
}

describe("a room detection keeps no image pixels", () => {
    it("reaches no RGBA buffer, and at most the two-byte label map per pixel", () => {
        const imageData = apartmentImageData();
        const detection = detectApartment(imageData);
        const pixels = imageData.width * imageData.height;

        const buffers = reachableBuffers(detection);
        expect(
            buffers.some(view => view.buffer === imageData.data.buffer),
            "the snapshot's pixels",
        ).toBe(false);
        expect(buffers.filter(view => view instanceof Uint8ClampedArray).length, "RGBA buffers").toBe(0);
        const bytes = buffers.reduce((total, view) => total + view.byteLength, 0);
        expect(bytes).toBeLessThanOrEqual(pixels * Int16Array.BYTES_PER_ELEMENT);
    });

    it("lets the snapshot's pixels be collected while the detection is kept", async () => {
        let imageData: ImageDataLike | undefined = apartmentImageData();
        const pixels = new WeakRef(imageData.data);
        const detection = detectApartment(imageData);
        imageData = undefined;

        expect(await collected(pixels), "the snapshot's pixels were collected").toBe(true);
        // Taps and size still work from the kept detection alone.
        expect(detection.width * detection.height).toBe(detection.labels.length);
        const region = detection.regions[0];
        expect(RoomColorDetector.roomIdAt(detection, region.center[0], region.center[1])).toBe(region.id);
    });
});
