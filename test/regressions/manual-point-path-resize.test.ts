import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { MapModeConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle } from "../harness";
import {
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    settle,
    useHarnessClock,
    withState,
} from "../harness";

/**
 * A manual point (go to) and a manual path keep the map point the user tapped.
 *
 * They were stored in CSS layout pixels and converted with the `realScale` of the moment Start was
 * pressed. `realScale` changes when the card changes width (a sections-view resize, a phone
 * rotation) and when the camera delivers an image of another pixel size, so the vacuum was sent
 * somewhere the user never tapped, while the marker stayed at the same screen pixels and slid off
 * its spot on the map. A manual zone converts to vacuum coordinates at creation and never had this
 * problem; points and paths now do the same.
 */

const SERVICE_CALL = {
    service: "vacuum.send_command",
    service_data: { entity_id: "[[entity_id]]", command: "test", params: "[[selection]]" },
};

function mode(selectionType: "MANUAL_POINT" | "MANUAL_PATH"): MapModeConfig {
    return {
        name: selectionType,
        icon: "mdi:map-marker",
        selection_type: selectionType,
        repeats_type: "NONE",
        service_call_schema: SERVICE_CALL,
    } as MapModeConfig;
}

function cardConfig(modes: MapModeConfig[]): XiaomiVacuumMapCardConfig {
    return {
        ...fixtureConfig(loadSyntheticFixture()),
        map_modes: modes,
        tiles: [],
        icons: [],
        persist_map_view: false,
    };
}

interface CardInternals {
    _getSelection(mode: unknown): { selection: unknown[] };
    _getCurrentMode(): unknown;
    realScale: number;
}

function selection(card: CardHandle): unknown[] {
    const element = card.element as unknown as CardInternals;
    return element._getSelection(element._getCurrentMode()).selection;
}

function realScale(card: CardHandle): number {
    return (card.element as unknown as CardInternals).realScale;
}

async function tapMap(card: CardHandle, x: number, y: number): Promise<void> {
    const svg = card.shadowRoot.getElementById("svg-wrapper");
    if (!svg) throw new Error("the map overlay is not rendered");
    svg.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, composed: true, button: 0, clientX: x, clientY: y }),
    );
    svg.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, composed: true, button: 0, clientX: x, clientY: y }));
    await settle(card.element);
}

/** Where the overlay draws the selection, in layout pixels: the point marker or the path's points. */
function drawn(card: CardHandle): number[][] {
    const point = card.shadowRoot.querySelector<SVGGElement>(".manual-point-wrapper");
    if (point) {
        return [
            [
                parseFloat(point.style.getPropertyValue("--x-point")),
                parseFloat(point.style.getPropertyValue("--y-point")),
            ],
        ];
    }
    return Array.from(card.shadowRoot.querySelectorAll(".manual-path-point")).map(circle => [
        parseFloat(circle.getAttribute("cx") ?? "NaN"),
        parseFloat(circle.getAttribute("cy") ?? "NaN"),
    ]);
}

/** Captures the card's map `ResizeObserver` so a test can deliver a width change. */
let resizeCallback: ResizeObserverCallback | undefined;
let originalResizeObserver: typeof ResizeObserver;

beforeEach(() => {
    originalResizeObserver = globalThis.ResizeObserver;
    resizeCallback = undefined;
    globalThis.ResizeObserver = class {
        public constructor(callback: ResizeObserverCallback) {
            resizeCallback = callback;
        }
        public observe(): void {}
        public unobserve(): void {}
        public disconnect(): void {}
    } as unknown as typeof ResizeObserver;
});

afterEach(() => {
    globalThis.ResizeObserver = originalResizeObserver;
    vi.restoreAllMocks();
});

/** The card is laid out at a new width: the canvas gets that width and the observer fires. */
async function resizeCard(card: CardHandle, width: number): Promise<void> {
    const canvas = card.shadowRoot.getElementById("map-image") as HTMLCanvasElement | null;
    if (!canvas) throw new Error("the map canvas is not rendered");
    vi.spyOn(canvas, "offsetWidth", "get").mockReturnValue(width);
    if (!resizeCallback) throw new Error("the card observes no map resize");
    resizeCallback([], {} as ResizeObserver);
    card.element.requestUpdate();
    await settle(card.element);
}

const CASES: Array<{ name: "MANUAL_POINT" | "MANUAL_PATH"; taps: Array<[number, number]> }> = [
    { name: "MANUAL_POINT", taps: [[60, 45]] },
    {
        name: "MANUAL_PATH",
        taps: [
            [20, 30],
            [60, 40],
            [90, 100],
        ],
    },
];

describe("manual point and path keep the tapped map point", () => {
    for (const { name, taps } of CASES) {
        it(`${name}: a resize between the tap and Start changes neither the target nor its map spot`, async () => {
            useHarnessClock();
            const card = await mountCard(cardConfig([mode(name)]), fixtureHass(loadSyntheticFixture()));
            await card.fireMapLoad({ width: 200, height: 150 });
            await resizeCard(card, 200);
            expect(realScale(card)).toBe(1);
            for (const [x, y] of taps) await tapMap(card, x, y);
            const target = selection(card);
            expect(target.length).toBe(name === "MANUAL_POINT" ? 2 : taps.length);
            expect(drawn(card)).toEqual(taps);

            // The card doubles in width (a sections-view resize or a phone rotation).
            await resizeCard(card, 400);
            expect(realScale(card)).toBe(2);
            expect(selection(card)).toEqual(target);
            // The marker follows the map, which is drawn twice as large now.
            expect(drawn(card)).toEqual(taps.map(([x, y]) => [x * 2, y * 2]));
            await card.cleanup();
        });

        it(`${name}: a camera frame of another pixel size before Start keeps the target`, async () => {
            useHarnessClock();
            const card = await mountCard(cardConfig([mode(name)]), fixtureHass(loadSyntheticFixture()));
            await card.fireMapLoad({ width: 200, height: 150 });
            await resizeCard(card, 200);
            for (const [x, y] of taps) await tapMap(card, x, y);
            const target = selection(card);

            // The camera's next frame is twice as large in pixels; the calibration stays.
            await card.fireMapLoad({ width: 400, height: 300 });
            await resizeCard(card, 200);
            expect(realScale(card)).toBe(0.5);
            expect(selection(card)).toEqual(target);
            await card.cleanup();
        });
    }

    it("ignores a tap while the map has no calibration, instead of throwing", async () => {
        for (const { name } of CASES) {
            useHarnessClock();
            const bundle = loadSyntheticFixture();
            const camera = bundle.camera;
            const { calibration_points: _dropped, ...attributes } = camera.attributes;
            const hass = withState(fixtureHass(bundle), camera.entity_id, { attributes }).hass;
            const card = await mountCard(cardConfig([mode(name)]), hass);
            await card.fireMapLoad({ width: 200, height: 150 });
            // The card's mouseup handler is async, so a throw in it is an unhandled rejection, not a
            // window error: await it directly.
            const svg = card.shadowRoot.getElementById("svg-wrapper");
            svg?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true, button: 0 }));
            const element = card.element as unknown as { _mouseUp(event: MouseEvent): Promise<void> };
            const up = new MouseEvent("mouseup", { button: 0, clientX: 60, clientY: 45 });
            await expect(element._mouseUp(up), name).resolves.toBeUndefined();
            expect(selection(card), name).toEqual([]);
            await card.cleanup();
        }
    });
});
