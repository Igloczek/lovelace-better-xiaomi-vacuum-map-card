import { type PointType } from "../../types/types";

export interface PixelBounds {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
}

/** A metadata room with usable geometry, in image pixels. */
export interface RoomEntry {
    readonly id: string;
    readonly bounds: PixelBounds;
    /** The room's metadata shape: its own outline, or its bounds rectangle. */
    readonly polygon: PointType[];
    /**
     * Whether the room is traced from the colours. Rooms described by bounds always are; a room
     * with its own outline is too, unless an earlier pass found its trace disagrees with that
     * outline, which is then kept as it is.
     */
    readonly detectable: boolean;
    /** The camera publishes the room's own outline, not only its bounds. */
    readonly ownOutline: boolean;
    /** Colours that cover enough of the room's bounds to be its fill, most frequent first. */
    readonly colorKeys: number[];
    /**
     * The subset of `colorKeys` that is the image background (`backgroundTest`). An enclosed patch
     * of it inside the room is the outside showing through, such as an unreachable area under a
     * bed that roborock_custom_map paints in its outside colour.
     */
    readonly backgroundKeys: ReadonlySet<number>;
}

export interface RoomCandidate {
    readonly id: string;
    readonly bounds: PixelBounds;
    /** Colours that cover enough of the room's bounds to be its fill, most frequent first. */
    readonly colorKeys: number[];
    /** The subset of `colorKeys` that is the image background. */
    readonly backgroundKeys: ReadonlySet<number>;
    /** Every other metadata room. */
    readonly others: RoomEntry[];
}

/**
 * A room of one contested fill colour, as the shared-floor attribution sees it. Only rooms the
 * plain trace detected are attributed: a room the camera describes with its own outline is kept as
 * it is, and only bounds-described rooms compete for a colour's patches.
 */
export interface FloorRoom {
    /** The room's label in the image-wide label map. */
    readonly label: number;
    readonly id: string;
    /** The room's camera bounds, which are also its metadata shape for a traced room. */
    readonly bounds: PixelBounds;
    readonly colorKey: number;
}

/** The connected floor patches of one fill colour, with what each room's bounds contain. */
export interface ColourFloors {
    readonly colorKey: number;
    /** The patch of this colour at each image pixel; -1 where the pixel is not that colour. */
    readonly patch: Int32Array;
    readonly sizes: number[];
    readonly boxes: PixelBounds[];
    /** `counts[room][patch]`: how many of a patch's pixels lie inside a room's bounds. */
    readonly counts: Uint32Array[];
    readonly shapeAreas: number[];
    /** The patch that fills each room's bounds best, if any. */
    readonly anchors: Array<number | undefined>;
    /** How many of a patch's pixels lie inside an undetected room's reserved shape. */
    readonly reservedCounts: number[];
}

export interface DetectedRoomColor {
    readonly id: string;
    readonly colorKey: number;
    readonly center: PointType;
    readonly outline: PointType[];
}

/**
 * The part of `ImageData` room detection reads. Declaring it lets PNG fixtures and other pure
 * pixel buffers go through `detectFromImageData` without a browser canvas, while a real
 * `ImageData` still satisfies it.
 */
export interface ImageDataLike {
    readonly width: number;
    readonly height: number;
    readonly data: Uint8ClampedArray;
}

/**
 * What a detection may do beyond the plain per-room trace. The colour attribution for shared floors
 * is on by default; a caller that needs the plain trace (the differential tests that keep the
 * pre-attribution result as the reference) turns it off.
 */
export interface RoomDetectionOptions {
    readonly roomColorAttribution?: boolean;
    /**
     * Whether rooms that publish their own outline are traced too (on by default). Off keeps every
     * such room to its published outline, as the card did before issue #77.
     */
    readonly outlineTracing?: boolean;
}

