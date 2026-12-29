import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { localize } from "../../src/localize/localize";
import { PlatformGenerator } from "../../src/model/generators/platform-generator";
import { DURATION_UNITS_IN_SECONDS } from "../../src/model/generators/tiles-generator";
import { MapMode } from "../../src/model/map_mode/map-mode";
import { RepeatsType } from "../../src/model/map_mode/repeats-type";
import { SelectionType } from "../../src/model/map_mode/selection-type";
import {
    ROOM_SOURCES,
    type IconActionConfig,
    type LegacyServiceCallSchemaConfig,
    type MapModeConfig,
    type MenuIconTemplate,
    type PlatformTemplate,
    type ServiceCallSchemaConfig,
    type SingleIconTemplate,
    type TileFromAttributeTemplate,
    type TileFromSensorTemplate,
} from "../../src/types/types";

/**
 * The schema of a platform template file. JSON imports widen their strings and the generator casts
 * several templates `as PlatformTemplate`, so the type checker never sees a misspelt key or a string
 * where a number belongs (`"max_selection": "20"` shipped for years). This test is the only gate.
 *
 * Every position has the keys a template may use and the keys of the same type a template must not
 * use (the generator overwrites them or never reads them from a template). The compile-time checks
 * below fail when a type gains a key until someone decides which list it belongs to.
 */

const TEMPLATE_DIR = join(__dirname, "../../src/model/generators/platform_templates");
/** The stub a new platform starts from (CONTRIBUTING.md); its modes are empty on purpose. */
const STUB_TEMPLATE = "new.json";

type Exhaustive<T, Listed> = [Exclude<keyof T, Listed>] extends [never] ? true : false;

const ROOT_KEYS = [
    "map_modes",
    "tiles",
    "icons",
    "calibration_points",
    "internal_variables",
] as const satisfies readonly (keyof PlatformTemplate)[];
const ROOT_EXHAUSTIVE: Exhaustive<PlatformTemplate, (typeof ROOT_KEYS)[number]> = true;

/** Exactly what `MapMode._name` and `MapMode._applyTemplateIfPossible` read from a template. */
const MODE_KEYS = [
    "name",
    "icon",
    "selection_type",
    "id_type",
    "max_selections",
    "coordinates_rounding",
    "coordinates_to_meters_divider",
    "run_immediately",
    "repeats_type",
    "max_repeats",
    "service_call_schema",
    "legacy_service_call_schemas",
    "room_source",
    "cleaning_order",
] as const satisfies readonly (keyof MapModeConfig)[];
/** A user's mode keys that a template value would never reach. */
const MODE_NOT_READ = [
    "template",
    "variables",
    "predefined_selections",
    "room_names",
    "room_label_offsets",
] as const satisfies readonly (keyof MapModeConfig)[];
const MODE_EXHAUSTIVE: Exhaustive<MapModeConfig, (typeof MODE_KEYS)[number] | (typeof MODE_NOT_READ)[number]> = true;
const MODE_REQUIRED = ["name", "icon", "selection_type", "service_call_schema"] as const;

const SCHEMA_KEYS = [
    "service",
    "service_data",
    "target",
    "evaluate_data_as_template",
] as const satisfies readonly (keyof ServiceCallSchemaConfig)[];
const SCHEMA_EXHAUSTIVE: Exhaustive<ServiceCallSchemaConfig, (typeof SCHEMA_KEYS)[number]> = true;
const LEGACY_KEYS = [
    "before_ha_version",
    "service_call_schema",
] as const satisfies readonly (keyof LegacyServiceCallSchemaConfig)[];
const LEGACY_EXHAUSTIVE: Exhaustive<LegacyServiceCallSchemaConfig, (typeof LEGACY_KEYS)[number]> = true;

