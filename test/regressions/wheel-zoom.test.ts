import { expect, it } from "vitest";

import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, useHarnessClock } from "../harness";

it("applies reciprocal wheel steps and clamps large steps to the map zoom limits", async () => {
    useHarnessClock();
    const fixture = loadSyntheticFixture();
    const card = await mountCard({ ...fixtureConfig(fixture), persist_map_view: false }, fixtureHass(fixture));
    await card.fireMapLoad();
    const zoomer = card.shadowRoot.getElementById("map-zoomer") as HTMLElement & { scale: number };
    const wheel = (deltaY: number, ctrlKey = false) => {
        // happy-dom’s WheelEvent omits mouse coordinates and modifiers.
        const event = new MouseEvent("wheel", { ctrlKey, cancelable: true, clientX: 120, clientY: 80 });
        zoomer.dispatchEvent(Object.assign(event, { deltaY, deltaMode: 0 }));
        return zoomer.scale;
    };

    expect(wheel(100)).toBe(0.75);
    expect(wheel(-100)).toBe(1);
    expect(wheel(-300)).toBe(2);
    expect(wheel(100, true)).toBe(1);
    expect(wheel(13)).toBeCloseTo(300 / 313, 5);
    expect(wheel(300)).toBe(0.5);
    expect(wheel(-60000)).toBe(100);
});
