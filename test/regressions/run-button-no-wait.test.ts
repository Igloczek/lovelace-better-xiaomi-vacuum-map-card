import { describe, expect, it, vi } from "vitest";

import type { MapModeConfig, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CardHandle } from "../harness";
import {
    cardMessage,
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    settle,
    useHarnessClock,
} from "../harness";

/**
 * Start sends its call at the press, with no wait.
 *
 * The run button used to bind a double tap (a debug gesture that logged the preset), so the action
 * handler held every tap back 250 ms to see whether a second one followed: every run left a quarter
 * of a second late. The suite missed it because every run test waited 400 ms after its tap "for the
 * double-tap window". These tests advance no clock between the press and the check.
 */

const ROOM_MODE = {
    name: "Rooms",
    icon: "mdi:floor-plan",
    selection_type: "ROOM",
    repeats_type: "NONE",
    service_call_schema: {
        service: "vacuum.send_command",
        service_data: { entity_id: "[[entity_id]]", command: "app_segment_clean", params: "[[selection]]" },
    },
} as unknown as MapModeConfig;

async function mount(
    extra: Partial<XiaomiVacuumMapCardConfig> = {},
    answer: () => Promise<unknown> = () => Promise.resolve(),
): Promise<CardHandle> {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    hass.callService = vi.fn(answer) as never;
    const config: XiaomiVacuumMapCardConfig = {
        ...fixtureConfig(loadSyntheticFixture()),
        map_modes: [ROOM_MODE],
        tiles: [],
        icons: [],
        persist_map_view: false,
        ...extra,
    };
    const card = await mountCard(config, hass);
    await card.fireMapLoad();
    card.shadowRoot
        .querySelector(".room-1-wrapper .room-outline")!
        .dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await settle(card.element);
    return card;
}

const runButton = (card: CardHandle): HTMLElement =>
    card.shadowRoot.querySelector<HTMLElement>(".map-actions-item.main")!;

/** Lets promises run without moving the clock: a timer of any length cannot fire. */
async function noTime(): Promise<void> {
    for (let i = 0; i < 10; i++) await vi.advanceTimersByTimeAsync(0);
}

const sent = (card: CardHandle): number =>
    (card.hass.callService as unknown as ReturnType<typeof vi.fn>).mock.calls.filter(
        c => c[0] === "vacuum" && c[1] === "send_command",
    ).length;

describe("Start sends at the press", () => {
    it("a click sends the call with no clock advanced", async () => {
        const card = await mount();
        runButton(card).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true }));
        runButton(card).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, detail: 1 }));
        await noTime();
        expect(sent(card)).toBe(1);
    });

    it("a tap on a touch screen sends the call with no clock advanced", async () => {
        const card = await mount();
        const touch = { identifier: 1, target: runButton(card), pageX: 10, pageY: 10 };
        runButton(card).dispatchEvent(
            new TouchEvent("touchstart", { bubbles: true, composed: true, touches: [touch as never] }),
        );
        runButton(card).dispatchEvent(new TouchEvent("touchend", { bubbles: true, composed: true, cancelable: true }));
        await noTime();
        expect(sent(card)).toBe(1);
    });

    it("Enter sends the call with no clock advanced", async () => {
        const card = await mount();
        runButton(card).focus();
        runButton(card).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
        runButton(card).dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true, composed: true }));
        await noTime();
        expect(sent(card)).toBe(1);
    });
});

/**
 * The 250 ms window also swallowed the second tap of a habitual double tap. Without it, a call that
 * Home Assistant answers at once ends the in-flight guard before the second tap, which would send
 * the same run again (`clean_selection_on_start: false` keeps the selection). A second tap soon
 * after the one that sent a run is ignored; a later one runs again.
 */
describe("a double tap on Start sends one run", () => {
    const click = (card: CardHandle, detail: number): void => {
        runButton(card).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true }));
        runButton(card).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, detail }));
    };
    const touch = (card: CardHandle): void => {
        const point = { identifier: 1, target: runButton(card), pageX: 10, pageY: 10 };
        runButton(card).dispatchEvent(
            new TouchEvent("touchstart", { bubbles: true, composed: true, touches: [point as never] }),
        );
        runButton(card).dispatchEvent(new TouchEvent("touchend", { bubbles: true, composed: true, cancelable: true }));
    };

    it("a double click sends once", async () => {
        const card = await mount({ clean_selection_on_start: false });
        click(card, 1);
        await noTime();
        await vi.advanceTimersByTimeAsync(120);
        click(card, 2);
        await settle(card.element, 1000);
        expect(sent(card)).toBe(1);
    });

    it("two quick touch taps send once", async () => {
        const card = await mount({ clean_selection_on_start: false });
        touch(card);
        await noTime();
        await vi.advanceTimersByTimeAsync(200);
        touch(card);
        await settle(card.element, 1000);
        expect(sent(card)).toBe(1);
    });

    it("a tap after the double-tap time runs again", async () => {
        const card = await mount({ clean_selection_on_start: false });
        click(card, 1);
        await settle(card.element, 700);
        click(card, 1);
        await noTime();
        expect(sent(card)).toBe(2);
    });

    it("a quick second tap on a run that failed opens its reason, as before", async () => {
        const card = await mount({}, () => Promise.reject(new Error("vacuum said no")));
        click(card, 1);
        await noTime();
        expect(cardMessage(card)).toMatchObject({ tone: "failure", reason: "vacuum said no" });
        click(card, 2);
        await noTime();
        expect((card.element as unknown as { actionFeedback: { expanded: boolean } }).actionFeedback.expanded).toBe(
            true,
        );
        expect(sent(card)).toBe(1);
    });

    it("two quick map taps in a run_immediately mode both run: each is a new selection", async () => {
        const card = await mount({ map_modes: [{ ...ROOM_MODE, run_immediately: true } as MapModeConfig] });
        // `mount` tapped room 1, which ran; room 2 right after runs too.
        await noTime();
        card.shadowRoot
            .querySelector(".room-2-wrapper .room-outline")!
            .dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
        await noTime();
        expect(sent(card)).toBe(2);
    });
});