/** Tiles are spread into the generated tile whole: a key is read when it survives the generator. */
const TILE_KEYS = [
    "tile_id",
    "label",
    "tooltip",
    "icon",
    "icon_source",
    "internal_variable",
    "unit",
    "multiplier",
    "precision",
    "order",
    "color_rules",
    "conditions",
    "tap_action",
    "hold_action",
    "double_tap_action",
    "variables",
    "translation_keys",
    "duration_unit",
] as const satisfies readonly (keyof TileFromAttributeTemplate & keyof TileFromSensorTemplate)[];
/** The generator overwrites these (`entity`, `translations`) or they only mean something in a user's override. */
const TILE_NOT_READ = ["entity", "translations", "replace_config", "remove"] as const satisfies readonly (
    | keyof TileFromAttributeTemplate
    | keyof TileFromSensorTemplate
)[];
const ATTRIBUTE_TILE_KEYS = [...TILE_KEYS, "attribute"] as const;
/** A sensor tile shows the sensor's state: the generator sets `attribute` to `undefined`. */
const SENSOR_TILE_KEYS = [...TILE_KEYS, "unique_id_regex", "relative_to_vacuum"] as const;
const ATTRIBUTE_TILE_EXHAUSTIVE: Exhaustive<
    TileFromAttributeTemplate,
    (typeof ATTRIBUTE_TILE_KEYS)[number] | (typeof TILE_NOT_READ)[number]
> = true;
const SENSOR_TILE_EXHAUSTIVE: Exhaustive<
    TileFromSensorTemplate,
    (typeof SENSOR_TILE_KEYS)[number] | (typeof TILE_NOT_READ)[number] | "attribute"
> = true;

/** Every icon: a plain icon is used as written, a `single` or `menu` icon is bound to one entity. */
const ICON_KEYS = [
    "type",
    "icon_id",
    "icon",
    "tooltip",
    "order",
    "menu_id",
    "label",
    "color_rules",
    "conditions",
    "tap_action",
    "hold_action",
    "double_tap_action",
    "variables",
] as const satisfies readonly (keyof IconActionConfig)[];
const ICON_NOT_READ = [
    "colorVariables",
    "replace_config",
    "remove",
] as const satisfies readonly (keyof IconActionConfig)[];
const ICON_EXHAUSTIVE: Exhaustive<IconActionConfig, (typeof ICON_KEYS)[number] | (typeof ICON_NOT_READ)[number]> = true;
const SINGLE_ICON_KEYS = [...ICON_KEYS, "unique_id_regex"] as const;
const MENU_ICON_KEYS = [
    ...ICON_KEYS,
    "unique_id_regex",
    "current_value_attribute",
    "available_values_attribute",
    "icon_mapping",
    "value_translation_keys",
] as const;
const SINGLE_ICON_EXHAUSTIVE: Exhaustive<
    SingleIconTemplate,
    (typeof SINGLE_ICON_KEYS)[number] | (typeof ICON_NOT_READ)[number]
> = true;
const MENU_ICON_EXHAUSTIVE: Exhaustive<
    MenuIconTemplate,
    (typeof MENU_ICON_KEYS)[number] | (typeof ICON_NOT_READ)[number]
> = true;

/** Literal units the tile itself formats; anything else is a `unit.*` translation key. */
const LITERAL_UNITS = ["%"];
const TRANSLATED_PREFIXES = ["tile.", "map_mode.", "icon.", "unit."];

type Json = Record<string, unknown>;

function isMapping(value: unknown): value is Json {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function distance(a: string, b: string): number {
    const row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        let previous = row[0];
        row[0] = i;
        for (let j = 1; j <= b.length; j++) {
            const current = row[j];
            row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
            previous = current;
        }
    }
    return row[b.length];
}

function translates(key: string): boolean {
    return typeof localize(key, "en", "") === "string" && localize(key, "en", "") !== "";
}

/** Collects every problem of one template file, each with the path to the value. */
class TemplateChecker {
    public readonly problems: string[] = [];

    constructor(private readonly file: string) {}

