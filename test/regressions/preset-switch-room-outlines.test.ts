import { afterEach, expect, it, vi } from "vitest";

import { setPresetIndex } from "../../src/card/presets";
import { handleRoomColorClick } from "../../src/card/rooms";
import { MAP_REFRESH_INTERVAL_MS } from "../../src/model/map-refresh-policy";
import { RoomColorDetector } from "../../src/model/room-color-detector";
import { apartment, floor, map, presets, secondFloor } from "../fixtures/apartment/presets";
import {
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    settle,
    useHarnessClock,
    withState,
    type CardHandle,
} from "../harness";

let card: CardHandle;

afterEach(async () => {
    await card?.cleanup();
    vi.restoreAllMocks();
});

async function mount(swap: boolean, detect = true) {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    hass.states[apartment.entity_id] = apartment;
    hass.states[floor] = secondFloor(swap);
    const pixels = new Uint8ClampedArray(map.data);
    vi.spyOn(RoomColorDetector, "detect").mockImplementation((_image, rooms, converter) =>
        detect
            ? RoomColorDetector.detectFromImageData(
                  { width: map.width, height: map.height, data: pixels },
                  rooms,
                  converter,
              )
            : undefined,
    );
    card = await mountCard(presets(), hass);
    await card.fireMapLoad(map);
    await settle(card.element, 500);
    if (detect)
        expect(card.element.roomColorDetection?.regions.map(region => region.id)).toEqual(
            expect.arrayContaining(["10", "11"]),
        );
    return pixels;
}

async function switchTo(index: number) {
    setPresetIndex(card.element, index, true);
    await settle(card.element, 500);
}

function outline(id: number) {
    return card.shadowRoot.querySelector(`.room-${id}-wrapper .room-outline`)?.getAttribute("points");
}

async function tapKitchen() {
    vi.spyOn(card.element, "_getMousePosition").mockReturnValue({
        x: 60 * card.element.realScale,
        y: 30 * card.element.realScale,
    } as never);
    handleRoomColorClick(card.element, new MouseEvent("click"));
    await settle(card.element);
    return card.element.selectedRooms.map(room => String(room.toVacuum()));
}

it("drops the old outline and colour hit test before loading the floor with swapped ids", async () => {
    await mount(true);
    const kitchen = outline(10);
    expect(kitchen).toBeTruthy();
    await switchTo(2);
    expect.soft(outline(10)).not.toBe(kitchen);
    expect.soft(await tapKitchen()).toEqual([]);
    await card.fireMapLoad(map);
    expect(outline(11)).toBe(kitchen);
    expect(await tapKitchen()).toEqual(["11"]);
});

it("traces equal geometry afresh even when the new camera returns a blank image", async () => {
    const pixels = await mount(false);
    await switchTo(2);
    pixels.fill(0);
    await card.fireMapLoad(map);
    expect(RoomColorDetector.detect).toHaveBeenCalledTimes(2);
    expect(card.element.selectableRooms.some(room => room.hasImageOutline)).toBe(false);
    expect(await tapKitchen()).toEqual([]);
});

it("keeps the detection and tap targets on the same camera without another load", async () => {
    await mount(true);
    const detection = card.element.roomColorDetection;
    const kitchen = outline(10);
    await switchTo(1);
    expect(card.element.roomColorDetection).toBe(detection);
    expect(outline(10)).toBe(kitchen);
    expect(await tapKitchen()).toEqual(["10"]);
});

for (const switching of [true, false]) {
    const scenario = switching ? "while switching to a new camera" : "on the same camera";
    it(`refreshes fallback outlines and keeps the selected id when bounds change ${scenario}`, async () => {
        await mount(false, switching);
        if (switching) {
            vi.mocked(RoomColorDetector.detect).mockReturnValue(undefined);
            await switchTo(2);
        }

        const livingRoom = outline(11);
        expect(livingRoom).toBeTruthy();
        expect(outline(10)).not.toBe(livingRoom);
        const kitchen = card.element.selectableRooms.find(room => String(room.toVacuum()) === "10")!;
        await kitchen.click();
        await settle(card.element);
        expect(card.element.selectedRooms.map(room => String(room.toVacuum()))).toEqual(["10"]);

        const camera = switching ? floor : apartment.entity_id;
        const updated = withState(card.hass, camera, {
            attributes: { ...card.hass.states[camera].attributes, rooms: secondFloor(true).attributes.rooms },
            last_updated: "2026-11-01T10:00:10.000Z",
        });
        await card.updateHass(updated.hass);
        if (switching) await card.fireMapLoad(map);
        await settle(card.element, MAP_REFRESH_INTERVAL_MS);
        await card.fireMapLoad(map);
        expect(outline(10)).toBe(livingRoom);
        expect(card.element.selectedRooms.map(room => String(room.toVacuum()))).toEqual(["10"]);
    });
}
