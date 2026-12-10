import { beforeEach, describe, expect, it } from "vitest";

import type { CalibrationPoint, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { XiaomiVacuumMapCard } from "../../src/xiaomi-vacuum-map-card";
import {
    captureWindowErrors,
    fixtureConfig,
    fixtureHass,
    loadSyntheticFixture,
    mountCard,
    useHarnessClock,
    withState,
    type CardHandle,
    type MockHass,
} from "../harness";

/**
 * A calibration read from Home Assistant at runtime (a camera attribute, an entity's state or one of
 * its attributes) is outside the config validator's reach. A value the card cannot build a mapping
 * from must show the invalid-calibration warning, as a missing calibration does, never take the card
 * down: an MQTT calibration sensor (the Valetudo RE template's documented source) is `unavailable`
 * or `unknown` after every Home Assistant restart until its retained message arrives.
 *
 * Every calibration the card accepted before keeps the same mapping; the three- and four-point
 * cases below come from the synthetic fixture's camera.
 */

beforeEach(() => {
    useHarnessClock();
});

const fixture = loadSyntheticFixture();
const SENSOR = "sensor.vacuum_calibration";
const WARNING = "Invalid calibration, please check your configuration";

/** The fixture camera's real three-point calibration (1 image px = 10 vacuum units). */
const THREE_POINTS = fixture.camera.attributes.calibration_points as CalibrationPoint[];
/** The same mapping as four points: the fourth corner follows from the other three. */
const FOUR_POINTS: CalibrationPoint[] = [...THREE_POINTS, { map: { x: 200, y: 150 }, vacuum: { x: 2000, y: 1500 } }];

function config(calibration_source: XiaomiVacuumMapCardConfig["calibration_source"]): XiaomiVacuumMapCardConfig {
    return { ...fixtureConfig(fixture), calibration_source, persist_map_view: false };
}

function hassWith(entityId: string, state: string, attributes: Record<string, unknown> = {}): MockHass {
    return withState(fixtureHass(fixture), entityId, { state, attributes }).hass;
}

function warning(card: CardHandle): string | undefined {
    return [...card.shadowRoot.querySelectorAll("hui-warning")]
        .map(w => w.textContent ?? "")
        .find(text => text.includes(WARNING));
}

function calibrated(card: CardHandle): boolean {
    return !!(card.element as XiaomiVacuumMapCard).coordinatesConverter?.calibrated;
}

/** Mounts and checks the card drew itself (the map is there) and no error escaped a render. */
async function mountRendered(cardConfig: XiaomiVacuumMapCardConfig, hass: MockHass): Promise<CardHandle> {
    const errors = captureWindowErrors();
    try {
        const card = await mountCard(cardConfig, hass);
        expect(card.shadowRoot.querySelector("ha-card"), "the card must render").not.toBeNull();
        expect(card.shadowRoot.getElementById("map-image-source"), "the map must render").not.toBeNull();
        expect(
            errors.errors.map(e => e.message),
            "no error may escape a render",
        ).toEqual([]);
        return card;
    } finally {
        errors.stop();
    }
}

async function expectInvalid(cardConfig: XiaomiVacuumMapCardConfig, hass: MockHass): Promise<CardHandle> {
    const card = await mountRendered(cardConfig, hass);
    expect(calibrated(card)).toBe(false);
    expect(warning(card), "the invalid-calibration warning must show").toBeDefined();
    expect(card.shadowRoot.querySelector(".map-controls-wrapper")).toBeNull();
    return card;
}

async function expectValid(cardConfig: XiaomiVacuumMapCardConfig, hass: MockHass): Promise<CardHandle> {
    const card = await mountRendered(cardConfig, hass);
    expect(calibrated(card)).toBe(true);
    expect(warning(card)).toBeUndefined();
    return card;
}

/** Image pixel (50, 30) is vacuum (500, 300) on the fixture's calibration, both ways. */
function expectFixtureMapping(card: CardHandle): void {
    const converter = (card.element as XiaomiVacuumMapCard).coordinatesConverter!;
    const vacuum = converter.mapToVacuum(50, 30);
    expect(vacuum[0]).toBeCloseTo(500, 6);
    expect(vacuum[1]).toBeCloseTo(300, 6);
    const map = converter.vacuumToMap(500, 300);
    expect(map[0]).toBeCloseTo(50, 6);
    expect(map[1]).toBeCloseTo(30, 6);
}

describe("a calibration entity's state", () => {
    it.each(["unavailable", "unknown", "", "not json", "{", "[{"])(
        "shows the warning instead of breaking the card on %j",
        async state => {
            await expectInvalid(config({ entity: SENSOR }), hassWith(SENSOR, state));
        },
    );

    it("names a calibration entity that does not exist instead of throwing", async () => {
        const errors = captureWindowErrors();
        try {
            const card = await mountCard(config({ entity: SENSOR }), fixtureHass(fixture));
            const warnings = [...card.shadowRoot.querySelectorAll("hui-warning")].map(w => w.textContent ?? "");
            expect(warnings.some(text => text.includes("Invalid entities:") && text.includes(SENSOR))).toBe(true);
            expect(errors.errors.map(e => e.message)).toEqual([]);
        } finally {
            errors.stop();
        }
    });

    it.each([
        ["a number", "42"],
        ["an object", '{"map": {"x": 0, "y": 0}}'],
        ["a string", '"[]"'],
        ["null points", "[null, null, null]"],
        [
            "points without map",
            '[{"vacuum": {"x": 0, "y": 0}}, {"vacuum": {"x": 1, "y": 0}}, {"vacuum": {"x": 0, "y": 1}}]',
        ],
        [
            "four points without vacuum",
            '[{"map": {"x": 0, "y": 0}}, {"map": {"x": 1, "y": 0}}, {"map": {"x": 0, "y": 1}}, {"map": {"x": 1, "y": 1}}]',
        ],
    ])("shows the warning for JSON that is %s", async (_name, state) => {
        await expectInvalid(config({ entity: SENSOR }), hassWith(SENSOR, state));
    });

    it("recovers when the entity comes back after a restart, and fails again when it drops", async () => {
        const card = await expectInvalid(config({ entity: SENSOR }), hassWith(SENSOR, "unavailable"));

        await card.updateHass(withState(card.hass, SENSOR, { state: JSON.stringify(THREE_POINTS) }).hass);
        expect(calibrated(card)).toBe(true);
        expect(warning(card)).toBeUndefined();
        expect(card.shadowRoot.querySelector(".map-controls-wrapper")).not.toBeNull();
        expectFixtureMapping(card);

        await card.updateHass(withState(card.hass, SENSOR, { state: "unavailable" }).hass);
        expect(calibrated(card)).toBe(false);
        expect(warning(card)).toBeDefined();
    });

    it.each([
        ["three", THREE_POINTS],
        ["four", FOUR_POINTS],
    ])("keeps a valid %s-point calibration and its mapping", async (_name, points) => {
        expectFixtureMapping(await expectValid(config({ entity: SENSOR }), hassWith(SENSOR, JSON.stringify(points))));
    });
});

describe("a calibration entity's attribute", () => {
    const source = { entity: SENSOR, attribute: "calibration_points" };

    it.each([
        ["a JSON string", JSON.stringify(THREE_POINTS)],
        ["a number", 42],
        ["an object", { map: { x: 0, y: 0 } }],
        ["null points", [null, null, null]],
    ])("shows the warning when it holds %s", async (_name, value) => {
        await expectInvalid(config(source), hassWith(SENSOR, "ok", { calibration_points: value }));
    });

    it("shows the warning when the entity is unavailable and has no attribute", async () => {
        await expectInvalid(config(source), hassWith(SENSOR, "unavailable"));
    });

    it.each([
        ["three", THREE_POINTS],
        ["four", FOUR_POINTS],
    ])("keeps a valid %s-point calibration and its mapping", async (_name, points) => {
        expectFixtureMapping(await expectValid(config(source), hassWith(SENSOR, "ok", { calibration_points: points })));
    });
});

describe("the map camera's calibration_points attribute", () => {
    const camera = fixture.camera.entity_id;

    function cameraWith(value: unknown): MockHass {
        return withState(fixtureHass(fixture), camera, {
            attributes: { ...fixture.camera.attributes, calibration_points: value },
        }).hass;
    }

    it.each([
        ["a string", "calibration"],
        ["a number", 7],
        ["an object", { map: { x: 0, y: 0 } }],
        ["null points", [null, null, null]],
        ["points without map", THREE_POINTS.map(p => ({ vacuum: p.vacuum }))],
    ])("shows the warning when it is %s", async (_name, value) => {
        await expectInvalid(config({ camera: true }), cameraWith(value));
    });

    it.each([
        ["three", THREE_POINTS],
        ["four", FOUR_POINTS],
    ])("keeps a valid %s-point calibration and its mapping", async (_name, points) => {
        expectFixtureMapping(await expectValid(config({ camera: true }), cameraWith(points)));
    });
});

describe("configured calibration points", () => {
    it("keeps a four-point calibration and its mapping", async () => {
        expectFixtureMapping(await expectValid(config({ calibration_points: FOUR_POINTS }), fixtureHass(fixture)));
    });
});