export interface RoomColorDetection {
    /**
     * The traced image's size in pixels. The detection keeps only this, not the image's pixels: it
     * outlives the snapshot (reused for newer ones), and its RGBA buffer would cost four bytes per
     * pixel per card.
     */
    readonly width: number;
    readonly height: number;
    readonly regions: DetectedRoomColor[];
    /**
     * The first room detected for each fill colour. Map sources reuse colours (Valetudo and Dreame
     * colour segments from a four-colour palette), so this is not a tap lookup: use `roomIdAt`.
     */
    readonly roomIdByColor: Map<number, string>;
    /**
     * The room under each image pixel, as an index into `labelRoomIds` (-1 for none). Unlike the
     * colour lookup it covers what the map draws over a room (cleaning paths, the robot, icons,
     * furniture) and tells apart rooms that share a colour. Use `RoomColorDetector.roomIdAt`.
     */
    readonly labels: Int16Array;
    readonly labelRoomIds: string[];
    /**
     * What the detection depends on besides the pixels: image size, calibration and every room's
     * metadata shape (`RoomColorDetector.geometryKey`). A newer snapshot of the same map with the
     * same key only moved the robot or extended a path.
     */
    readonly geometryKey?: string;
    /** Every room described by bounds was found. */
    readonly complete?: boolean;
}

/**
 * Gaps up to twice this many pixels wide inside a room are closed: a cleaning path or the robot
 * drawn over the room's fill splits the colour mask, which made the room shrink to its largest
 * piece and left the path unclickable. Another room's colour is never claimed.
 */
export const GAP_CLOSING_RADIUS = 4;

/**
 * How far past a room's camera bounds its colour is examined. A patch of the colour that reaches
 * this margin continues beyond the room, so it belongs to a larger neighbour that merely overlaps
 * the room's bounding box (an L-shaped room around another room).
 */
export const BOUNDS_MARGIN = GAP_CLOSING_RADIUS + 4;

/**
 * An area no room colour covers but rooms enclose on every side (the robot, a room icon, furniture,
 * a no-go zone) belongs to the nearest enclosing room, up to this many pixels. Larger enclosed
 * areas are left alone: they are more likely an unsegmented part of the floor.
 */
export const ENCLOSED_AREA_LIMIT = 64 * 64;

/**
 * A tap on something drawn at a room's edge (the docked robot, the charger, a wall) selects the
 * nearest room within this many pixels. The image background never does.
 */
export const TAP_REACH = 10;

/**
 * A colour patch that fits a room's bounds this well (inside share x coverage) is taken without
 * scoring the room's other candidate colours (a path colour, a neighbour seen through the bounding
 * box). Those are scored only if the room ends up without a patch.
 */
export const GOOD_FIT = 0.5;

/** The least share of its own bounds a room's fill covers. */
export const MIN_COVERAGE = 0.15;

/**
 * A colour patch that lies this share inside a room's metadata shape may be that room's floor. The
 * shape is the room's own outline when the camera publishes one, its bounds rectangle otherwise.
 * A patch a room's own floor forms is wholly inside its shape; a neighbour's floor seen through an
 * interlocking bounding box is only partly inside.
 */
export const PATCH_CONTAINMENT = 0.98;

/**
 * A room's floor patch is the patch that fills its shape best (containment x coverage). A room
 * whose best patch is also another room's best patch has no floor of its own in this colour (a
 * nested closet whose fill touches the room around it, or an open-plan pair with no drawn
 * boundary): the pixels cannot tell the rooms apart, so the plain trace is kept.
 */
export const FLOOR_FIT = 0.2;

/**
 * A room keeps at least this share of the pixels the plain trace gave it, unless everything it lost
 * is the gaining room's own floor: two interlocking L-shaped rooms share more than half of their
 * bounding boxes, so giving a neighbour its arm back can cost a room most of what the plain trace
 * wrongly handed it.
 */
export const KEPT_AREA_SHARE = 0.6;

/**
 * A room the camera publishes with its own outline takes its traced region only when the convex
 * hulls of the two overlap at least this much (intersection over union). Comparing hulls lets a
 * coarse published outline (Valetudo's camera publishes each room's convex hull, which fills in an
 * L-shaped room's notch with its neighbour's floor) be replaced by the room's real shape, while a
 * trace that found only part of the room, or ran on into an open-plan neighbour, leaves the
 * published outline in place.
 */
