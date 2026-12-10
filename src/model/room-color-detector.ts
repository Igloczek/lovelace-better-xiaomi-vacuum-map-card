import { type MapExtractorRoom, type PointType } from "../types/types";
import { CoordinatesConverter } from "./map_objects/coordinates-converter";
import { type CameraRoom, readCameraRooms } from "./camera-rooms";
import {
    type ColorComponent,
    type DetectedRoomColor,
    GOOD_FIT,
    type GrowLimits,
    type ImageDataLike,
    OUTLINE_AGREEMENT,
    type PixelBounds,
    type RoomArea,
    type RoomCandidate,
    type RoomColorDetection,
    type RoomDetectionOptions,
    type RoomEntry,
    type RoomOption,
} from "./room-detection/shared";
import { hullAgreement } from "./room-detection/geometry";
import { backgroundTest, getColorKey } from "./room-detection/colours";
import {
    closeRoomArea,
    colorComponents,
    extendTapReach,
    extractRegion,
    fillEnclosedAreas,
    getEntry,
    labelChosen,
    labelSecondary,
    reserve,
    score,
    toImageIndex,
} from "./room-detection/components";
import { attributeSharedFloor } from "./room-detection/shared-floor";
import { claimTintedFloor } from "./room-detection/tint";

export type {
    DetectedRoomColor,
    ImageDataLike,
    RoomColorDetection,
    RoomDetectionOptions,
} from "./room-detection/shared";

export class RoomColorDetector {
    public static getColorKey(red: number, green: number, blue: number): number {
        return getColorKey(red, green, blue);
    }

    /** The id of the room drawn at an image pixel, including what is drawn over its fill. */
    public static roomIdAt(detection: RoomColorDetection, x: number, y: number): string | undefined {
        const { width, height } = detection;
        if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined;
        x = Math.floor(x);
        y = Math.floor(y);
        if (x < 0 || y < 0 || x >= width || y >= height) return undefined;
        const label = detection.labels[y * width + x];
        return label >= 0 ? detection.labelRoomIds[label] : undefined;
    }

