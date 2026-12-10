import { afterEach, describe, expect, it, vi } from "vitest";

import { ACTIVE_ROOM_RUN_STORE_KEY } from "../../src/const";
import type { ActiveRoomRun } from "../../src/model/active-room-run";
import { loadLivePath } from "../../src/model/live-path";
import { setMapView } from "../../src/model/map-view-store";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle, MockHass } from "../harness";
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
 * A busy Home Assistant sends a state update for every entity that changes anywhere in the house,
 * and every card on the dashboard receives each one. An update that touches neither the card's
 * vacuum nor its position entity changes nothing the card shows, so it must cost no storage reads
 * and no timers. The run and the path are shared with other cards and tabs through storage; those
 * changes still arrive through the `storage` and change events.
 */

const VACUUM = "vacuum.roborock_s7";
const CAMERA = "camera.vacuum_map";
const LIVE_PATH_STORE_KEY = "better-xiaomi-vacuum-map-card-live-path";
const BUSY_INSTANCE_ENTITIES = 3_000;

function config(overrides: Partial<XiaomiVacuumMapCardConfig> = {}): XiaomiVacuumMapCardConfig {
    return {
        ...fixtureConfig(loadSyntheticFixture()),
        map_modes: [{ template: "vacuum_clean_segment", cleaning_order: true }],
        tiles: [],
        icons: [],
        persist_map_view: false,
        live_path: true,
        ...overrides,
    };
}

/** The synthetic fixture with 3,000 more entities, the size of a busy instance. */
function busyHass(): MockHass {
    const hass = fixtureHass(loadSyntheticFixture());
    const states = { ...hass.states };
    for (let i = 0; i < BUSY_INSTANCE_ENTITIES; i++) {
        const id = `sensor.busy_${i}`;
        states[id] = { ...withState(hass, id, { state: "0" }).state };
    }
    return { ...hass, states } as MockHass;
}

/** A Home Assistant update for one entity the card does not show. */
function unrelatedUpdate(hass: MockHass, i: number): MockHass {
    return withState(hass, `sensor.busy_${i % BUSY_INSTANCE_ENTITIES}`, { state: String(i) }).hass;
}

function storedRun(): ActiveRoomRun {
    return { entity: VACUUM, roomIds: ["2", "0"], startedAt: Date.now(), seenActive: false };
}

function badges(card: CardHandle): Record<string, string> {
    const entries: Array<[string, string]> = [];
    for (const id of ["0", "1", "2"]) {
        const value = card.shadowRoot.querySelector(`.room-${id}-wrapper .room-order`)?.textContent?.trim();
        if (value) entries.push([id, value]);
    }
    return Object.fromEntries(entries);
}

/** Mounts a card with a run in progress and a live path, then lets its mount-time work finish. */
async function mountBusyCard(): Promise<CardHandle> {
    const clock = useHarnessClock();
    window.localStorage.setItem(ACTIVE_ROOM_RUN_STORE_KEY, JSON.stringify({ [VACUUM]: storedRun() }));
    let hass = busyHass();
    hass = withState(hass, VACUUM, { state: "cleaning" }).hass;
    hass = withState(hass, CAMERA, {
        attributes: { ...hass.states[CAMERA].attributes, vacuum_position: { x: 100, y: 100, a: 0 } },
    }).hass;
    const card = await mountCard(config(), hass);
    await card.fireMapLoad();
    await clock.advance(1_000);
    return card;
}

/** Counts what the card does during `work`: storage reads and timers started. */
async function measure(work: () => Promise<void>): Promise<{ reads: number; timers: number }> {
    const getItem = vi.spyOn(window.localStorage, "getItem");
    const setTimeout = vi.spyOn(window, "setTimeout");
    try {
        await work();
        return { reads: getItem.mock.calls.length, timers: setTimeout.mock.calls.length };
    } finally {
        getItem.mockRestore();
        setTimeout.mockRestore();
    }
}

