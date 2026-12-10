import { afterEach, describe, expect, it, vi } from "vitest";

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
 * What the run button shows instead of sending: a hold (and, with `debug: true`, every tap) builds
 * the service call, and with `debug: true` a double tap gives the preset's config. Both used to open
 * a blocking `window.alert` (the double tap's in fixed English, pointing at the console), and a hold
 * cleared the selection it had just shown. Now the button copies the JSON and says so on itself, with
 * the JSON one tap away (open at once when the browser refused the copy), and the selection stays.
 * Without `debug` no double tap is bound, so a tap runs at once (`run-button-no-wait.test.ts`).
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

let log: ReturnType<typeof vi.spyOn>;
let alert: ReturnType<typeof vi.spyOn>;

afterEach(() => {
    vi.restoreAllMocks();
});

/** `copied`: whether the browser takes the copy (`document.execCommand("copy")`). */
async function mount(extra: Partial<XiaomiVacuumMapCardConfig> = {}, copied = true): Promise<CardHandle> {
    useHarnessClock();
    log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    alert = vi.spyOn(window, "alert");
    Object.defineProperty(document, "execCommand", {
        value: vi.fn(() => copied),
        configurable: true,
        writable: true,
    });
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    const hass = fixtureHass(loadSyntheticFixture());
    hass.callService = vi.fn(() => Promise.resolve()) as never;
    const card = await mountCard(
        {
            ...fixtureConfig(loadSyntheticFixture()),
            map_modes: [ROOM_MODE],
            tiles: [],
            icons: [],
            persist_map_view: false,
            ...extra,
        },
        hass,
    );
    await card.fireMapLoad();
    card.shadowRoot
        .querySelector(".room-1-wrapper .room-outline")!
        .dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
    await settle(card.element);
    return card;
}

const runButton = (card: CardHandle): HTMLElement =>
    card.shadowRoot.querySelector<HTMLElement>(".map-actions-item.main")!;
const selected = (card: CardHandle): number =>
    (card.element as unknown as { selectedRooms: unknown[] }).selectedRooms.length;
const sent = (card: CardHandle): number => vi.mocked(card.hass.callService).mock.calls.length;
const pill = (card: CardHandle): HTMLElement | null => card.shadowRoot.querySelector(".run-feedback");
const code = (card: CardHandle): HTMLElement | null => card.shadowRoot.querySelector(".run-feedback .feedback-code");
const status = (card: CardHandle): string =>
    [...card.shadowRoot.querySelectorAll('[role="status"]')].map(n => n.textContent ?? "").join(" ");

function click(card: CardHandle, detail = 1): void {
    runButton(card).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true }));
    runButton(card).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, detail }));
}

async function hold(card: CardHandle): Promise<void> {
    runButton(card).dispatchEvent(new MouseEvent("mousedown", { bubbles: true, composed: true }));
    await vi.advanceTimersByTimeAsync(600);
    runButton(card).dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, detail: 1 }));
    await settle(card.element, 0);
}

describe("a hold on the run button", () => {
    it("copies the call, says so on the button, sends nothing and keeps the selection", async () => {
        const card = await mount();
        await hold(card);

        const message = cardMessage(card)!;
        expect(message).toMatchObject({ place: "run", tone: "neutral", title: "Service call copied" });
        expect(JSON.parse(message.code!)).toMatchObject({ service: "send_command", domain: "vacuum" });
        expect(document.execCommand).toHaveBeenCalledWith("copy");
        expect(log).toHaveBeenCalledWith(message.code);
        expect(alert).not.toHaveBeenCalled();
        expect(sent(card)).toBe(0);
        expect(selected(card)).toBe(1);
        // The words are drawn on the button and announced; the JSON is one tap away, never spoken.
        expect(pill(card)?.textContent).toContain("Service call copied");
        expect(code(card)).toBeNull();
        expect(status(card)).toContain("Service call copied");
        expect(status(card)).not.toContain("send_command");
        expect(runButton(card).getAttribute("aria-label")).not.toContain("send_command");

        // A tap on the message opens the JSON, and a tap inside it (to select it) leaves it open.
        pill(card)!.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
        await settle(card.element, 0);
        expect(code(card)?.textContent).toBe(message.code);
        code(card)!.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true }));
        await settle(card.element, 0);
        expect(code(card)).not.toBeNull();
    });

    it("opens the JSON at once and says it could not copy when the browser refused", async () => {
        const card = await mount({}, false);
        await hold(card);

        expect(cardMessage(card)).toMatchObject({ tone: "neutral", title: "Couldn't copy the service call" });
        expect(code(card)?.textContent).toContain("app_segment_clean");
        expect(alert).not.toHaveBeenCalled();
    });

    it("lets the next run send what the hold showed", async () => {
        const card = await mount();
        await hold(card);
        // The first tap reaches the message (it opens the JSON, the next one dismisses it), as a
        // tap on any message with words does; then a tap runs the kept selection.
        click(card);
        click(card);
        await settle(card.element, 0);
        click(card);
        await settle(card.element, 0);
        expect(sent(card)).toBe(1);
        expect(JSON.stringify(vi.mocked(card.hass.callService).mock.calls[0])).toContain("app_segment_clean");
    });

    it("is pressed with a key held past the hold time", async () => {
        const card = await mount();
        runButton(card).focus();
        runButton(card).dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
        await vi.advanceTimersByTimeAsync(600);
        runButton(card).dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", bubbles: true, composed: true }));
        await settle(card.element, 0);
        expect(cardMessage(card)).toMatchObject({ title: "Service call copied" });
        expect(sent(card)).toBe(0);
    });
});

describe("the debug double tap", () => {
    it("is not bound without debug: a double click is two taps and the second is no run", async () => {
        const card = await mount();
        click(card, 1);
        await vi.advanceTimersByTimeAsync(100);
        click(card, 2);
        await settle(card.element, 0);
        expect(sent(card)).toBe(1);
        expect(log).not.toHaveBeenCalled();
    });

    it("with debug: true copies the preset's config and shows it on the button", async () => {
        const card = await mount({ debug: true });
        click(card, 1);
        await vi.advanceTimersByTimeAsync(100);
        click(card, 2);
        await settle(card.element, 300);

        const message = cardMessage(card)!;
        expect(message).toMatchObject({ place: "run", tone: "neutral", title: "Preset config copied" });
        const preset = JSON.parse(message.code!);
        expect(preset.map_modes[0].name).toBe("Rooms");
        expect(preset).not.toHaveProperty("title");
        expect(alert).not.toHaveBeenCalled();
        expect(sent(card)).toBe(0);
    });

    it("with debug: true a single tap shows the call after the double-tap window, sending nothing", async () => {
        const card = await mount({ debug: true });
        click(card, 1);
        await settle(card.element, 300);
        expect(cardMessage(card)).toMatchObject({ title: "Service call copied" });
        expect(sent(card)).toBe(0);
        expect(selected(card)).toBe(1);
    });
});
