import { describe, expect, it, vi } from "vitest";

import template from "../../src/model/generators/platform_templates/johnnyh1975_roomba_plus.json";
import { PlatformGenerator } from "../../src/model/generators/platform-generator";
import { MapMode } from "../../src/model/map_mode/map-mode";
import type { MapModeConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle, MockHass } from "../harness";
import {
    extractorRoom,
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    settle,
    useHarnessClock,
    withState,
} from "../harness";

/**
 * `roomba_plus.clean_room` and `roomba_plus.smart_start` take a list of rooms of any length, so the
 * template sets no limit of its own: a sixth room could not be selected before.
 */
const SEVEN_ROOM_IDS = ["1", "2", "3", "4", "5", "6", "7"] as const;

const ROOMBA_MODES = [
    {
        template: "vacuum_clean_segment",
        domain: "roomba_plus",
        service: "clean_room",
        payload: (entityId: string, rooms: readonly string[]) => ({
            entity_id: entityId,
            room_name: [...rooms],
            ordered: true,
        }),
    },
    {
        template: "vacuum_clean_segment_two_pass",
        domain: "roomba_plus",
        service: "clean_room",
        payload: (entityId: string, rooms: readonly string[]) => ({
            entity_id: entityId,
            room_name: [...rooms],
            ordered: true,
            two_pass: true,
        }),
    },
    {
        template: "vacuum_clean_segment_with_blocking",
        domain: "roomba_plus",
        service: "smart_start",
        payload: (entityId: string, rooms: readonly string[]) => ({
            entity_id: entityId,
            rooms: [...rooms],
        }),
    },
] as const;

function sevenRoomHass(): { fixture: ReturnType<typeof loadSyntheticFixture>; hass: MockHass } {
    const fixture = loadSyntheticFixture();
    const rooms = Object.fromEntries(
        SEVEN_ROOM_IDS.map((id, index) => [
            id,
            extractorRoom(100 + index * 200, 200, 260 + index * 200, 600, `Room ${id}`),
        ]),
    );
    const hass = withState(fixtureHass(fixture), fixture.camera.entity_id, {
        attributes: { ...fixture.camera.attributes, rooms },
    }).hass;
    return { fixture, hass };
}

async function mountRoombaCard(
    mode: Record<string, unknown>,
): Promise<{ card: CardHandle; hass: MockHass; vacuumEntity: string }> {
    useHarnessClock();
    const { fixture, hass } = sevenRoomHass();
    const config: XiaomiVacuumMapCardConfig = {
        ...fixtureConfig(fixture),
        vacuum_platform: PlatformGenerator.JOHNNYH1975_ROOMBA_PLUS,
        map_modes: [mode as unknown as MapModeConfig],
        tiles: [],
        icons: [],
        persist_map_view: false,
    };
    const card = await mountCard(config, hass);
    await card.fireMapLoad();
    return { card, hass, vacuumEntity: config.entity };
}

async function clickRoom(card: CardHandle, id: string): Promise<void> {
    const polygon = card.shadowRoot.querySelector(`.room-${id}-wrapper .room-outline`);
    if (!polygon) throw new Error(`room ${id} has no clickable outline`);
    polygon.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await settle(card.element);
}

async function runSelection(card: CardHandle): Promise<void> {
    const button = card.shadowRoot.querySelector(".map-actions-item.main");
    if (!button) throw new Error("the card has no run button");
    button.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await settle(card.element, 400);
}

describe("the Roomba+ room modes", () => {
    const modeOf = (config: object) => new MapMode(PlatformGenerator.JOHNNYH1975_ROOMBA_PLUS, config as never, "en");

    it("covers every Roomba+ mode template", () => {
        expect(ROOMBA_MODES.map(mode => mode.template).sort()).toEqual(
            Object.keys(template.map_modes.templates).sort(),
        );
    });

    it.each(Object.keys(template.map_modes.templates))("%s has no room limit of its own", name => {
        const withoutLimit = modeOf({ selection_type: "ROOM" }).maxSelections;
        expect(modeOf({ template: name }).maxSelections).toBe(withoutLimit);
    });

    it.each(ROOMBA_MODES)(
        "$template selects 6+ rooms and sends every selected room in one service call",
        async ({ template: modeTemplate, domain, service, payload }) => {
            const { card, hass, vacuumEntity } = await mountRoombaCard({ template: modeTemplate });

            for (const id of SEVEN_ROOM_IDS) await clickRoom(card, id);
            await runSelection(card);

            const calls = vi.mocked(hass.callService).mock.calls;
            expect(calls).toHaveLength(1);
            expect(calls[0].slice(0, 3)).toEqual([domain, service, payload(vacuumEntity, SEVEN_ROOM_IDS)]);
        },
    );

    it.each(ROOMBA_MODES)(
        "$template still enforces an explicit max_selections from the card config",
        async ({ template: modeTemplate, domain, service, payload }) => {
            const { card, hass, vacuumEntity } = await mountRoombaCard({
                template: modeTemplate,
                max_selections: 3,
            });

            for (const id of ["1", "2", "3", "4"]) await clickRoom(card, id);
            await runSelection(card);

            const calls = vi.mocked(hass.callService).mock.calls;
            expect(calls).toHaveLength(1);
            expect(calls[0].slice(0, 3)).toEqual([domain, service, payload(vacuumEntity, ["1", "2", "3"])]);
        },
    );
});