    public report(path: string, message: string): void {
        this.problems.push(`${this.file} › ${path}: ${message}`);
    }

    public keys(path: string, value: unknown, allowed: readonly string[], notRead: readonly string[] = []): Json {
        if (!isMapping(value)) {
            this.report(path, "must be a mapping");
            return {};
        }
        for (const key of Object.keys(value)) {
            if (allowed.includes(key)) continue;
            if (notRead.includes(key)) {
                this.report(`${path}.${key}`, "is not read from a platform template");
                continue;
            }
            const near = allowed.filter(candidate => distance(candidate, key) <= 2);
            this.report(`${path}.${key}`, `unknown key${near.length ? ` (did you mean ${near.join(" or ")}?)` : ""}`);
        }
        return value;
    }

    public required(path: string, value: Json, keys: readonly string[]): void {
        for (const key of keys) {
            if (value[key] === undefined) this.report(`${path}.${key}`, "is required");
        }
    }

    public type(path: string, value: unknown, type: "number" | "boolean" | "string"): void {
        if (value !== undefined && typeof value !== type)
            this.report(path, `must be a ${type}, not ${JSON.stringify(value)}`);
    }

    public positiveInteger(path: string, value: unknown): void {
        if (value !== undefined && !(Number.isInteger(value) && (value as number) > 0))
            this.report(path, `must be a positive whole number, not ${JSON.stringify(value)}`);
    }

    public oneOf(path: string, value: unknown, values: readonly unknown[]): void {
        if (value !== undefined && !values.includes(value))
            this.report(path, `must be one of ${values.join(", ")}, not ${JSON.stringify(value)}`);
    }

    public regex(path: string, value: unknown): void {
        if (typeof value !== "string" || value === "") {
            this.report(path, "must be a non-empty regular expression");
            return;
        }
        try {
            new RegExp(value);
        } catch {
            this.report(path, `is not a valid regular expression: ${value}`);
        }
    }

    /** A value that looks like a translation key must be one, or the card shows the key itself. */
    public translated(path: string, value: unknown): void {
        if (typeof value === "string" && TRANSLATED_PREFIXES.some(p => value.startsWith(p)) && !translates(value))
            this.report(path, `${value} is not in en.json`);
    }

    public unit(path: string, value: unknown): void {
        if (value === undefined) return;
        if (
            typeof value === "string" &&
            (LITERAL_UNITS.includes(value) || (value.startsWith("unit.") && translates(value)))
        )
            return;
        this.report(path, `must be "%" or a unit.* key in en.json, not ${JSON.stringify(value)}`);
    }

    public serviceCall(path: string, value: unknown): void {
        const schema = this.keys(path, value, SCHEMA_KEYS);
        if (typeof schema.service !== "string" || !/^\w+\.\w+$/.test(schema.service))
            this.report(`${path}.service`, `must be a domain.service name, not ${JSON.stringify(schema.service)}`);
        this.type(`${path}.evaluate_data_as_template`, schema.evaluate_data_as_template, "boolean");
        if (schema.service_data !== undefined && !isMapping(schema.service_data))
            this.report(`${path}.service_data`, "must be a mapping");
        if (schema.target !== undefined && !isMapping(schema.target))
            this.report(`${path}.target`, "must be a mapping");
    }
}