describe("idle Home Assistant updates", () => {
    afterEach(() => window.localStorage.clear());

    it("read no storage and start no timer for an entity the card does not show", async () => {
        const card = await mountBusyCard();
        expect(badges(card)).toEqual({ "2": "1", "0": "2" });

        const counts = await measure(async () => {
            for (let i = 0; i < 100; i++) card.element.hass = unrelatedUpdate(card.element.hass as MockHass, i);
            await settle(card.element);
        });

        expect(counts).toEqual({ reads: 0, timers: 0 });
        expect(badges(card)).toEqual({ "2": "1", "0": "2" });
    });

    it("still advance the run and the path when the vacuum or its position changes", async () => {
        const card = await mountBusyCard();
        const hass = card.element.hass as MockHass;
        await card.updateHass(
            withState(hass, CAMERA, {
                attributes: { ...hass.states[CAMERA].attributes, vacuum_position: { x: 500, y: 100, a: 0 } },
            }).hass,
        );
        expect(loadLivePath(`${VACUUM}|${CAMERA}`)?.points).toEqual([
            [100, 100],
            [500, 100],
        ]);

        await card.updateHass(withState(card.element.hass as MockHass, VACUUM, { state: "docked" }).hass);
        await settle(card.element);
        expect(badges(card)).toEqual({});
    });

    it("still pick up a run another tab stored while the card only had idle updates", async () => {
        const card = await mountBusyCard();
        for (let i = 0; i < 5; i++) card.element.hass = unrelatedUpdate(card.element.hass as MockHass, i);
        await settle(card.element);

        const other: ActiveRoomRun = { ...storedRun(), roomIds: ["1"], startedAt: Date.now() + 1 };
        window.localStorage.setItem(ACTIVE_ROOM_RUN_STORE_KEY, JSON.stringify({ [VACUUM]: other }));
        window.dispatchEvent(new StorageEvent("storage", { key: ACTIVE_ROOM_RUN_STORE_KEY }));
        await settle(card.element);
        expect(badges(card)).toEqual({ "1": "1" });

        // The next idle update keeps the other tab's run instead of an older copy.
        card.element.hass = unrelatedUpdate(card.element.hass as MockHass, 99);
        await settle(card.element);
        expect(badges(card)).toEqual({ "1": "1" });
    });

    it("still show a path another tab stored while the card only had idle updates", async () => {
        const card = await mountBusyCard();
        const key = `${VACUUM}|${CAMERA}`;
        const track = {
            points: [[100, 100] as [number, number], [700, 900] as [number, number]],
            vacuumState: "cleaning",
        };
        window.localStorage.setItem(LIVE_PATH_STORE_KEY, JSON.stringify({ [key]: track }));
        window.dispatchEvent(new StorageEvent("storage", { key: LIVE_PATH_STORE_KEY }));
        await settle(card.element);
        expect(card.element.livePath?.points).toEqual(track.points);
        const line = card.shadowRoot.querySelector("#svg-wrapper .live-path-line");
        expect(line?.getAttribute("points")?.trim().split(/\s+/).length).toBe(3);
    });

    it("re-read the stored run and path after the card is attached again", async () => {
        const card = await mountBusyCard();
        const parent = card.element.parentElement as HTMLElement;
        card.element.remove();
        // Another tab changes both while this card is off the page and hears no events.
        const key = `${VACUUM}|${CAMERA}`;
        // It ends where the robot is, so this card's own position adds no point to it.
        const track = {
            points: [[700, 900] as [number, number], [100, 100] as [number, number]],
            vacuumState: "cleaning",
        };
        window.localStorage.setItem(LIVE_PATH_STORE_KEY, JSON.stringify({ [key]: track }));
        const other: ActiveRoomRun = { ...storedRun(), roomIds: ["1"], startedAt: Date.now() + 1 };
        window.localStorage.setItem(ACTIVE_ROOM_RUN_STORE_KEY, JSON.stringify({ [VACUUM]: other }));
        parent.appendChild(card.element);
        card.element.hass = unrelatedUpdate(card.element.hass as MockHass, 7);
        await settle(card.element, 200);
        expect(badges(card)).toEqual({ "1": "1" });
        expect(card.element.livePath?.points).toEqual(track.points);
    });
});

function rect(width: number, height: number): DOMRect {
    return { x: 0, y: 0, width, height, top: 0, left: 0, right: width, bottom: height, toJSON: () => ({}) };
}

/** happy-dom has no layout: give the map the box a rendered card has, so its view can be restored. */
function giveMapLayout(card: CardHandle): void {
    const zoomer = card.shadowRoot.getElementById("map-zoomer") as HTMLElement;
    const content = card.shadowRoot.getElementById("map-zoomer-content") as HTMLElement;
    vi.spyOn(zoomer, "getBoundingClientRect").mockReturnValue(rect(400, 300));
    vi.spyOn(content, "getBoundingClientRect").mockReturnValue(rect(400, 300));
    vi.spyOn(content, "offsetWidth", "get").mockReturnValue(400);
    vi.spyOn(content, "offsetHeight", "get").mockReturnValue(300);
}

interface MapViewCard {
    _restoreMapView: () => void;
    _getMapViewKey: () => string;
    restoredMapViewKey?: string;
    mapScale: number;
    mapX: number;
    mapY: number;
}

