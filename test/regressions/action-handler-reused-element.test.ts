import { beforeEach, describe, expect, it, vi } from "vitest";

import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import {
    type CardHandle,
    type HarnessClock,
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    settle,
    useHarnessClock,
    withState,
} from "../harness";

/**
 * Lit keeps an icon's or tile's element when the control in its slot changes (a control with
 * `conditions` replaced by another one). The gesture options (`double_tap_action`, `hold_action`)
 * must follow the control now shown, not the first one bound to the element: a later double tap
 * must fire, and a later control without one must not wait for a second tap.
 */

const VACUUM = "vacuum.roborock_s7";

const service = (name: string) => ({ action: "call-service", service: `script.${name}`, service_data: {} });

const docked = [{ entity: VACUUM, value: "docked" }];
const cleaning = [{ entity: VACUUM, value: "cleaning" }];

let clock: HarnessClock;

beforeEach(() => {
    clock = useHarnessClock();
});

async function mount(extra: Partial<XiaomiVacuumMapCardConfig>): Promise<CardHandle> {
    const fixture = loadSyntheticFixture();
    const hass = withState(fixtureHass(fixture), VACUUM, { state: "docked" }).hass;
    return mountCard({ ...fixtureConfig(fixture), ...extra } as XiaomiVacuumMapCardConfig, hass);
}

async function setState(card: CardHandle, state: string): Promise<void> {
    await card.updateHass(withState(card.hass, VACUUM, { state }).hass);
    await settle(card.element);
}

function called(card: CardHandle): string[] {
    return vi
        .mocked(card.hass.callService)
        .mock.calls.filter(call => call[0] === "script")
        .map(call => call[1] as string);
}

function click(target: Element, detail: number): void {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, composed: true, detail }));
}

function iconTarget(card: CardHandle, id: string): Element {
    const target = card.shadowRoot.querySelector(`[data-icon-id="${id}"]`);
    if (!target) throw new Error(`icon ${id} not rendered`);
    return target;
}

function tileTarget(card: CardHandle, id: string): Element {
    const target = card.shadowRoot.querySelector(`better-xvmc-tile[data-tile-id="${id}"] > div`);
    if (!target) throw new Error(`tile ${id} not rendered`);
    return target;
}

type Kind = "icon" | "tile";

function controls(kind: Kind, first: object, second: object): Partial<XiaomiVacuumMapCardConfig> {
    if (kind === "icon") {
        return {
            icons: [
                { icon: "mdi:play", icon_id: "first", conditions: docked, ...first },
                { icon: "mdi:pause", icon_id: "second", conditions: cleaning, ...second },
            ],
        } as Partial<XiaomiVacuumMapCardConfig>;
    }
    return {
        tiles: [
            { tile_id: "first", label: "First", entity: VACUUM, conditions: docked, ...first },
            { tile_id: "second", label: "Second", entity: VACUUM, conditions: cleaning, ...second },
        ],
    } as Partial<XiaomiVacuumMapCardConfig>;
}

const target = (kind: Kind, card: CardHandle, id: string): Element =>
    kind === "icon" ? iconTarget(card, id) : tileTarget(card, id);

describe.each<Kind>(["icon", "tile"])("a conditional %s reusing the element of another", kind => {
    it("fires its own double tap when the first control had none", async () => {
        const card = await mount(
            controls(
                kind,
                { tap_action: service("first_tap") },
                { tap_action: service("second_tap"), double_tap_action: service("second_double") },
            ),
        );
        const first = target(kind, card, "first");
        await setState(card, "cleaning");
        const second = target(kind, card, "second");
        expect(second).toBe(first);

        click(second, 1);
        click(second, 2);
        await clock.advance(300);
        expect(called(card)).toEqual(["second_double"]);
        await card.cleanup();
    });

    it("taps at once when the first control waited for a double tap", async () => {
        const card = await mount(
            controls(
                kind,
                { tap_action: service("first_tap"), double_tap_action: service("first_double") },
                { tap_action: service("second_tap") },
            ),
        );
        const first = target(kind, card, "first");
        await setState(card, "cleaning");
        const second = target(kind, card, "second");
        expect(second).toBe(first);

        click(second, 1);
        await clock.advance(0);
        expect(called(card)).toEqual(["second_tap"]);
        await card.cleanup();
    });
});