function checkMode(check: TemplateChecker, path: string, value: unknown): void {
    const mode = check.keys(path, value, MODE_KEYS, MODE_NOT_READ);
    check.required(path, mode, MODE_REQUIRED);
    check.type(`${path}.name`, mode.name, "string");
    check.translated(`${path}.name`, mode.name);
    check.type(`${path}.icon`, mode.icon, "string");
    check.oneOf(
        `${path}.selection_type`,
        mode.selection_type,
        Object.keys(SelectionType).filter(k => isNaN(Number(k))),
    );
    check.oneOf(
        `${path}.repeats_type`,
        mode.repeats_type,
        Object.keys(RepeatsType).filter(k => isNaN(Number(k))),
    );
    check.oneOf(`${path}.id_type`, mode.id_type, ["number", "string"]);
    check.oneOf(`${path}.room_source`, mode.room_source, ROOM_SOURCES);
    check.positiveInteger(`${path}.max_selections`, mode.max_selections);
    check.positiveInteger(`${path}.max_repeats`, mode.max_repeats);
    check.type(`${path}.coordinates_to_meters_divider`, mode.coordinates_to_meters_divider, "number");
    for (const key of ["coordinates_rounding", "run_immediately", "cleaning_order"])
        check.type(`${path}.${key}`, mode[key], "boolean");
    const steps = mode.service_call_schema;
    if (Array.isArray(steps)) steps.forEach((step, i) => check.serviceCall(`${path}.service_call_schema[${i}]`, step));
    else if (steps !== undefined) check.serviceCall(`${path}.service_call_schema`, steps);
    if (mode.legacy_service_call_schemas !== undefined) {
        if (!Array.isArray(mode.legacy_service_call_schemas))
            check.report(`${path}.legacy_service_call_schemas`, "must be a list");
        else
            mode.legacy_service_call_schemas.forEach((legacy, i) => {
                const legacyPath = `${path}.legacy_service_call_schemas[${i}]`;
                const entry = check.keys(legacyPath, legacy, LEGACY_KEYS);
                check.required(legacyPath, entry, LEGACY_KEYS);
                if (typeof entry.before_ha_version !== "string" || !/^\d+\.\d+(\.\d+)?$/.test(entry.before_ha_version))
                    check.report(`${legacyPath}.before_ha_version`, "must be a year.month[.patch] version");
                check.serviceCall(`${legacyPath}.service_call_schema`, entry.service_call_schema);
            });
    }
}

function checkTile(check: TemplateChecker, path: string, value: unknown, fromSensor: boolean): void {
    const tile = fromSensor
        ? check.keys(path, value, SENSOR_TILE_KEYS, [...TILE_NOT_READ, "attribute"])
        : check.keys(path, value, ATTRIBUTE_TILE_KEYS, TILE_NOT_READ);
    check.required(path, tile, fromSensor ? ["tile_id", "unique_id_regex"] : ["tile_id", "attribute", "icon"]);
    if (fromSensor) check.regex(`${path}.unique_id_regex`, tile.unique_id_regex);
    if (fromSensor) check.type(`${path}.relative_to_vacuum`, tile.relative_to_vacuum, "boolean");
    check.translated(`${path}.label`, tile.label);
    check.unit(`${path}.unit`, tile.unit);
    check.type(`${path}.multiplier`, tile.multiplier, "number");
    // The tile clamps and truncates a stray value (#199); a template writes the value it means.
    if (
        tile.precision !== undefined &&
        !(Number.isInteger(tile.precision) && (tile.precision as number) >= 0 && (tile.precision as number) <= 20)
    )
        check.report(`${path}.precision`, `must be a whole number from 0 to 20, not ${JSON.stringify(tile.precision)}`);
    check.oneOf(`${path}.duration_unit`, tile.duration_unit, Object.keys(DURATION_UNITS_IN_SECONDS));
}

function referencedInternalVariables(icon: Json): string[] {
    const fromConditions = Array.isArray(icon.conditions)
        ? icon.conditions
              .filter(isMapping)
              .flatMap(c => (typeof c.internal_variable === "string" ? [c.internal_variable] : []))
        : [];
    const fromActions = ["tap_action", "hold_action", "double_tap_action"].flatMap(key => {
        const action = icon[key];
        const card = isMapping(action) ? action.xiaomi_vacuum_map_card : undefined;
        const data = isMapping(card) && card.action === "internal_variable.set" ? card.data : undefined;
        return isMapping(data) && typeof data.variable === "string" ? [data.variable] : [];
    });
    return [...fromConditions, ...fromActions];
}