describe("renders that keep the map view", () => {
    afterEach(() => window.localStorage.clear());

    it("start no map-view restore timer when the view key did not change", async () => {
        const card = await mountBusyCard();
        giveMapLayout(card);
        // A tile entity changes: the card renders, but the map view stays where it is.
        const tileConfig = config({ tiles: [{ entity: "sensor.busy_1", label: "Busy" }] });
        card.element.setConfig(tileConfig);
        await settle(card.element, 1_000);

        expect((card.element as unknown as MapViewCard).restoredMapViewKey).toBeDefined();
        const restore = vi.spyOn(card.element as unknown as MapViewCard, "_restoreMapView");
        const counts = await measure(async () => {
            for (let i = 0; i < 10; i++) {
                card.element.hass = withState(card.element.hass as MockHass, "sensor.busy_1", { state: `v${i}` }).hass;
                await card.element.updateComplete;
            }
        });
        expect(card.shadowRoot.textContent).toContain("V9");
        expect(counts.timers).toBe(0);
        expect(restore).not.toHaveBeenCalled();
    });

    it("restores the stored view of a card attached again after it was mounted without a layout box", async () => {
        const clock = useHarnessClock();
        const card = await mountCard(config({ persist_map_view: true, live_path: undefined }), busyHass());
        await card.fireMapLoad();
        await clock.advance(1_000);
        const element = card.element as unknown as MapViewCard;
        // Mounted in a hidden view: nothing could be restored yet.
        expect(element.restoredMapViewKey).toBeUndefined();
        setMapView(element._getMapViewKey(), { scale: 2, x: -40, y: -30, rotation: 0, width: 400 });

        // A view switch detaches it; it comes back laid out.
        const parent = card.element.parentElement as HTMLElement;
        card.element.remove();
        giveMapLayout(card);
        parent.appendChild(card.element);
        await settle(card.element, 200);

        expect({ scale: element.mapScale, x: element.mapX, y: element.mapY }).toEqual({ scale: 2, x: -40, y: -30 });
        expect(element.restoredMapViewKey).toBe(element._getMapViewKey());
    });

    it("restores the stored view once a card mounted without a layout box is laid out", async () => {
        const clock = useHarnessClock();
        const original = globalThis.ResizeObserver;
        let resized: ResizeObserverCallback | undefined;
        globalThis.ResizeObserver = class {
            public constructor(callback: ResizeObserverCallback) {
                resized = callback;
            }
            public observe(): void {}
            public unobserve(): void {}
            public disconnect(): void {}
        } as unknown as typeof ResizeObserver;
        try {
            const card = await mountCard(config({ persist_map_view: true, live_path: undefined }), busyHass());
            await card.fireMapLoad();
            await clock.advance(1_000);
            const element = card.element as unknown as MapViewCard;
            expect(element.restoredMapViewKey).toBeUndefined();
            setMapView(element._getMapViewKey(), { scale: 2, x: -40, y: -30, rotation: 0, width: 400 });

            // The hidden view is opened: the map gets its box, and nothing in Home Assistant changes.
            giveMapLayout(card);
            resized?.([], {} as ResizeObserver);
            await settle(card.element);

            expect({ scale: element.mapScale, x: element.mapX, y: element.mapY }).toEqual({ scale: 2, x: -40, y: -30 });
        } finally {
            globalThis.ResizeObserver = original;
        }
    });

    it("waits for the loaded image to be drawn before it centres the configured view", async () => {
        const clock = useHarnessClock();
        const card = await mountCard(
            config({ live_path: undefined, map_view: { scale: 2, x: 0, y: 0, rotation: 0 } }),
            busyHass(),
        );
        await clock.advance(1_000);
        // The content box follows the canvas, as in a browser: 400 px wide at the canvas's aspect.
        const zoomer = card.shadowRoot.getElementById("map-zoomer") as HTMLElement;
        const content = card.shadowRoot.getElementById("map-zoomer-content") as HTMLElement;
        const canvas = card.shadowRoot.getElementById("map-image") as HTMLCanvasElement;
        const contentHeight = (): number => (400 * canvas.height) / canvas.width;
        vi.spyOn(zoomer, "getBoundingClientRect").mockReturnValue(rect(400, 300));
        vi.spyOn(content, "getBoundingClientRect").mockImplementation(() => rect(400, contentHeight()));
        vi.spyOn(content, "offsetWidth", "get").mockReturnValue(400);
        vi.spyOn(content, "offsetHeight", "get").mockImplementation(contentHeight);

        // A cached snapshot: the image is complete, and the card renders before its load event.
        const image = card.shadowRoot.getElementById("map-image-source") as HTMLImageElement;
        Object.defineProperty(image, "naturalWidth", { configurable: true, value: 200 });
        Object.defineProperty(image, "naturalHeight", { configurable: true, value: 150 });
        card.element.requestUpdate();
        await card.element.updateComplete;
        await card.fireMapLoad({ width: 200, height: 150 });

        // Centred on the drawn map (300 px tall at scale 2), not on the blank 300×150 canvas.
        const element = card.element as unknown as MapViewCard;
        expect({ scale: element.mapScale, x: element.mapX, y: element.mapY }).toEqual({ scale: 2, x: -200, y: -150 });
    });
});
