import { describe, expect, it } from "vitest";

import { Tile } from "../../src/components/tile";
import { resolveTileMultiplier } from "../../src/model/generators/tiles-generator";
import { PlatformGenerator } from "../../src/model/generators/platform-generator";
import { isConditionMet } from "../../src/conditions";
import type { HomeAssistantFixed } from "../../src/types/fixes";
import type { TileConfig } from "../../src/types/types";
import { NumberFormat } from "../../src/localize/hass/translation";
import { fixtureHass, loadSyntheticFixture, withState, type MockHass } from "../harness";

void Tile;

const VACUUM = "vacuum.roborock_s7";
const SENSOR = "sensor.roborock_s7_cleaning_time";

async function renderTile(config: TileConfig, hass: HomeAssistantFixed): Promise<{ label: string; value: string }> {
    const tile = document.createElement("better-xvmc-tile") as Tile;
    Object.assign(tile, {
        config,
        hass,
        isInEditor: false,
        onAction: () => () => undefined,
        internalVariables: {},
    });
    document.body.appendChild(tile);
    await tile.updateComplete;
    const rendered = {
        label: tile.querySelector(".tile-title")?.textContent?.trim() ?? "",
        value: tile.querySelector(".tile-value")?.textContent?.trim() ?? "",
    };
    tile.remove();
    return rendered;
}

function hassWithSensor(state: string, unit = "min", locale?: Partial<MockHass["locale"]>): MockHass {
    const hass = fixtureHass(loadSyntheticFixture(), locale ? { locale } : {});
    return withState(hass, SENSOR, {
        state,
        attributes: { friendly_name: "Cleaning time", unit_of_measurement: unit },
    }).hass;
}

const NUMERIC_TILE: TileConfig = { entity: SENSOR, unit: "h", multiplier: 1 / 60, precision: 1 };

describe("numeric tiles with a non-numeric value", () => {
    it.each(["unavailable", "unknown"])("a %s sensor shows the state without a unit", async state => {
        const rendered = await renderTile(NUMERIC_TILE, hassWithSensor(state));
        expect(rendered.value).not.toMatch(/ h$/);
        expect(rendered.value.toLowerCase()).toContain(state);
    });

    it("a missing attribute shows unknown, not 'undefined h'", async () => {
        const rendered = await renderTile(
            { entity: VACUUM, attribute: "filter_left", unit: "h", multiplier: 1 / 3600, precision: 0 },
            fixtureHass(loadSyntheticFixture()),
        );
        expect(rendered.value).not.toMatch(/undefined|NaN/);
        expect(rendered.value).not.toMatch(/ h$/);
    });

    it("a null attribute shows unknown", async () => {
        const hass = fixtureHass(loadSyntheticFixture());
        const vacuum = hass.states[VACUUM];
        const next = withState(hass, VACUUM, { attributes: { ...vacuum.attributes, filter_left: null } }).hass;
        const rendered = await renderTile(
            { entity: VACUUM, attribute: "filter_left", unit: "h", multiplier: 1 / 3600, precision: 0 },
            next,
        );
        expect(rendered.value).not.toMatch(/null|NaN|0 h/);
    });

    it("a numeric value keeps the unit", async () => {
        const rendered = await renderTile(NUMERIC_TILE, hassWithSensor("90"));
        expect(rendered.value).toBe("1.5 h");
    });

    it("a numeric value follows the user's number format", async () => {
        const rendered = await renderTile(
            NUMERIC_TILE,
            hassWithSensor("90", "min", { language: "pl", number_format: NumberFormat.language }),
        );
        expect(rendered.value).toBe("1,5 h");
    });

    it("a missing entity shows the tile id and no crash", async () => {
        const rendered = await renderTile(
            { tile_id: "ghost", entity: "sensor.removed", unit: "h", multiplier: 1, precision: 0 },
            fixtureHass(loadSyntheticFixture()),
        );
        expect(rendered.label).toBe("ghost");
        expect(rendered.value).not.toMatch(/undefined|NaN/);
    });
});

// A tile with a unit and no `multiplier`/`precision` (the battery tile, `unit: "%"`) appended the
// unit to a state that is not a value: an offline vacuum read "Unavailable %". An attribute of an
// unavailable entity read "Unknown", though Home Assistant drops the attributes because the entity
// is unavailable. Reported upstream by @benrafshoon:
// https://github.com/PiotrMachowski/lovelace-xiaomi-vacuum-map-card/pull/977
describe("tiles with a unit and no number processing", () => {
    it.each(["unavailable", "unknown"])("a %s sensor shows the state without the unit", async state => {
        const rendered = await renderTile({ entity: SENSOR, unit: "%" }, hassWithSensor(state, "%"));
        expect(rendered.value).not.toMatch(/%$/);
        expect(rendered.value.toLowerCase()).toBe(state);
    });

    it("an attribute of an unavailable entity says unavailable, without the unit", async () => {
        const hass = withState(fixtureHass(loadSyntheticFixture()), VACUUM, {
            state: "unavailable",
            attributes: { friendly_name: "Roborock S7" },
        }).hass;
        const rendered = await renderTile({ entity: VACUUM, attribute: "battery_level", unit: "%" }, hass);
        expect(rendered.value).toBe("Unavailable");
    });

    it("a missing attribute of an available entity says unknown, without the unit", async () => {
        const rendered = await renderTile(
            { entity: VACUUM, attribute: "not_reported", unit: "%" },
            fixtureHass(loadSyntheticFixture()),
        );
        expect(rendered.value).toBe("Unknown");
    });

    it("an attribute that holds the word unknown is its value and keeps the unit", async () => {
        const hass = withState(fixtureHass(loadSyntheticFixture()), VACUUM, {
            attributes: { friendly_name: "Roborock S7", error_code: "unknown" },
        }).hass;
        const rendered = await renderTile({ entity: VACUUM, attribute: "error_code", unit: "%" }, hass);
        expect(rendered.value).toMatch(/%$/);
    });

    it("a value keeps the unit", async () => {
        const rendered = await renderTile({ entity: SENSOR, unit: "%" }, hassWithSensor("80", "%"));
        expect(rendered.value).toMatch(/^80\s?%$/);
    });
});