function checkIcon(check: TemplateChecker, path: string, value: unknown, variables: Json): void {
    const type = isMapping(value) ? value.type : undefined;
    check.oneOf(`${path}.type`, type, ["single", "menu"]);
    const allowed = type === "menu" ? MENU_ICON_KEYS : type === "single" ? SINGLE_ICON_KEYS : ICON_KEYS;
    const icon = check.keys(path, value, allowed, ICON_NOT_READ);
    // Without an id users can neither hide, reorder nor replace a generated icon.
    check.required(path, icon, ["icon_id"]);
    if (type === "single") check.required(path, icon, ["icon"]);
    if (type === "menu") check.required(path, icon, ["menu_id", "available_values_attribute"]);
    // A bound icon without its entity's regex matches every entity of the device, so it is kept only
    // on a device with exactly one entity; a plain icon's regex is never read.
    if (type === "single" || type === "menu") check.regex(`${path}.unique_id_regex`, icon.unique_id_regex);
    check.translated(`${path}.label`, icon.label);
    for (const variable of referencedInternalVariables(icon)) {
        if (!(variable in variables))
            check.report(`${path}`, `uses internal variable ${variable}, missing from internal_variables`);
    }
}

function checkCalibration(check: TemplateChecker, value: unknown): void {
    if (!Array.isArray(value) || ![3, 4].includes(value.length)) {
        check.report("calibration_points", "must be a list of 3 or 4 points");
        return;
    }
    value.forEach((point, i) => {
        const path = `calibration_points[${i}]`;
        const entry = check.keys(path, point, ["vacuum", "map"]);
        for (const side of ["vacuum", "map"]) {
            const xy = check.keys(`${path}.${side}`, entry[side], ["x", "y"]);
            if (typeof xy.x !== "number" || typeof xy.y !== "number")
                check.report(`${path}.${side}`, "needs numeric x and y");
        }
    });
}

function checkTemplate(file: string, template: unknown): string[] {
    const check = new TemplateChecker(file);
    const root = check.keys("(root)", template, ROOT_KEYS);
    const mapModes = check.keys("map_modes", root.map_modes, ["default_templates", "templates"]);
    check.required("map_modes", mapModes, ["default_templates", "templates"]);
    const templates = isMapping(mapModes.templates) ? mapModes.templates : {};
    if (!Array.isArray(mapModes.default_templates)) check.report("map_modes.default_templates", "must be a list");
    else
        for (const name of mapModes.default_templates)
            if (!(String(name) in templates))
                check.report("map_modes.default_templates", `${String(name)} is not a template of this platform`);
    if (file === STUB_TEMPLATE) return check.problems;

    for (const [name, mode] of Object.entries(templates)) checkMode(check, `map_modes.templates.${name}`, mode);

    const variables =
        root.internal_variables === undefined
            ? {}
            : check.keys("internal_variables", root.internal_variables, Object.keys(root.internal_variables as Json));
    for (const [name, value] of Object.entries(variables))
        if (typeof value === "object" && value !== null)
            check.report(`internal_variables.${name}`, "must be a plain value");

    if (root.tiles !== undefined) {
        const tiles = check.keys("tiles", root.tiles, ["from_attributes", "from_sensors"]);
        for (const [key, fromSensor] of [
            ["from_attributes", false],
            ["from_sensors", true],
        ] as const) {
            if (tiles[key] === undefined) continue;
            if (!Array.isArray(tiles[key])) check.report(`tiles.${key}`, "must be a list");
            else tiles[key].forEach((tile, i) => checkTile(check, `tiles.${key}[${i}]`, tile, fromSensor));
        }
    }
    if (root.icons !== undefined) {
        if (!Array.isArray(root.icons)) check.report("icons", "must be a list");
        else root.icons.forEach((icon, i) => checkIcon(check, `icons[${i}]`, icon, variables));
    }
    if (root.calibration_points !== undefined) checkCalibration(check, root.calibration_points);
    return check.problems;
}

