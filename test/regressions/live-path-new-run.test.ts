import { expect, it } from "vitest";

import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, useHarnessClock } from "../harness";

const CAMERA = "camera.vacuum_map";

function cleaningAt(x: number, changed: string, updated: string): ReturnType<typeof fixtureHass> {
    const hass = fixtureHass(loadSyntheticFixture());
    const vacuum = fixtureConfig(loadSyntheticFixture()).entity;
    const times = { last_changed: changed, last_updated: updated };
    const camera = hass.states[CAMERA];
    const attributes = { ...camera.attributes, vacuum_position: { x, y: x } };
    hass.states = {
        ...hass.states,
        [vacuum]: { ...hass.states[vacuum], state: "cleaning", ...times },
        [CAMERA]: { ...camera, ...times, attributes },
    };
    return hass;
}

async function points(hass: ReturnType<typeof fixtureHass>): Promise<unknown> {
    const config = { ...fixtureConfig(loadSyntheticFixture()), tiles: [], icons: [], live_path: true };
    const card = await mountCard(config as XiaomiVacuumMapCardConfig, hass);
    await card.fireMapLoad();
    const path = card.element.livePath?.points;
    await card.cleanup();
    return path;
}

it("does not join a run to an earlier one that ended while the card was closed", async () => {
    useHarnessClock();
    const morning = "2026-07-15T08:00:00Z";
    expect(await points(cleaningAt(100, morning, morning))).toEqual([[100, 100]]);
    // Reopened later in the same run: the path goes on.
    expect(await points(cleaningAt(200, morning, "2026-07-15T08:40:00Z"))).toHaveLength(2);
    // Reopened in the next run: a new path.
    const evening = "2026-07-15T18:00:00Z";
    expect(await points(cleaningAt(300, evening, evening))).toEqual([[300, 300]]);
});
