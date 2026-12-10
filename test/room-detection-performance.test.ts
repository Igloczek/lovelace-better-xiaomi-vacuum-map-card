import { getHeapStatistics, setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

import { CoordinatesConverter } from "../src/model/map_objects/coordinates-converter";
import { RoomColorDetector } from "../src/model/room-color-detector";
import type { MapExtractorRoom } from "../src/types/types";
import { Rect, Rgb, SyntheticMap, roomBounds, syntheticMapCalibration } from "./harness/synthetic-map";

/**
 * Budgets for tracing a large map, so a slow change to the detector fails here rather than as a
 * frozen wall tablet. The map is 1024 x 1024 with 20 walled rooms covered in cleaning lanes: once
 * with a six-colour palette that repeats, and once in a single colour whose room bounds overlap, so
 * every room contests the colour and the shared-floor attribution runs over the whole map. The
 * card also reuses a detection for newer snapshots of the same rooms (see
 * room-detection-reuse.test.ts).
 *
 * Two checks, which a loaded machine does not trip:
 *
 * - **Memory allocated** on the JavaScript heap by one detection (median of several runs, in MiB).
 *   It does not depend on the machine's speed or load, so its budget can be tight. Per-pixel
 *   arrays, maps and closures are where the detector has slowed down before: with the tinted-floor
 *   pass of #154 as it was before #162, detection allocated about 330-380 MiB (plain) and 420-440
 *   MiB (contested) here and took about 1.4 and 1.25 times as long; after #162 it allocates about
 *   55-125 and 140-165 MiB, and before the pass existed about 115 and 125. The budgets are about
 *   1.6 times the current figures. (The plain case's figure varies with how far the compiler has
 *   optimised the detector; a regression of that size raises every run.)
 * - **CPU time** against a fixed reference workload, for slowdowns that allocate nothing. It
 *   catches a detector that becomes about twice as slow, not the 1.25-1.4 times above, which the
 *   allocation check is for. Wall-clock time flaked: test files run in parallel workers, and a
 *   detection (hundreds of milliseconds) is far likelier to be preempted than a short reference,
 *   so comparing the best of each tripled the ratio under load. Both are now timed in this
 *   thread's CPU time (time spent waiting for a core does not count), each after a garbage
 *   collection (so one's garbage is not collected on the other's clock), in interleaved pairs
 *   whose median ratio is compared. The ratio measured about 3.1-3.3 (plain) and 4.1-4.4
 *   (contested) alone and with the whole suite running alongside alike; the budget is about twice
 *   that, to allow for processors that favour one workload over the other.
 */
const RUNS = 5;
const CASES = [
    { label: "a palette of six colours", contested: false, allocationBudgetMb: 200, cpuBudgetRatio: 7 },
    { label: "one colour on every room", contested: true, allocationBudgetMb: 240, cpuBudgetRatio: 9 },
];

/** The heap's collector: `--expose-gc` set at run time installs `gc` in contexts made after it. */
setFlagsFromString("--expose-gc");
const collectGarbage = runInNewContext("gc") as () => void;

/** This thread's CPU time in milliseconds (`process.cpuUsage` where Node predates the thread's). */
function cpuMs(): number {
    const usage = typeof process.threadCpuUsage === "function" ? process.threadCpuUsage() : process.cpuUsage();
    return (usage.user + usage.system) / 1000;
}

/** Bytes allocated on the JavaScript heap so far (undefined where Node does not report it). */
function allocatedBytes(): number | undefined {
    return (getHeapStatistics() as { total_allocated_bytes?: number }).total_allocated_bytes;
}

function largeMap(contested = false): { map: SyntheticMap; rooms: Record<string, MapExtractorRoom> } {
    const size = 1024;
    const map = new SyntheticMap(size, size, [19, 87, 148, 255]);
    const palette: Rgb[] = [
        [240, 178, 122],
        [133, 193, 233],
        [217, 136, 128],
        [88, 214, 141],
        [187, 143, 206],
        [247, 220, 111],
    ];
    const rooms: Record<string, MapExtractorRoom> = {};
    const columns = 5;
    const rows = 4;
    const cellWidth = Math.floor((size - 40) / columns);
    const cellHeight = Math.floor((size - 40) / rows);
    let index = 0;
    for (let row = 0; row < rows; row++) {
        for (let column = 0; column < columns; column++, index++) {
            const rect: Rect = [
                20 + column * cellWidth + 3,
                20 + row * cellHeight + 3,
                20 + (column + 1) * cellWidth - 3,
                20 + (row + 1) * cellHeight - 3,
            ];
            map.frame([rect[0] - 3, rect[1] - 3, rect[2] + 3, rect[3] + 3], [93, 109, 126], 3);
            map.rect(rect, palette[contested ? 1 : index % palette.length]);
            map.lanes([rect[0] + 4, rect[1] + 4, rect[2] - 4, rect[3] - 4], 6, [147, 194, 238], 1);
            rooms[String(index + 1)] = roomBounds(
                contested ? [rect[0] - 4, rect[1] - 4, rect[2] + 4, rect[3] + 4] : rect,
            );
        }
    }
    return { map, rooms };
}

let referenceOutput: Uint32Array | undefined;

/** One 3 x 3 box blur of the map's red channel into `out`. */
function blur({ width, height, data }: SyntheticMap, out: Uint32Array, offset: number): void {
    for (let y = 1; y < height - 1; y++) {
        for (let x = 1; x < width - 1; x++) {
            let sum = offset;
            for (let dy = -1; dy <= 1; dy++) {
                const row = (y + dy) * width;
                for (let dx = -1; dx <= 1; dx++) sum += data[(row + x + dx) * 4];
            }
            out[y * width + x] = sum;
        }
    }
}

/**
 * A fixed amount of plain pixel work: eight box blurs over the map (about a quarter of a
 * detection's time), into a buffer allocated once so it collects no garbage.
 */
function referenceWork(map: SyntheticMap): void {
    const out = (referenceOutput ??= new Uint32Array(map.width * map.height));
    for (let pass = 0; pass < 8; pass++) blur(map, out, pass);
}

function median(values: number[]): number {
    const sorted = [...values].sort((left, right) => left - right);
    return sorted[sorted.length >> 1];
}

describe("room detection performance", () => {
    it.each(CASES)(
        "traces 20 rooms on a 1024 x 1024 map ($label)",
        ({ contested, allocationBudgetMb, cpuBudgetRatio }) => {
            const { map, rooms } = largeMap(contested);
            const converter = new CoordinatesConverter(syntheticMapCalibration(map.width, map.height));
            // Warm both up, so the compilers are done with them before anything is measured.
            let detection = RoomColorDetector.detectFromImageData(map, rooms, converter);
            for (let run = 0; run < 3; run++) referenceWork(map);

            const allocatedMb: number[] = [];
            const ratios: number[] = [];
            const pairs: string[] = [];
            for (let run = 0; run < RUNS; run++) {
                collectGarbage();
                let start = cpuMs();
                referenceWork(map);
                const referenceMs = cpuMs() - start;
                collectGarbage();
                const allocatedBefore = allocatedBytes();
                start = cpuMs();
                detection = RoomColorDetector.detectFromImageData(map, rooms, converter);
                const detectMs = cpuMs() - start;
                const allocatedAfter = allocatedBytes();
                if (allocatedBefore !== undefined && allocatedAfter !== undefined)
                    allocatedMb.push((allocatedAfter - allocatedBefore) / 2 ** 20);
                ratios.push(detectMs / referenceMs);
                pairs.push(`${detectMs.toFixed(0)}/${referenceMs.toFixed(0)} ms`);
            }
            expect(detection?.regions).toHaveLength(20);
            expect(detection?.complete).toBe(true);
            if (allocatedMb.length > 0)
                expect(
                    median(allocatedMb),
                    `MiB allocated per detection: ${allocatedMb.map(mb => mb.toFixed(0)).join(", ")}`,
                ).toBeLessThan(allocationBudgetMb);
            expect(median(ratios), `detection against reference CPU time: ${pairs.join(", ")}`).toBeLessThan(
                cpuBudgetRatio,
            );
        },
        60_000,
    );
});