    /**
     * The inputs a detection depends on besides the pixels: image size, calibration and each room's
     * metadata shape. Two snapshots with the same key show the same rooms in the same places.
     */
    public static geometryKey(
        width: number,
        height: number,
        rooms: Record<string, MapExtractorRoom> | undefined,
        converter: CoordinatesConverter,
    ): string {
        const shapes = readCameraRooms(rooms)
            .map(room => [room.id, room.outline] as const)
            .sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0));
        const origin = converter.vacuumToMap(0, 0);
        const unitX = converter.vacuumToMap(1000, 0);
        const unitY = converter.vacuumToMap(0, 1000);
        return JSON.stringify([width, height, origin, unitX, unitY, shapes]);
    }

    public static detect(
        image: HTMLImageElement | HTMLCanvasElement,
        rooms: Record<string, MapExtractorRoom>,
        converter: CoordinatesConverter,
    ): RoomColorDetection | undefined {
        const isCanvas = image instanceof HTMLCanvasElement;
        const imageWidth = isCanvas ? image.width : image.naturalWidth;
        const imageHeight = isCanvas ? image.height : image.naturalHeight;
        if ((!isCanvas && !image.complete) || !imageWidth || !imageHeight || !converter.calibrated) {
            return undefined;
        }

        const canvas = isCanvas ? image : document.createElement("canvas");
        if (!isCanvas) {
            canvas.width = imageWidth;
            canvas.height = imageHeight;
        }
        const context = canvas.getContext("2d");
        if (!context) return undefined;

        try {
            if (!isCanvas) context.drawImage(image, 0, 0);
            const imageData = context.getImageData(0, 0, imageWidth, imageHeight);
            return this.detectFromImageData(imageData, rooms, converter);
        } catch {
            // A remote image without canvas access cannot be segmented; callers keep their normal room config.
            return undefined;
        }
    }

    /**
     * Pure room detection over raw RGBA pixels. `detect` is the browser/canvas wrapper; callers
     * that already have pixel data (PNG fixtures in tests, or a future non-canvas source) use
     * this directly. `converter` must be calibrated, which `detect` checks.
     *
     * 1. Each room with camera bounds lists the colours that fill a good share of its bounds.
     * 2. For every room and colour, the colour is closed over small gaps (paths, the robot) and
     *    split into connected patches. A patch scores by how much of it lies inside the bounds and
     *    how much of the bounds it covers; a patch that runs out of the bounds belongs to a larger
     *    neighbour and scores low. Rooms take their best patch, best first, and a patch is taken
     *    once. Colours are not exclusive: map sources reuse them for rooms that do not touch.
     * 3. Room patches are written to a per-pixel label map; an area enclosed by rooms goes to the
     *    nearest one. Outlines and label points come from that map.
     * 4. Taps reach a room across what is drawn at its edge (the robot, the charger, walls), up to
     *    `TAP_REACH` pixels, never across the image background.
     *
     * When two rooms of one colour have interlocking camera bounds, both floors lie inside the other
     * room's bounding box, and step 2's per-room trace bridges the wall between them: one room's
     * region takes the other's arm. The colour's connected patches are then attributed to the rooms
     * and the plain trace's labels are corrected, but only when the correction provably does not
     * lose a room or a floor the plain trace found (`attributeSharedFloor`). With attribution off
     * (`options.roomColorAttribution`), the method returns exactly the plain trace.
     */
    public static detectFromImageData(
        imageData: ImageDataLike,
        rooms: Record<string, MapExtractorRoom>,
        converter: CoordinatesConverter,
        options: RoomDetectionOptions = {},
    ): RoomColorDetection | undefined {
        const cameraRooms = readCameraRooms(rooms);
        const ownOutlines = cameraRooms.filter(room => !room.fromBounds).map(room => room.id);
        if (options.outlineTracing === false || ownOutlines.length === 0) {
            return this._detectWith(imageData, rooms, cameraRooms, converter, options, new Set(ownOutlines))?.detection;
        }
        // Rooms with their own outline are traced like rooms with bounds. A room whose trace does
        // not agree with its outline is left to the outline and the rooms are traced again, so its
        // floor is reserved for it as before; each pass keeps at least one more outline, so this
        // ends, and with every outline kept it is exactly the earlier detection.
        const kept = new Set<string>();
        for (;;) {
            const result = this._detectWith(imageData, rooms, cameraRooms, converter, options, kept);
            if (result === undefined) {
                if (kept.size === ownOutlines.length) return undefined;
                ownOutlines.forEach(id => kept.add(id));
                continue;
            }
            const rejected = result.regions.filter(region => {
                const shape = result.ownShapes.get(region.id);
                if (shape === undefined) return false;
                return result.runsOn.has(region.id) || hullAgreement(region.outline, shape) < OUTLINE_AGREEMENT;
            });
            if (rejected.length === 0) return result.detection;
            rejected.forEach(region => kept.add(region.id));
        }
    }

    /**
     * One detection pass. `keptOutlines` names the rooms with their own outline that are not traced
     * this time but keep that outline.
     */
    private static _detectWith(
        imageData: ImageDataLike,
        rooms: Record<string, MapExtractorRoom>,
        cameraRooms: CameraRoom[],
        converter: CoordinatesConverter,
        options: RoomDetectionOptions,
        keptOutlines: ReadonlySet<string>,
    ):
        | {
              detection: RoomColorDetection;
              regions: DetectedRoomColor[];
              /** The published outline of each traced room that has one. */
              ownShapes: Map<string, PointType[]>;
              /**
               * Traced rooms with their own outline whose colour patch runs on past the trace window
               * (an open-plan neighbour in the same fill): the trace is cut off there, not by a wall.
               */
              runsOn: Set<string>;
          }
        | undefined {
        const isBackground = backgroundTest(imageData);
        const entries = cameraRooms
            .map(room => getEntry(room, imageData, converter, keptOutlines, isBackground))
            .filter((entry): entry is RoomEntry => entry !== undefined);
        const candidates: RoomCandidate[] = entries
            .filter(entry => entry.detectable && entry.colorKeys.length > 0)
            .map(entry => ({
                id: entry.id,
                bounds: entry.bounds,
                colorKeys: entry.colorKeys,
                backgroundKeys: entry.backgroundKeys,
                others: entries.filter(other => other !== entry),
            }));
        const allKeys = new Set(candidates.flatMap(candidate => candidate.colorKeys));

        const imageWidth = imageData.width;
        const claimed = new Uint8Array(imageWidth * imageData.height);
        const chosen: RoomOption[] = [];
        const assignedRooms = new Set<string>();
        /** Takes the best options first; a patch mostly claimed by an earlier room is skipped. */
        const assign = (options: RoomOption[]): void => {
            options.sort((left, right) => right.score - left.score);
            options.forEach(option => {
                if (assignedRooms.has(option.candidate.id)) return;
                const { area, component } = option;
                let overlap = 0;
                component.pixels.forEach(index => {
                    if (claimed[toImageIndex(area, index, imageWidth)]) overlap++;
                });
                if (overlap * 2 > component.pixels.length) return;
                component.pixels.forEach(index => (claimed[toImageIndex(area, index, imageWidth)] = 1));
                assignedRooms.add(option.candidate.id);
                chosen.push(option);
            });
        };
        const optionsFor = (candidate: RoomCandidate, colorKey: number): RoomOption[] => {
            const foreign = new Set(allKeys);
            foreign.delete(colorKey);
            // While scoring, any room that could have this colour is a barrier: a same-coloured
            // neighbour behind a thin wall must not merge into the patch.
            const barriers = candidate.others.filter(other => other.colorKeys.includes(colorKey));
            const area = closeRoomArea(
                colorKey,
                foreign,
                candidate.bounds,
                barriers.map(other => other.bounds),
                imageData,
            );
            const components = colorComponents(area, candidate.bounds, imageData);
            const barrierIds = barriers
                .map(other => other.id)
                .sort()
                .join("\n");
            return components
                .map(component => ({
                    candidate,
                    colorKey,
                    area,
                    components,
                    component,
                    score: score(component, candidate.bounds),
                    barrierIds,
                }))
                .filter(option => option.score > 0);
        };

        // A patch of the image background enclosed inside a room's bounds (the outside colour
        // showing through, such as an unreachable block under a bed) can fit those bounds better
        // than the room's real floor when that floor runs on past them. Such patches wait for the
        // last round. A background-coloured patch that reaches the image edge or runs past the
        // window competes as usual: on a tightly cropped map a room's own fill is a border colour.
        const deferred: RoomOption[] = [];
        const scored = (candidate: RoomCandidate, colorKey: number): RoomOption[] => {
            const options = optionsFor(candidate, colorKey);
            if (!candidate.backgroundKeys.has(colorKey)) return options;
            return options.filter(option => {
                const enclosed = !option.component.clipped && !option.component.edge;
                if (enclosed) deferred.push(option);
                return !enclosed;
            });
        };
        // First round: each room's colours in order of frequency, stopping at a good fit.
        const firstRound: RoomOption[] = [];
        const nextKey = new Map<string, number>();
        candidates.forEach(candidate => {
            let index = 0;
            while (index < candidate.colorKeys.length) {
                const options = scored(candidate, candidate.colorKeys[index++]);
                firstRound.push(...options);
                if (options.some(option => option.score >= GOOD_FIT)) break;
            }
            nextKey.set(candidate.id, index);
        });
        assign(firstRound);
        // Second round: rooms left without a patch score the colours the first round skipped.
        const secondRound: RoomOption[] = [];
        candidates.forEach(candidate => {
            if (assignedRooms.has(candidate.id)) return;
            candidate.colorKeys
                .slice(nextKey.get(candidate.id))
                .forEach(colorKey => secondRound.push(...scored(candidate, colorKey)));
        });
        if (secondRound.length > 0) assign(secondRound);
        // Last round: a room no other patch revealed takes an enclosed background-coloured one after
        // all (a same-coloured room elsewhere touches the edge of a tightly cropped map).
        const lastRound = deferred.filter(option => !assignedRooms.has(option.candidate.id));
        if (lastRound.length > 0) assign(lastRound);
        if (chosen.length === 0) return undefined;

        // Label with the colours rooms actually use, so the closing may claim anything else that is
        // drawn over a room (a translucent no-go zone, an icon), and never another room's fill.
        const usedKeys = new Set(chosen.map(option => option.colorKey));
        const labels = new Int16Array(imageWidth * imageData.height).fill(-1);
        const priority = new Uint8Array(labels.length).fill(255);
        const labelRoomIds: string[] = [];
        const labelBounds: PixelBounds[] = [];
        const finalAreas: RoomArea[] = [];
        const finalComponents: ColorComponent[][] = [];
        // The final area of each room is closed against the colours rooms actually use, and only the
        // rooms that really share its colour are barriers: those assigned the same colour, and rooms
        // left undetected that contain it. A differently coloured neighbour whose bounding box
        // overlaps this room (interlocking L-shaped rooms) is no barrier; its colour already is.
        // When nothing differs from scoring (the usual case) the scored area is reused.
        const chosenColor = new Map(chosen.map(option => [option.candidate.id, option.colorKey]));
        const sameColors = [...allKeys].every(key => usedKeys.has(key));
        chosen.forEach(option => {
            const foreign = new Set(usedKeys);
            foreign.delete(option.colorKey);
            const barriers = option.candidate.others.filter(other =>
                chosenColor.has(other.id)
                    ? chosenColor.get(other.id) === option.colorKey
                    : other.colorKeys.includes(option.colorKey),
            );
            const reuse =
                sameColors &&
                barriers
                    .map(other => other.id)
                    .sort()
                    .join("\n") === option.barrierIds;
            const area = reuse
                ? option.area
                : closeRoomArea(
                      option.colorKey,
                      foreign,
                      option.candidate.bounds,
                      barriers.map(other => other.bounds),
                      imageData,
                  );
            const components = reuse ? option.components : colorComponents(area, option.candidate.bounds, imageData);
            const label = labelRoomIds.push(option.candidate.id) - 1;
            labelBounds.push(option.candidate.bounds);
            finalAreas.push(area);
            finalComponents.push(components);
            labelChosen(area, components, option, label, labels, priority, imageWidth);
        });

        // Rooms the colours did not reveal keep their own metadata shape: nothing below may give
        // their floor to a detected neighbour.
        const detectedIds = new Set(labelRoomIds);
        const reserved = reserve(
            entries.filter(entry => !detectedIds.has(entry.id)),
            imageData.width,
            imageData.height,
        );
        chosen.forEach((option, label) =>
            labelSecondary(finalAreas[label], finalComponents[label], option, label, labels, reserved, imageWidth),
        );

        // Two same-coloured rooms whose camera bounds overlap without one containing the other: the
        // plain trace bridges the wall between their floors and gives one room the other's arm. The
        // colour's patches are attributed to the rooms here, before the last passes, and only when
        // the result cannot be worse than the plain trace (`attributeSharedFloor`).
        if (options.roomColorAttribution !== false) {
            attributeSharedFloor(chosen, labels, reserved, imageData);
        }

        // A translucent overlay (a no-go zone) drawn over a room's edge leaves part of its floor in a
        // blended colour that no room uses and that the room does not enclose (#154).
        chosen.forEach((option, label) => claimTintedFloor(option, label, labels, reserved, usedKeys, imageData));

        const grow: GrowLimits = {
            labelBounds,
            reserved,
            labelColors: chosen.map(option => option.colorKey),
            usedKeys,
            imageData,
        };
        fillEnclosedAreas(labels, imageData.width, imageData.height, grow);
        const outlineLabels = labels.slice();
        extendTapReach(labels, imageData, grow, isBackground);

        const regions: DetectedRoomColor[] = [];
        const roomIdByColor = new Map<number, string>();
        chosen.forEach((option, label) => {
            const region = extractRegion(
                option.candidate.id,
                option.colorKey,
                label,
                finalAreas[label],
                outlineLabels,
                imageWidth,
            );
            if (!region) return;
            regions.push(region);
            if (!roomIdByColor.has(option.colorKey)) roomIdByColor.set(option.colorKey, option.candidate.id);
        });

        if (regions.length === 0) return undefined;
        const detectable = entries.filter(entry => entry.detectable).length;
        const ownShapes = new Map(
            entries.filter(entry => entry.detectable && entry.ownOutline).map(entry => [entry.id, entry.polygon]),
        );
        const runsOn = new Set(
            chosen
                .filter(option => ownShapes.has(option.candidate.id) && option.component.clipped)
                .map(option => option.candidate.id),
        );
        return {
            regions,
            ownShapes,
            runsOn,
            detection: {
                width: imageData.width,
                height: imageData.height,
                regions,
                roomIdByColor,
                labels,
                labelRoomIds,
                geometryKey: this.geometryKey(imageData.width, imageData.height, rooms, converter),
                complete: regions.length === detectable,
            },
        };
    }
}
