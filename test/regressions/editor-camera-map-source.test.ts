import { expect, it } from "vitest";

import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountEditor, useHarnessClock } from "../harness";

type CameraPicker = { _cameraChanged: (event: unknown) => void };

async function pickCamera(mapSource: Record<string, unknown>): Promise<unknown> {
    useHarnessClock();
    const fixture = loadSyntheticFixture();
    const config = { ...fixtureConfig(fixture), map_source: mapSource } as unknown as XiaomiVacuumMapCardConfig;
    const editor = await mountEditor(config, fixtureHass(fixture));
    let changed: XiaomiVacuumMapCardConfig | undefined;
    editor.element.addEventListener("config-changed", event => (changed = (event as CustomEvent).detail.config));
    (editor.element as unknown as CameraPicker)._cameraChanged({ detail: { value: "camera.other" }, target: {} });
    return changed?.map_source;
}

it("keeps the other map_source options when the camera changes", async () => {
    const options = { crop: { top: 10 }, room_outlines: "selected", room_labels: false };
    expect(await pickCamera({ camera: "camera.vacuum_map", ...options })).toEqual({
        camera: "camera.other",
        ...options,
    });
});

it("replaces a static image, which cannot be combined with a camera", async () => {
    expect(await pickCamera({ image: "/local/map.png", crop: { top: 10 } })).toEqual({
        camera: "camera.other",
        crop: { top: 10 },
    });
});