// `precision` was passed to `toFixed` and `Intl.NumberFormat` as written: `-1`, a word or a
// value above old WebKit's limit of 20 threw while the tile rendered, and the tile stayed blank.
// No test gave a tile a precision outside the decimal places a user means.
describe("a tile's precision outside 0-20", () => {
    const tile = (precision: unknown): TileConfig => ({ ...NUMERIC_TILE, precision: precision as number });
    // 100 minutes is 1.666... h.
    it.each([
        ["a negative one as 0", -1, "2 h"],
        ["a fraction cut to a whole number", 1.5, "1.7 h"],
        ["a quoted number as that number", "2", "1.67 h"],
        ["a word as if it were not written", "abc", "1.6666666667 h"],
        ["a mapping as if it were not written", {}, "1.6666666667 h"],
        // Read as numbers before as well, so they keep showing what they showed.
        ["a list of one number as that number", [2], "1.67 h"],
        ["false as 0", false, "2 h"],
    ])("takes %s", async (_name, precision, expected) => {
        expect((await renderTile(tile(precision), hassWithSensor("100"))).value).toBe(expected);
    });

    it("shows at most 20 decimal places", async () => {
        const rendered = await renderTile(tile(25), hassWithSensor("100"));
        expect(rendered.value).toMatch(/^1\.6\d{19} h$/);
    });

    it("looks up translations by the value it shows", async () => {
        const rendered = await renderTile(
            { ...tile(-1), unit: "", translations: { "2": "two" } },
            hassWithSensor("100"),
        );
        expect(rendered.value).toBe("two");
    });
});

describe("tile icons", () => {
    it("an icon_source pointing at a missing entity does not break the tile", async () => {
        const rendered = await renderTile(
            {
                entity: VACUUM,
                attribute: "battery_level",
                icon_source: "sensor.removed.attributes.icon",
                label: "Battery",
            },
            fixtureHass(loadSyntheticFixture()),
        );
        expect(rendered.label).toBe("Battery");
    });
});

describe("conditions on a removed entity", () => {
    it("are not met and do not throw", () => {
        const hass = fixtureHass(loadSyntheticFixture());
        expect(() => isConditionMet({ entity: "select.removed", value: "on" }, {}, hass)).not.toThrow();
        expect(isConditionMet({ entity: "select.removed", value: "on" }, {}, hass)).toBe(false);
        expect(isConditionMet({ entity: "select.removed", attribute: "x", value: "on" }, {}, hass)).toBe(false);
    });
});

describe("duration multipliers follow the sensor's unit on every platform", () => {
    // Templates that convert a duration by a hard-coded factor assumed one sensor unit. Home
    // Assistant lets a user change a duration sensor's display unit, and integrations change their
    // native unit across versions, so the factor must come from the reported unit when there is one.
    const durationTemplates = PlatformGenerator.getPlatforms().flatMap(platform =>
        PlatformGenerator.getTilesFromSensorsTemplates(platform)
            .filter(t => t.unit === "unit.hour_shortcut" || t.unit === "unit.minute_shortcut")
            .map(t => [platform, t.tile_id, t] as const),
    );

    it.each(durationTemplates)("%s %s: a sensor reporting hours shows hours", (_platform, _id, template) => {
        const target = template.unit === "unit.hour_shortcut" ? "h" : "min";
        const multiplier = resolveTileMultiplier(template, target) ?? 1;
        expect(multiplier).toBeCloseTo(1, 6);
    });

    it.each(durationTemplates)("%s %s: a unit-less sensor keeps the template factor", (_platform, _id, template) => {
        const legacy = template.multiplier;
        if (legacy === undefined) return;
        expect(resolveTileMultiplier(template, undefined)).toBe(legacy);
    });
});

describe("registry entries with an unusual unique_id", () => {
    it("a numeric or missing unique_id does not stop the other tiles and icons", async () => {
        const { TilesGenerator } = await import("../../src/model/generators/tiles-generator");
        const { IconListGenerator } = await import("../../src/model/generators/icon-list-generator");
        const { withRegistryEntries } = await import("../harness");
        const base = fixtureHass(loadSyntheticFixture());
        const hass = withRegistryEntries(base, [
            { entity_id: "sensor.odd_number", device_id: "device-roborock-s7", unique_id: 12345 as unknown as string },
            { entity_id: "sensor.odd_null", device_id: "device-roborock-s7", unique_id: null as unknown as string },
            { entity_id: "sensor.cleaning_time_ok", device_id: "device-roborock-s7", unique_id: "cleaning_time_abc" },
        ]);
        const next = withState(hass, "sensor.cleaning_time_ok", {
            state: "30",
            attributes: { unit_of_measurement: "min" },
        }).hass;
        const tiles = await TilesGenerator.generate(next, VACUUM, "Roborock", "en", [], {});
        expect(tiles.map(t => t.tile_id)).toContain("cleaning_time");
        await expect(IconListGenerator.generate(next, VACUUM, "Roborock", "en", [], {})).resolves.toBeDefined();
    });
});