const FILES = readdirSync(TEMPLATE_DIR).filter(f => f.endsWith(".json"));

function readTemplate(file: string): Json {
    return JSON.parse(readFileSync(join(TEMPLATE_DIR, file), "utf8")) as Json;
}

describe("platform template files", () => {
    it("the key lists cover every key of the template types", () => {
        // Compile-time: each constant is typed `true` only while its lists are exhaustive.
        expect([
            ROOT_EXHAUSTIVE,
            MODE_EXHAUSTIVE,
            SCHEMA_EXHAUSTIVE,
            LEGACY_EXHAUSTIVE,
            ATTRIBUTE_TILE_EXHAUSTIVE,
            SENSOR_TILE_EXHAUSTIVE,
            ICON_EXHAUSTIVE,
            SINGLE_ICON_EXHAUSTIVE,
            MENU_ICON_EXHAUSTIVE,
        ]).not.toContain(false);
    });

    it.each(FILES)("%s: only known keys and well-formed values", file => {
        expect(checkTemplate(file, readTemplate(file))).toEqual([]);
    });

    it.each(FILES.filter(f => f !== STUB_TEMPLATE))("%s: is registered as a platform", file => {
        const json = readTemplate(file) as unknown as PlatformTemplate;
        const registered = PlatformGenerator.getPlatforms().filter(
            platform =>
                JSON.stringify(PlatformGenerator.getModeTemplateNames(platform)) ===
                    JSON.stringify(Object.keys(json.map_modes.templates)) &&
                JSON.stringify(PlatformGenerator.getIconsTemplates(platform)) === JSON.stringify(json.icons ?? []) &&
                JSON.stringify(PlatformGenerator.getTilesFromSensorsTemplates(platform)) ===
                    JSON.stringify(json.tiles?.from_sensors ?? []) &&
                JSON.stringify(PlatformGenerator.getTilesFromAttributesTemplates(platform)) ===
                    JSON.stringify(json.tiles?.from_attributes ?? []),
        );
        expect(registered.length).toBeGreaterThanOrEqual(1);
    });
});

