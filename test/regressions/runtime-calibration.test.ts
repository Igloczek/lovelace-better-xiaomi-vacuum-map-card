import { beforeEach, describe, expect, it } from "vitest";

import type { CalibrationPoint, XiaomiVacuumMapCardConfig } from "../../src/types/types";
import type { CalibrationProblem } from "../../src/model/map_objects/calibration";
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
        ["a number", 42],
        ["an object", { map: { x: 0, y: 0 } }],
        ["null points", [null, null, null]],
    ])("shows the warning when it holds %s", async (_name, value) => {
        await expectInvalid(config(source), hassWith(SENSOR, "ok", { calibration_points: value }));
    });

    it.each([
        ["three", THREE_POINTS],
        ["four", FOUR_POINTS],
    ])("reads a %s-point list written as JSON text, as the entity's state is", async (_name, points) => {
        const card = await expectValid(
            config(source),
            hassWith(SENSOR, "ok", { calibration_points: JSON.stringify(points) }),
        );
        expectFixtureMapping(card);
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

/*
 * Which calibrations build a mapping (H3). Before, the converter called any list "calibrated": no
 * points, two points and a flat quad mapped as the identity, three points on one line as NaN, and a
 * three-point list of numbers written as text mapped garbage both ways, so a zone went out with
 * wrong coordinates and no warning. The suite only tried values that threw, never values that
 * built a wrong mapping, and never checked a mapping against the points it was built from. Every
 * source now goes through one normaliser and the converter checks that its mapping reproduces its
 * points; the warning says why there is no mapping (`calibrationProblem`).
 */

function problem(card: CardHandle): CalibrationProblem | undefined {
    return (card.element as XiaomiVacuumMapCard).calibrationProblem;
}

function point(mx: unknown, my: unknown, vx: unknown, vy: unknown): CalibrationPoint {
    return { map: { x: mx, y: my }, vacuum: { x: vx, y: vy } } as unknown as CalibrationPoint;
}

function asText(points: CalibrationPoint[]): CalibrationPoint[] {
    return points.map(p => point(`${p.map.x}`, ` ${p.map.y} `, `${p.vacuum.x}`, `${p.vacuum.y}`));
}

/** Every runtime source and the configured list, each given the same points. */
const SOURCES: [string, (points: unknown) => [XiaomiVacuumMapCardConfig, MockHass]][] = [
    ["an entity's state", points => [config({ entity: SENSOR }), hassWith(SENSOR, JSON.stringify(points))]],
    [
        "an entity's attribute",
        points => [
            config({ entity: SENSOR, attribute: "calibration_points" }),
            hassWith(SENSOR, "ok", { calibration_points: points }),
        ],
    ],
    [
        "the camera's attribute",
        points => [
            config({ camera: true }),
            withState(fixtureHass(fixture), fixture.camera.entity_id, {
                attributes: { ...fixture.camera.attributes, calibration_points: points },
            }).hass,
        ],
    ],
];
/** The configured list keeps its 3-or-4 validator, so it takes only the cases with that count. */
const CONFIGURED: [string, (points: unknown) => [XiaomiVacuumMapCardConfig, MockHass]] = [
    "configured calibration_points",
    points => [config({ calibration_points: points as CalibrationPoint[] }), fixtureHass(fixture)],
];

const ON_A_LINE: CalibrationPoint[] = [point(0, 0, 0, 0), point(100, 0, 1000, 0), point(200, 0, 2000, 1500)];
const VACUUM_ON_A_LINE: CalibrationPoint[] = [point(0, 0, 0, 0), point(200, 0, 1000, 0), point(0, 150, 2000, 0)];
const FLAT_QUAD: CalibrationPoint[] = [
    point(0, 0, 0, 0),
    point(50, 0, 2000, 0),
    point(100, 0, 0, 1500),
    point(150, 0, 2000, 1500),
];
const DUPLICATE_CORNER: CalibrationPoint[] = [...THREE_POINTS, THREE_POINTS[2]];
/** No three map points on one line, but too flat for a perspective mapping to reproduce them. */
const NEARLY_FLAT_QUAD: CalibrationPoint[] = [
    point(0, 0, 0, 0),
    point(1000, 0.001, 1000, 0),
    point(2000, 0, 1000, 1000),
    point(500, -0.0005, 0, 1000),
];

describe.each([...SOURCES, CONFIGURED])("calibration from %s", (_name, setup) => {
    it.each([
        ["three", THREE_POINTS],
        ["four", FOUR_POINTS],
    ])("reads %s points written as text both ways", async (_count, points) => {
        expectFixtureMapping(await expectValid(...setup(asText(points))));
    });

    it.each([
        ["three map points on one line", ON_A_LINE, { reason: "degenerate", side: "map" }],
        ["three vacuum points on one line", VACUUM_ON_A_LINE, { reason: "degenerate", side: "vacuum" }],
        ["a flat quad", FLAT_QUAD, { reason: "degenerate", side: "map" }],
        ["a quad with a repeated corner", DUPLICATE_CORNER, { reason: "degenerate", side: "map" }],
        ["a nearly flat quad", NEARLY_FLAT_QUAD, { reason: "degenerate" }],
    ])("shows the warning for %s", async (_case, points, expected) => {
        const card = await expectInvalid(...setup(points));
        expect(problem(card)).toEqual(expected);
    });

    it.each([
        ["true", true],
        ["words", "abc"],
        ["hex", "0x10"],
        ["a decimal comma", "25,5"],
        ["Infinity", "Infinity"],
    ])("shows the warning for a coordinate that is %s", async (_case, value) => {
        const points = [THREE_POINTS[0], point(200, 0, value, 0), THREE_POINTS[2]];
        const card = await expectInvalid(...setup(points));
        expect(problem(card)).toEqual({ reason: "point", index: 2, field: "vacuum.x", missing: false });
    });
});

describe.each(SOURCES)("calibration from %s, beyond the configured count", (_name, setup) => {
    it.each([
        ["no points", [], 0],
        ["one point", THREE_POINTS.slice(0, 1), 1],
        ["two points", THREE_POINTS.slice(0, 2), 2],
    ])("shows the warning for %s", async (_case, points, count) => {
        const card = await expectInvalid(...setup(points));
        expect(problem(card)).toEqual({ reason: "count", count });
    });

    // In configured points an empty key (`x:`) is normalised away and the validator names it.
    it.each([
        ["null", null],
        ["empty text", ""],
    ])("shows the warning for a coordinate that is %s", async (_case, value) => {
        const points = [THREE_POINTS[0], point(200, 0, value, 0), THREE_POINTS[2]];
        const card = await expectInvalid(...setup(points));
        expect(problem(card)).toEqual({ reason: "point", index: 2, field: "vacuum.x", missing: false });
    });

    it("maps five points from the first four, as it always has, whatever the fifth says", async () => {
        const points = [...FOUR_POINTS, point(7, 9, -123456, 98765)];
        expectFixtureMapping(await expectValid(...setup(points)));
    });

    it("still needs every point of a longer list to be well formed", async () => {
        const points = [...FOUR_POINTS, { map: { x: 1, y: 1 } }];
        const card = await expectInvalid(...setup(points));
        expect(problem(card)).toEqual({ reason: "point", index: 5, field: "vacuum", missing: true });
    });
});

describe("the reason the warning gives", () => {
    function reason(card: CardHandle): string | undefined {
        return card.shadowRoot.querySelector(".calibration-warning-reason")?.textContent?.trim();
    }

    it.each([
        ["unavailable", { reason: "no_value", entity: SENSOR, state: "unavailable" }, `${SENSOR} is unavailable`],
        ["unknown", { reason: "no_value", entity: SENSOR, state: "unknown" }, `${SENSOR} is unknown`],
        ["not json", { reason: "not_json", source: SENSOR }, `${SENSOR} is not JSON`],
        ["42", { reason: "not_list", source: SENSOR }, `${SENSOR} is not a list of calibration points`],
    ])("names the entity's state %j", async (state, expected, text) => {
        const card = await expectInvalid(config({ entity: SENSOR }), hassWith(SENSOR, state));
        expect(problem(card)).toEqual(expected);
        expect(reason(card)).toBe(text);
    });

    it("names an attribute the entity does not have", async () => {
        const card = await expectInvalid(config({ entity: SENSOR, attribute: "points" }), hassWith(SENSOR, "ok"));
        expect(problem(card)).toEqual({ reason: "no_value", entity: SENSOR, attribute: "points" });
        expect(reason(card)).toBe(`${SENSOR} has no attribute points`);
    });

    it.each(["a$&b", "a$$b"])("names the missing attribute %s literally", async attribute => {
        const card = await expectInvalid(config({ entity: SENSOR, attribute }), hassWith(SENSOR, "ok"));
        expect(reason(card)).toBe(`${SENSOR} has no attribute ${attribute}`);
    });

    it("names a camera that publishes no calibration points", async () => {
        const camera = fixture.camera.entity_id;
        const { calibration_points: _points, ...attributes } = fixture.camera.attributes;
        const hass = withState(fixtureHass(fixture), camera, { attributes }).hass;
        const card = await expectInvalid(config({ camera: true }), hass);
        expect(problem(card)).toEqual({ reason: "no_value", entity: camera, attribute: "calibration_points" });
        expect(reason(card)).toBe(`${camera} has no attribute calibration_points`);
    });

    it.each([
        [[], "Needs at least 3 calibration points, got 0"],
        [ON_A_LINE, "The map points lie on one line"],
        [VACUUM_ON_A_LINE, "The vacuum points lie on one line"],
        [NEARLY_FLAT_QUAD, "The calibration points do not give a usable mapping"],
        [[THREE_POINTS[0], { vacuum: { x: 1, y: 1 } }, THREE_POINTS[2]], "Calibration point 2 has no map"],
        [[THREE_POINTS[0], point(200, "x", 2000, 0), THREE_POINTS[2]], "Calibration point 2: map.y is not a number"],
    ])("says what is wrong with the points %#", async (points, text) => {
        const card = await expectInvalid(config({ entity: SENSOR }), hassWith(SENSOR, JSON.stringify(points)));
        expect(reason(card)).toBe(text);
    });

    it("gives no reason line while the calibration is valid, and drops it when the value recovers", async () => {
        const card = await expectInvalid(config({ entity: SENSOR }), hassWith(SENSOR, "unavailable"));
        expect(reason(card)).toBeDefined();
        await card.updateHass(withState(card.hass, SENSOR, { state: JSON.stringify(THREE_POINTS) }).hass);
        expect(problem(card)).toBeUndefined();
        expect(reason(card)).toBeUndefined();
    });
});
