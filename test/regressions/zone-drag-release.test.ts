import { describe, expect, it } from "vitest";

import type { MapModeConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle, MockHass } from "../harness";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, settle, useHarnessClock } from "../harness";

/**
 * A zone lets go when the mouse button is released off it.
 *
 * The drag ended only on a `mouseup` over the zone or its handle. A release outside the map (or
 * over the map beside the zone, after a fast move) was never heard, so the zone stayed grabbed and
 * the next mouse move with no button pressed carried it on. A release anywhere now ends the drag,
 * and a move with no button pressed ends one whose release nobody heard (outside the window).
 * Touch drags end on `touchend`/`touchcancel` as before. `test/visual/zone-drag-release.spec.ts`
 * proves the same with real mouse and touch input in Chromium and WebKit.
 */

function mode(selectionType: string): MapModeConfig {
    return {
        name: selectionType,
        icon: "mdi:select-drag",
        selection_type: selectionType,
        repeats_type: "NONE",
        max_selections: 5,
        service_call_schema: { service: "vacuum.send_command", service_data: { params: "[[selection]]" } },
    } as MapModeConfig;
}

interface Rectangle {
    toVacuum(): number[];
    isSelected(): boolean;
    getMousePosition: () => { x: number; y: number };
    scaledMapToVacuum: () => number[];
}

async function mount(selectionType: string): Promise<CardHandle> {
    useHarnessClock();
    const config: XiaomiVacuumMapCardConfig = {
        ...fixtureConfig(loadSyntheticFixture()),
        map_modes: [mode(selectionType)],
        tiles: [],
        icons: [],
        persist_map_view: false,
    };
    const card = await mountCard(config, fixtureHass(loadSyntheticFixture()) as MockHass);
    await card.fireMapLoad();
    return card;
}

/** The card's only zone, with the pointer position under the test's control. */
function grab(card: CardHandle): { rectangle: Rectangle; moveTo: (point: number[]) => void } {
    const rectangle = (card.element as unknown as { selectedManualRectangles: Rectangle[] })
        .selectedManualRectangles[0];
    let at = [1000, 1000];
    rectangle.getMousePosition = () => ({ x: 0, y: 0 });
    rectangle.scaledMapToVacuum = () => at;
    return { rectangle, moveTo: point => (at = point) };
}

const mouse = (type: string, buttons: number): MouseEvent =>
    new MouseEvent(type, { bubbles: true, composed: true, button: 0, buttons });

function touch(type: string): Event {
    // happy-dom has no Touch constructor; the zone reads only `touches` and the position, which
    // the test stubs.
    const event = new Event(type, { bubbles: true, composed: true });
    Object.defineProperty(event, "touches", { value: type === "touchend" ? [] : [{}] });
    return event;
}

const SELECTION_TYPES = ["MANUAL_RECTANGLE", "MANUAL_ROTATABLE_RECTANGLE"];
const HANDLES = [".manual-rectangle", ".manual-rectangle-resize-circle"];

describe("a zone released off the map", () => {
    for (const selectionType of SELECTION_TYPES) {
        for (const handle of HANDLES) {
            it(`${selectionType}: a release outside the card lets go of ${handle}`, async () => {
                const card = await mount(selectionType);
                const { rectangle, moveTo } = grab(card);
                const target = card.shadowRoot.querySelector(handle)!;
                target.dispatchEvent(mouse("mousedown", 1));
                moveTo([1400, 1300]);
                target.dispatchEvent(mouse("mousemove", 1));
                const released = rectangle.toVacuum();
                expect(released).not.toEqual([]);

                // The button comes up outside the card: only the window hears it.
                document.body.dispatchEvent(mouse("mouseup", 0));
                await settle(card.element);
                expect(rectangle.isSelected(), "the zone is let go").toBe(false);
                expect(card.shadowRoot.querySelector(".manual-rectangle-wrapper.selected")).toBeNull();

                // The pointer comes back over the map with no button pressed: the zone stays.
                moveTo([2000, 2000]);
                target.dispatchEvent(mouse("mousemove", 0));
                card.shadowRoot.querySelector("#svg-wrapper")!.dispatchEvent(mouse("mousemove", 0));
                await settle(card.element);
                expect(rectangle.toVacuum()).toEqual(released);
            });
        }

        it(`${selectionType}: a move with no button pressed ends a drag whose release was never heard`, async () => {
            const card = await mount(selectionType);
            const { rectangle, moveTo } = grab(card);
            const zone = card.shadowRoot.querySelector("polygon.manual-rectangle")!;
            zone.dispatchEvent(mouse("mousedown", 1));
            moveTo([1400, 1300]);
            zone.dispatchEvent(mouse("mousemove", 1));
            const released = rectangle.toVacuum();

            // Released outside the browser window: no mouseup reaches the page at all.
            moveTo([2000, 2000]);
            card.shadowRoot.querySelector("#svg-wrapper")!.dispatchEvent(mouse("mousemove", 0));
            await settle(card.element);
            expect(rectangle.toVacuum()).toEqual(released);
            expect(rectangle.isSelected()).toBe(false);
        });

        it(`${selectionType}: a touch drag still moves the zone and ends on touchend`, async () => {
            const card = await mount(selectionType);
            const { rectangle, moveTo } = grab(card);
            const before = rectangle.toVacuum();
            const zone = card.shadowRoot.querySelector("polygon.manual-rectangle")!;
            zone.dispatchEvent(touch("touchstart"));
            moveTo([1400, 1300]);
            zone.dispatchEvent(touch("touchmove"));
            const moved = rectangle.toVacuum();
            expect(moved).not.toEqual(before);
            expect(rectangle.isSelected()).toBe(true);
            zone.dispatchEvent(touch("touchend"));
            await settle(card.element);
            expect(rectangle.isSelected()).toBe(false);
            expect(rectangle.toVacuum()).toEqual(moved);
        });
    }

    it("a release on the zone itself ends the drag there, once", async () => {
        const card = await mount("MANUAL_RECTANGLE");
        const { rectangle, moveTo } = grab(card);
        const zone = card.shadowRoot.querySelector("polygon.manual-rectangle")!;
        zone.dispatchEvent(mouse("mousedown", 1));
        moveTo([1400, 1300]);
        zone.dispatchEvent(mouse("mousemove", 1));
        let reachedWindow = 0;
        const count = (): void => void reachedWindow++;
        window.addEventListener("mouseup", count);
        zone.dispatchEvent(mouse("mouseup", 0));
        window.removeEventListener("mouseup", count);
        expect(rectangle.isSelected()).toBe(false);
        expect(reachedWindow, "the zone's own release does not bubble on").toBe(0);
    });
});