describe("the template checker", () => {
    // A planted defect of each class must be caught, with a path a template author can follow.
    const base = (): Json => readTemplate("xiaomiMiio.json");

    it("rejects a misspelt mode key and suggests the right one", () => {
        const template = base();
        const modes = (template.map_modes as Json).templates as Record<string, Json>;
        modes.vacuum_clean_zone.max_selection = 20;
        expect(checkTemplate("planted.json", template)).toEqual([
            "planted.json › map_modes.templates.vacuum_clean_zone.max_selection: unknown key (did you mean max_selections?)",
        ]);
    });

    it("rejects unknown keys at every level and a mode key a template is never read for", () => {
        const template = base();
        template.colour = "red";
        const modes = (template.map_modes as Json).templates as Record<string, Json>;
        modes.vacuum_goto.variables = { a: 1 };
        ((template.tiles as Json).from_attributes as Json[])[0].unitt = "unit.hour_shortcut";
        (modes.vacuum_goto.service_call_schema as Json).data = {};
        const problems = checkTemplate("planted.json", template);
        expect(problems).toEqual(
            expect.arrayContaining([
                "planted.json › (root).colour: unknown key",
                "planted.json › map_modes.templates.vacuum_goto.variables: is not read from a platform template",
                expect.stringMatching(/tiles\.from_attributes\[0\]\.unitt: unknown key \(did you mean unit\?\)/),
                expect.stringMatching(/vacuum_goto\.service_call_schema\.data: unknown key/),
            ]),
        );
    });

    it("knows room_source and checks its value", () => {
        const template = base();
        const modes = (template.map_modes as Json).templates as Record<string, Json>;
        modes.vacuum_clean_segment.room_source = "predefined";
        expect(checkTemplate("planted.json", template)).toEqual([]);
        modes.vacuum_clean_segment.room_source = "areas";
        expect(checkTemplate("planted.json", template)).toEqual([
            'planted.json › map_modes.templates.vacuum_clean_segment.room_source: must be one of camera, predefined, not "areas"',
        ]);
    });

    it("rejects a numeric field written as a string", () => {
        const template = base();
        const modes = (template.map_modes as Json).templates as Record<string, Json>;
        modes.vacuum_clean_segment.max_selections = "20";
        expect(checkTemplate("planted.json", template)).toEqual([
            'planted.json › map_modes.templates.vacuum_clean_segment.max_selections: must be a positive whole number, not "20"',
        ]);
    });

    it("rejects a raw or unknown tile unit", () => {
        const template = base();
        const tile = ((template.tiles as Json).from_attributes as Json[])[0];
        tile.unit = "x";
        expect(checkTemplate("planted.json", template)).toHaveLength(1);
        tile.unit = "unit.percent_shortcut";
        expect(checkTemplate("planted.json", template)).toHaveLength(1);
        tile.unit = "%";
        expect(checkTemplate("planted.json", template)).toEqual([]);
    });

    it("rejects a single icon without its entity's regex and an icon without an id", () => {
        const template = base();
        template.icons = [
            { type: "single", icon_id: "a", icon: "mdi:a", tap_action: { action: "none" } },
            { icon: "mdi:b" },
        ];
        expect(checkTemplate("planted.json", template)).toEqual([
            "planted.json › icons[0].unique_id_regex: must be a non-empty regular expression",
            "planted.json › icons[1].icon_id: is required",
        ]);
    });
});

describe("mode template keys", () => {
    const TEST_PLATFORM = "schema-test-platform";
    const templates = (PlatformGenerator as unknown as { TEMPLATES: Map<string, PlatformTemplate> }).TEMPLATES;
    afterEach(() => {
        templates.delete(TEST_PLATFORM);
    });

    const BASE: MapModeConfig = {
        name: "map_mode.vacuum_clean_segment",
        icon: "mdi:floor-plan",
        selection_type: "ROOM",
        service_call_schema: { service: "vacuum.send_command", service_data: { entity_id: "[[entity_id]]" } },
    };
    /** A value for each optional key that differs from the mode's own default. */
    const VALUES: Record<Exclude<(typeof MODE_KEYS)[number], (typeof MODE_REQUIRED)[number]>, unknown> = {
        id_type: "string",
        max_selections: 7,
        coordinates_rounding: false,
        coordinates_to_meters_divider: 1,
        run_immediately: true,
        repeats_type: "INTERNAL",
        max_repeats: 3,
        legacy_service_call_schemas: [
            { before_ha_version: "2026.3", service_call_schema: { service: "vacuum.start" } },
        ],
        room_source: "predefined",
        cleaning_order: true,
    };

    function build(template: MapModeConfig): MapModeConfig {
        templates.set(TEST_PLATFORM, { map_modes: { default_templates: [], templates: { t: template } } });
        return new MapMode(TEST_PLATFORM, { template: "t" }, "en").toMapModeConfig();
    }

    it("applies every required key a template may set", () => {
        const mode = build(BASE);
        expect(mode.name).toBe(localize("map_mode.vacuum_clean_segment", "en"));
        expect(mode.icon).toBe("mdi:floor-plan");
        expect(mode.selection_type).toBe("ROOM");
        expect(mode.service_call_schema).toEqual(BASE.service_call_schema);
    });

    it.each(Object.entries(VALUES))("applies %s from a template", (key, value) => {
        const without = build(BASE) as unknown as Json;
        const withKey = build({ ...BASE, [key]: value }) as unknown as Json;
        expect(withKey[key]).toEqual(value);
        expect(without[key]).not.toEqual(value);
    });
});