export const OUTLINE_AGREEMENT = 0.75;

/**
 * Tolerances of the translucent-overlay test (`claimTintedFloor`): per-channel residual of the
 * blend model, the least contrast between a room's fill and what borders it, the least visible
 * tint, and how far the solved overlay colour may fall outside the RGB cube (rounding).
 */
export const TINT_RESIDUAL = 6;
export const TINT_MIN_CONTRAST = 24;
export const TINT_MIN_SHIFT = 6;
export const TINT_GAMUT_SLACK = 8;

/** Smallest patch that can be a room's floor rather than noise from an anti-aliased edge. */
export const MIN_PATCH = 8;

/** A pixel of a contested colour that no floor patch has claimed yet. */
export const UNLABELLED = -2;

/** Border colours within this per-channel distance of the dominant border colour are background. */
export const BACKGROUND_TOLERANCE = 24;

/** Saturated-colour test shared by the room colour histogram. */
export const MIN_SATURATION = 24;
export const MIN_BRIGHTNESS = 55;

/**
 * A pastel fill is a room colour too: a light tint, every channel at least `PASTEL_MIN_CHANNEL`,
 * with a spread of at least `PASTEL_MIN_SATURATION`. roomba_v4 paints every room in such a tint on
 * a near-white background (spread 4), and its opaque pink no-go zone was the only fill saturated
 * enough to count, so the Living Room was traced as the zone (#154). White, light greys and the
 * near-white background stay below the spread.
 */
export const PASTEL_MIN_SATURATION = 8;
export const PASTEL_MIN_CHANNEL = 200;

/**
 * A colour's channel sums and pixel count while `claimTintedFloor` collects it, its mean channels
 * once `means` has divided them.
 */
export interface ColorMean {
    rgb: number[];
    count: number;
}

/** `ColorMean` per colour key. */
export type ColorSums = Map<number, ColorMean>;

export interface ColorComponent {
    /** Indexes into the room's window. */
    readonly pixels: Int32Array;
    /** Pixels inside the room's camera bounds. */
    readonly inside: number;
    /** The patch reaches the window margin, so it continues outside the room's bounds. */
    readonly clipped: boolean;
    /** The patch reaches the image's own edge. */
    readonly edge: boolean;
    /** The patch holds a solid 5 x 5 block: a fill, not a wall or a path line. */
    readonly solid: boolean;
}

export interface RoomArea {
    /** The window the area covers: the room's camera bounds plus the margin. */
    readonly bounds: PixelBounds;
    readonly width: number;
    readonly height: number;
    /** 1 where the pixel belongs to the room's colour after closing. */
    readonly mask: Uint8Array;
    /**
     * What the solidity test reads: the closing as if no colour were a barrier, plus pixels within
     * one quantisation step of the room's colour. Lanes of a candidate path colour and a lossy
     * image's noise across neighbouring colour bins still form a solid fill; a wall stays a line.
     */
    readonly near: Uint8Array;
    /** Distance from the room's own colour, for pixels the closing claimed. */
    readonly distance: Uint8Array;
}

export interface RoomOption {
    readonly candidate: RoomCandidate;
    readonly colorKey: number;
    readonly area: RoomArea;
    /** Every patch of the colour in the room's window. */
    readonly components: ColorComponent[];
    readonly component: ColorComponent;
    readonly score: number;
    /** The rooms whose bounds were barriers for this patch's closing, as a sorted id list. */
    readonly barrierIds: string;
}

/** What enclosed-area filling and tap reach may grow into. */
export interface GrowLimits {
    /** Each label's room bounds: a room never grows outside them. */
    readonly labelBounds: PixelBounds[];
    /** 1 inside an undetected room's metadata shape. */
    readonly reserved: Uint8Array;
    /** Each label's fill colour key. */
    readonly labelColors: number[];
    /** Every detected room's fill colour: a room never grows over another room's colour. */
    readonly usedKeys: Set<number>;
    readonly imageData: ImageDataLike;
}

export interface BoundaryEdge {
    readonly startX: number;
    readonly startY: number;
    readonly endX: number;
    readonly endY: number;
    readonly direction: number;
}
