import { describe, expect, it } from "vitest";

import { EVENT_ROOM_CONFIG } from "../../src/const";
import type { EditorHandle } from "../harness";
import type { RoomConfig, RoomConfigEventData, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import {
    fireRoomConfig,
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountEditor,
    mountPage,
    SECOND_CAMERA,
    SECOND_VACUUM,
    settle,
    useHarnessClock,
    withSecondCamera,
    withSecondVacuum,
} from "../harness";

const ROOMS_A = ["0", "1", "2"];

function roomIdsOf(config: XiaomiVacuumMapCardConfig | undefined): string[] {
    return (config?.map_modes ?? []).flatMap(mode =>
        (mode.predefined_selections ?? []).map(selection => String((selection as RoomConfig).id)),
    );
}

function findGenerateButton(root: ShadowRoot): HTMLElement {
    // By its control, not its words: for 2 s after a generation the button says "Config set!".
    const button =
        root.querySelector('ha-button[data-control="rooms-config"]') ??
        Array.from(root.querySelectorAll("ha-button")).find(candidate =>
            (candidate.textContent ?? "").includes("Generate rooms config"),
        );
    if (!button) throw new Error("editor did not render the Generate rooms config button");
    return button as HTMLElement;
}

/** Records the room ids of every `config-changed` an editor emits. */
function recordConfigChanges(editor: EditorHandle): string[][] {
    const changes: string[][] = [];
    editor.element.addEventListener("config-changed", event => {
        changes.push(roomIdsOf((event as CustomEvent<{ config: XiaomiVacuumMapCardConfig }>).detail.config));
    });
    return changes;
}

describe("room-config events are scoped to a card (#944)", () => {
    it("only answers the editor that asked", async () => {
        useHarnessClock();
        const fixture = loadSyntheticFixture();
        const configA = fixtureConfig(fixture);
        const hassA = fixtureHass(fixture);
        const hassB = withSecondCamera(withSecondVacuum(hassA));
        const configB: XiaomiVacuumMapCardConfig = {
            ...configA,
            entity: SECOND_VACUUM,
            map_source: { camera: SECOND_CAMERA },
        };

        const page = await mountPage([
            { kind: "card", config: configA, hass: hassA, inEditorPreview: true },
            { kind: "card", config: configB, hass: hassB, inEditorPreview: true },
            { kind: "editor", config: configA, hass: hassA },
            { kind: "editor", config: configB, hass: hassB },
        ]);
        const [editorA, editorB] = page.editors;

        const roomConfigEvents: RoomConfigEventData[] = [];
        window.addEventListener(EVENT_ROOM_CONFIG, event => {
            roomConfigEvents.push((event as Event & { roomConfig: RoomConfigEventData }).roomConfig);
        });
        // Snapshot the room ids inside the listener so each `config-changed` event is recorded
        // against the config it carried; a stored reference would make every entry show the value
        // of the latest change.
        const changesForA = recordConfigChanges(editorA);
        const changesForB = recordConfigChanges(editorB);

        // Press "Generate rooms config" in editor A. Editor B never asks for anything.
        findGenerateButton(editorA.shadowRoot).click();
        await settle(editorA.element);

        // Desired behaviour: exactly one card answers, and only editor A accepts the answer.
        // The single assertion records every observable part of the leak, so the failure output
        // shows both the extra card answer and the rooms editor A ended up with.
        expect({
            answeredWithRooms: roomConfigEvents.map(event => (event.rooms ?? []).map(room => String(room.id))),
            editorAConfigs: changesForA,
            editorBConfigs: changesForB,
        }).toEqual({
            answeredWithRooms: [ROOMS_A],
            editorAConfigs: [ROOMS_A],
            editorBConfigs: [],
        });

        await page.cleanup();
    });

    it("accepts only its own answers when two editors share one entity and camera", async () => {
        useHarnessClock();
        const fixture = loadSyntheticFixture();
        const config = fixtureConfig(fixture);
        const hass = fixtureHass(fixture);

        // Same entity and camera everywhere: only the request id separates the two editors.
        const page = await mountPage([
            { kind: "card", config, hass, inEditorPreview: true },
            { kind: "card", config, hass, inEditorPreview: true },
            { kind: "editor", config, hass },
            { kind: "editor", config, hass },
        ]);
        const [editorA, editorB] = page.editors;

        let answerCount = 0;
        window.addEventListener(EVENT_ROOM_CONFIG, () => {
            answerCount++;
        });
        const changesForA = recordConfigChanges(editorA);
        const changesForB = recordConfigChanges(editorB);

        // Each request is answered by both mounted cards; two clicks produce four answers.
        findGenerateButton(editorA.shadowRoot).click();
        await settle(editorA.element);
        findGenerateButton(editorA.shadowRoot).click();
        await settle(editorA.element);

        expect({
            answerCount,
            editorAConfigs: changesForA,
            editorBConfigs: changesForB,
        }).toEqual({
            answerCount: 4,
            editorAConfigs: [ROOMS_A, ROOMS_A],
            editorBConfigs: [],
        });

        await page.cleanup();
    });

    it("answers from the card whose entity matches the request", async () => {
        useHarnessClock();
        const fixture = loadSyntheticFixture();
        const configA = fixtureConfig(fixture);
        const hassA = fixtureHass(fixture);
        // Same camera; only the entity differs, so only the entity check can separate the cards.
        const hassB = withSecondVacuum(hassA);
        const configB: XiaomiVacuumMapCardConfig = { ...configA, entity: SECOND_VACUUM };

        const page = await mountPage([
            { kind: "card", config: configA, hass: hassA, inEditorPreview: true },
            { kind: "card", config: configB, hass: hassB, inEditorPreview: true },
            { kind: "editor", config: configA, hass: hassA },
        ]);
        const [editor] = page.editors;

        const answeredBy: Array<string | undefined> = [];
        window.addEventListener(EVENT_ROOM_CONFIG, event => {
            answeredBy.push((event as Event & { roomConfig: RoomConfigEventData }).roomConfig.entity);
        });
        const changes = recordConfigChanges(editor);

        findGenerateButton(editor.shadowRoot).click();
        await settle(editor.element);

        expect({
            answeredBy,
            editorConfigs: changes,
        }).toEqual({
            answeredBy: [configA.entity],
            editorConfigs: [ROOMS_A],
        });

        await page.cleanup();
    });

    it("answers only for the camera it shows when one vacuum has two maps", async () => {
        useHarnessClock();
        const fixture = loadSyntheticFixture();
        const configA = fixtureConfig(fixture);
        // One robot, two maps (e.g. one per floor): the entity is identical, so only the camera
        // separates the cards. Camera B is mounted first and would answer first.
        const hass = withSecondCamera(fixtureHass(fixture));
        const configB: XiaomiVacuumMapCardConfig = {
            ...configA,
            map_source: { camera: SECOND_CAMERA },
        };

        const page = await mountPage([
            { kind: "card", config: configB, hass, inEditorPreview: true },
            { kind: "card", config: configA, hass, inEditorPreview: true },
            { kind: "editor", config: configA, hass },
        ]);
        const [editor] = page.editors;

        const answeredCameras: Array<string | undefined> = [];
        window.addEventListener(EVENT_ROOM_CONFIG, event => {
            answeredCameras.push((event as Event & { roomConfig: RoomConfigEventData }).roomConfig.camera);
        });
        const changes = recordConfigChanges(editor);

        findGenerateButton(editor.shadowRoot).click();
        await settle(editor.element);

        expect({
            answeredCameras,
            editorConfigs: changes,
        }).toEqual({
            answeredCameras: [configA.map_source.camera],
            editorConfigs: [ROOMS_A],
        });

        await page.cleanup();
    });
});

describe("editor room-config answers", () => {
    it("ignores an answer addressed to another entity", async () => {
        useHarnessClock();
        const fixture = loadSyntheticFixture();
        const config = fixtureConfig(fixture);
        const editor = await mountEditor(config, fixtureHass(fixture));
        const changes = recordConfigChanges(editor);

        // The card normally filters by entity before answering, so no mounted card can send this.
        // The editor still checks it: answer with a foreign entity and no request id, so only the
        // entity check can reject it.
        fireRoomConfig({
            modeIndex: -1,
            rooms: [
                {
                    id: "7",
                    outline: [
                        [100, 100],
                        [300, 100],
                        [300, 300],
                        [100, 300],
                    ],
                },
            ],
            entity: SECOND_VACUUM,
        });
        await settle(editor.element);

        expect({ configChanges: changes }).toEqual({ configChanges: [] });

        await editor.cleanup();
    });
});
