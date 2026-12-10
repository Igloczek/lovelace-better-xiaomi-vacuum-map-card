import { expect, type Page } from "@playwright/test";

import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";

/**
 * Map view helpers shared by the map-view specs on the synthetic fixture (`camera.vacuum_map`):
 * mounting, the card width, the view centre read from the rendered transform, and how far the
 * living room's outline is from the room in the rendered image.
 */
export const CARD = "better-xiaomi-vacuum-map-card";
export const STORE_KEY = "better-xiaomi-vacuum-map-card.map-view";

export interface VisualHarness {
    ready: boolean;
    hass: Record<string, unknown> & { states: Record<string, Record<string, unknown>> };
    mount: (config: XiaomiVacuumMapCardConfig) => Promise<boolean>;
    setZoom: (scale: number, anchor?: { x: number; y: number }) => Promise<{ mapScale: number; realScale: number }>;
}

export type VisualWindow = Window & { visualHarness: VisualHarness };

export interface Fraction {
    x: number;
    y: number;
}

export function cardConfig(overrides: Partial<XiaomiVacuumMapCardConfig> = {}): XiaomiVacuumMapCardConfig {
    return {
        type: "custom:better-xiaomi-vacuum-map-card",
        entity: "vacuum.roborock_s7",
        map_source: { camera: "camera.vacuum_map" },
        calibration_source: { camera: true },
        vacuum_platform: "Xiaomi Miio",
        map_modes: [{ template: "vacuum_clean_segment" }],
        tiles: [],
        icons: [],
        persist_map_view: true,
        ...overrides,
    };
}

export async function mount(page: Page, config: XiaomiVacuumMapCardConfig): Promise<void> {
    await page.evaluate(input => (window as unknown as VisualWindow).visualHarness.mount(input), config);
    await expect(page.locator(CARD)).toBeVisible();
}

export async function setContainerWidth(page: Page, width: number): Promise<void> {
    await page.setViewportSize({ width: Math.max(800, width + 40), height: 1100 });
    await page.evaluate(cardWidth => {
        const root = document.getElementById("card-root");
        if (root) root.style.width = `${cardWidth}px`;
    }, width);
}

export function nextLayout(page: Page): Promise<void> {
    return page.evaluate(
        () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
    );
}

/** Frames the content point at `anchor` (fractions of the content box) in the viewport centre. */
export async function setZoom(page: Page, scale: number, anchor: Fraction): Promise<void> {
    const result = await page.evaluate(
        input => (window as unknown as VisualWindow).visualHarness.setZoom(input.scale, input.anchor),
        { scale, anchor },
    );
    expect(result.mapScale).toBeCloseTo(scale, 5);
}

/**
 * The map point in the middle of the map viewport, as a fraction of the untransformed content box.
 *
 * Read from the transform the browser renders, so it is what the user sees, independent of the
 * card's own bookkeeping and of the card width.
 */
export function viewCentre(page: Page): Promise<Fraction> {
    return page.evaluate(() => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
        const root = card.shadowRoot as ShadowRoot;
        const zoomer = root.getElementById("map-zoomer") as HTMLElement;
        const content = root.getElementById("map-zoomer-content") as HTMLElement;
        const matrix = new DOMMatrix(getComputedStyle(content).transform);
        const viewport = zoomer.getBoundingClientRect();
        const point = matrix.inverse().transformPoint(new DOMPoint(viewport.width / 2, viewport.height / 2));
        return { x: point.x / content.offsetWidth, y: point.y / content.offsetHeight };
    });
}

export function cardState(page: Page): Promise<{ mapScale: number; mapRotation: number; realScale: number }> {
    return page.evaluate(() => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as unknown as {
            mapScale: number;
            mapRotation: number;
            realScale: number;
        };
        return { mapScale: card.mapScale, mapRotation: card.mapRotation, realScale: card.realScale };
    });
}

/**
 * Largest distance, in screen pixels, between the living room's rendered outline and where that
 * room is in the rendered map image. Works at any zoom, rotation and image resolution because both
 * boxes are measured on screen and the room is given as a fraction of the image.
 */
export function livingRoomAlignmentError(page: Page): Promise<number> {
    return page.evaluate(() => {
        const card = document.querySelector("better-xiaomi-vacuum-map-card") as HTMLElement;
        const root = card.shadowRoot as ShadowRoot;
        const image = root.getElementById("map-image") as HTMLElement;
        const content = root.getElementById("map-zoomer-content") as HTMLElement;
        const polygon = root.querySelector(".room-1-wrapper polygon") as SVGGraphicsElement | null;
        if (!polygon) return Number.POSITIVE_INFINITY;
        // The room in fixture pixels (100..170 × 20..70 of 200 × 150), mapped through the content
        // transform to the screen.
        const matrix = new DOMMatrix(getComputedStyle(content).transform);
        const zoomerBox = (root.getElementById("map-zoomer") as HTMLElement).getBoundingClientRect();
        const toScreen = (fx: number, fy: number): DOMPoint => {
            const local = new DOMPoint(image.offsetWidth * fx, image.offsetHeight * fy);
            const p = matrix.transformPoint(local);
            return new DOMPoint(p.x + zoomerBox.x, p.y + zoomerBox.y);
        };
        const corners = [
            toScreen(100 / 200, 20 / 150),
            toScreen(170 / 200, 20 / 150),
            toScreen(100 / 200, 70 / 150),
            toScreen(170 / 200, 70 / 150),
        ];
        const xs = corners.map(c => c.x);
        const ys = corners.map(c => c.y);
        const expected = {
            x: Math.min(...xs),
            y: Math.min(...ys),
            right: Math.max(...xs),
            bottom: Math.max(...ys),
        };
        const outline = polygon.getBoundingClientRect();
        return Math.max(
            Math.abs(outline.x - expected.x),
            Math.abs(outline.y - expected.y),
            Math.abs(outline.right - expected.right),
            Math.abs(outline.bottom - expected.bottom),
        );
    });
}

export function storedEntryCount(page: Page): Promise<number> {
    return page.evaluate(key => Object.keys(JSON.parse(window.localStorage.getItem(key) ?? "{}")).length, STORE_KEY);
}

export function expectCentre(actual: Fraction, expected: Fraction, label: string): void {
    // 1 % of the map: well under a room, far above sub-pixel rounding.
    expect(Math.abs(actual.x - expected.x), `${label}: centre x ${actual.x.toFixed(3)}`).toBeLessThanOrEqual(0.01);
    expect(Math.abs(actual.y - expected.y), `${label}: centre y ${actual.y.toFixed(3)}`).toBeLessThanOrEqual(0.01);
}
