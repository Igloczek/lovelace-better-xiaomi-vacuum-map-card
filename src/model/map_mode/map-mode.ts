import { SelectionType } from "./selection-type";
import { RepeatsType } from "./repeats-type";
import { ServiceCallSchema } from "./service-call-schema";
import {
    Language,
    LegacyServiceCallSchemaConfig,
    MapModeConfig,
    PredefinedSelectionConfig,
    RoomLabelOffsetConfig,
    RoomSource,
    ServiceCallSchemaConfig,
    VariablesStorage,
} from "../../types/types";
import { localize } from "../../localize/localize";
import { ServiceCall } from "./service-call";
import { PlatformGenerator } from "../generators/platform-generator";
import { evaluateJinjaTemplate, normalizeJinjaQuotes, replaceInTarget } from "../../templating";
import { Modifier } from "./modifier";
import { HomeAssistantFixed } from "../../types/fixes";
import { isHaVersionBefore } from "../ha-version";
import { visibleText } from "../visible-text";

export class MapMode {
    private static readonly PREDEFINED_SELECTION_TYPES = [
        SelectionType.MANUAL_POINT,
        SelectionType.PREDEFINED_RECTANGLE,
        SelectionType.ROOM,
        SelectionType.PREDEFINED_POINT,
    ];

    public name: string;
    public icon: string;
    public selectionType: SelectionType;
    public idType?: "number" | "string";
    public maxSelections: number;
    /** The platform cleans selected rooms in the order they are sent (`cleaning_order`). */
    public cleaningOrder: boolean;
    /** ROOM modes: where the rooms and their ids come from (`room_source`); undefined lets the card decide. */
    public roomSource?: RoomSource;
    public coordinatesRounding: boolean;
    public coordinatesToMetersDivider: number;
    public runImmediately: boolean;
    public repeatsType: RepeatsType;
    public maxRepeats: number;
    public serviceCallSchema: ServiceCallSchema;
    /** Template schemas for older Home Assistant versions, oldest limit first. */
    public legacyServiceCallSchemas: Array<{ beforeHaVersion: string; schema: ServiceCallSchema }> = [];
    public predefinedSelections: PredefinedSelectionConfig[];
    /** ROOM modes: the label nudge of each room id (`room_label_offsets`). */
    public roomLabelOffsets: { [roomId: string]: RoomLabelOffsetConfig };
    /** ROOM modes: the configured `room_names`, a number as its text and `false` for a hidden name. */
    public roomNames: { [roomId: string]: string | false };
    public variables: VariablesStorage;
    private readonly vacuumPlatform: string;

    /** The configured `name`, else the template's name in `language`. */
    private static _name(vacuumPlatform: string, config: MapModeConfig, language: Language): string {
        const templateName =
            !config.name && config.template && PlatformGenerator.isValidModeTemplate(vacuumPlatform, config.template)
                ? PlatformGenerator.getModeTemplate(vacuumPlatform, config.template).name
                : undefined;
        if (templateName) return localize(templateName, language);
        return config.name ?? localize("map_mode.invalid", language);
    }

    /**
     * Translates a generated name into another language (the user switched Home Assistant's
     * language); a configured `name` stays as written. Only the name depends on the language, so the
     * mode keeps everything else, and with it the current selection.
     */
    public setLanguage(language: Language): void {
        this.name = MapMode._name(this.vacuumPlatform, this.config, language);
    }

    /** `room_names` with a number as its text; an entry that is not text, a number or `false` is left out. */
    private static _roomNames(names: MapModeConfig["room_names"]): { [roomId: string]: string | false } {
        if (typeof names !== "object" || names === null || Array.isArray(names)) return {};
        return Object.fromEntries(
            Object.entries(names)
                .filter(
                    ([, name]) =>
                        name === false ||
                        typeof name === "string" ||
                        (typeof name === "number" && Number.isFinite(name)),
                )
                .map(([id, name]) => [id, name === false ? false : String(name)]),
        );
    }

    /**
     * The name a ROOM mode shows for a room: `null` when its `room_names` entry is `false` (the name is
     * hidden), the replacement name, or undefined to keep the room's own name - also for a blank
     * entry, which is no name, like an empty key.
     */
    public roomNameOverride(roomId: string | number): string | null | undefined {
        const name = this.roomNames[String(roomId)];
        if (name === undefined) return undefined;
        return name === false ? null : visibleText(name);
    }

    constructor(
        vacuumPlatform: string,
        public readonly config: MapModeConfig,
        language: Language,
    ) {
        this.vacuumPlatform = vacuumPlatform;
        this.name = MapMode._name(vacuumPlatform, config, language);
        this.icon = config.icon ?? "mdi:help";
        this.idType = config.id_type;
        this.selectionType = config.selection_type
            ? SelectionType[config.selection_type as unknown as keyof typeof SelectionType]
            : SelectionType.PREDEFINED_POINT;
        this.maxSelections = config.max_selections ?? 999;
        this.cleaningOrder = config.cleaning_order === true;
        this.roomSource = config.room_source ?? undefined;
        this.coordinatesRounding = config.coordinates_rounding ?? true;
        this.coordinatesToMetersDivider = config.coordinates_to_meters_divider ?? 1000;
        this.runImmediately = config.run_immediately ?? false;
        this.repeatsType = config.repeats_type
            ? RepeatsType[config.repeats_type as unknown as keyof typeof RepeatsType]
            : RepeatsType.NONE;
        this.maxRepeats = MapMode._maxRepeats(config.max_repeats);
        this.serviceCallSchema = new ServiceCallSchema(config.service_call_schema ?? ({} as ServiceCallSchemaConfig));
        // A config's own legacy schemas belong to its own service_call_schema (an exported config).
        this.legacyServiceCallSchemas = MapMode._legacySchemas(config.legacy_service_call_schemas);
        this.predefinedSelections = config.predefined_selections ?? [];
        this.roomLabelOffsets = config.room_label_offsets ?? {};
        this.roomNames = MapMode._roomNames(config.room_names);
        this.variables = config.variables ?? {};
        this._applyTemplateIfPossible(vacuumPlatform, config);
        if (!MapMode.PREDEFINED_SELECTION_TYPES.includes(this.selectionType)) {
            this.runImmediately = false;
        }
    }

    /** The first service call of the run; a mode with a single call has only this one. */
    public async getServiceCall(
        hass: HomeAssistantFixed,
        entityId: string,
        selection: unknown[],
        repeats: number,
        selectionVariables: VariablesStorage,
    ): Promise<ServiceCall> {
        return (await this.getServiceCalls(hass, entityId, selection, repeats, selectionVariables))[0];
    }

    /**
     * Every service call of the run, in the order they are sent. A `service_call_schema` list gives
     * one call per entry; all of them are filled from the same selection.
     */
    public async getServiceCalls(
        hass: HomeAssistantFixed,
        entityId: string,
        selection: unknown[],
        repeats: number,
        selectionVariables: VariablesStorage,
    ): Promise<ServiceCall[]> {
        const calls: ServiceCall[] = [];
        for (const step of this.getServiceCallSchema(hass?.config?.version).steps) {
            calls.push(await this._buildServiceCall(step, hass, entityId, selection, repeats, selectionVariables));
        }
        return calls;
    }

    private async _buildServiceCall(
        schema: ServiceCallSchema,
        hass: HomeAssistantFixed,
        entityId: string,
        selection: unknown[],
        repeats: number,
        selectionVariables: VariablesStorage,
    ): Promise<ServiceCall> {
        let serviceCall = this._applyData(schema, entityId, selection, repeats, selectionVariables);
        if (schema.evaluateDataAsTemplate) {
            // A failed evaluation throws: sending the unevaluated `{{ }}` text to the vacuum would be
            // wrong, and the caller reports the failure instead of doing nothing.
            const template = normalizeJinjaQuotes(JSON.stringify(serviceCall.serviceData));
            let output: string | Record<string, unknown>;
            try {
                output = await evaluateJinjaTemplate(hass, template);
            } catch (e) {
                console.error("Failed to evaluate template", serviceCall.serviceData, e);
                throw e;
            }
            try {
                const serviceData = typeof output === "string" ? JSON.parse(output) : output;
                replaceInTarget(serviceData, v =>
                    v.endsWith(Modifier.JSONIFY_JINJA) ? JSON.parse(v.replace(Modifier.JSONIFY_JINJA, "")) : v,
                );
                serviceCall = new ServiceCall(serviceCall.domain, serviceCall.service, serviceData, serviceCall.target);
            } catch (e) {
                console.error("Failed to parse template output", output);
                throw e;
            }
        }
        return serviceCall;
    }

    /** The schema for a Home Assistant version: a template's legacy schema, or the current one. */
    public getServiceCallSchema(haVersion: string | undefined): ServiceCallSchema {
        return (
            this.legacyServiceCallSchemas.find(legacy => isHaVersionBefore(haVersion, legacy.beforeHaVersion))
                ?.schema ?? this.serviceCallSchema
        );
    }

    /**
     * A room id in the type this mode's service expects. Camera `rooms` metadata ids are strings
     * ("13") while configured ids are usually numbers, so `id_type: number` sends a numeric id as a
     * number and `id_type: string` sends any id as a string. Without `id_type` the id is unchanged.
     */
    public toServiceRoomId(roomId: string | number): string | number {
        if (this.idType === "number") {
            const roomIdAsNumber = typeof roomId === "string" && roomId.trim() === "" ? NaN : +roomId;
            return isNaN(roomIdAsNumber) ? roomId : roomIdAsNumber;
        }
        if (this.idType === "string") {
            return String(roomId);
        }
        return roomId;
    }

    /**
     * The ROOM selection sent to the service: the room ids in click order, converted with
     * `toServiceRoomId`, followed by the repeats for `INTERNAL` repeats and repeated for `REPEAT`.
     */
    public getRoomSelection(roomIds: Array<string | number>, repeats: number): unknown[] {
        const ids = roomIds.map(id => this.toServiceRoomId(id));
        const internal = this.repeatsType === RepeatsType.INTERNAL && ids.length > 0 ? [repeats] : [];
        return this.repeatSelection([...ids, ...internal], repeats);
    }

    /** `REPEAT` repeats the whole selection: repeats 2 and `[5, 6]` give `[5, 6, 5, 6]`. */
    public repeatSelection(selection: unknown[], repeats: number): unknown[] {
        if (this.repeatsType !== RepeatsType.REPEAT) return selection;
        return Array(Math.max(1, repeats))
            .fill(0)
            .flatMap(() => selection);
    }

    public toMapModeConfig(): MapModeConfig {
        return {
            name: this.name,
            icon: this.icon,
            run_immediately: this.runImmediately,
            coordinates_rounding: this.coordinatesRounding,
            coordinates_to_meters_divider: this.coordinatesToMetersDivider,
            selection_type: SelectionType[this.selectionType],
            id_type: this.idType,
            max_selections: this.maxSelections,
            ...(this.selectionType === SelectionType.ROOM ? { cleaning_order: this.cleaningOrder } : {}),
            // Without it a pasted-back zone or spot mode would offer the camera's rooms again.
            ...(this.selectionType === SelectionType.ROOM && this.roomSource ? { room_source: this.roomSource } : {}),
            repeats_type: RepeatsType[this.repeatsType],
            max_repeats: this.maxRepeats,
            service_call_schema: JSON.parse(JSON.stringify(this.serviceCallSchema.config)),
            // Without these, an exported config pasted back would send the current payload to an
            // older Home Assistant (Deebot before 2026.3).
            legacy_service_call_schemas: this.legacyServiceCallSchemas.length
                ? this.legacyServiceCallSchemas.map(legacy => ({
                      before_ha_version: legacy.beforeHaVersion,
                      service_call_schema: JSON.parse(JSON.stringify(legacy.schema.config)),
                  }))
                : undefined,
            predefined_selections: this.predefinedSelections,
            ...(Object.keys(this.roomLabelOffsets).length > 0 ? { room_label_offsets: this.roomLabelOffsets } : {}),
            ...(Object.keys(this.roomNames).length > 0 ? { room_names: this.roomNames } : {}),
            // Stored as written (`room`, not `[[room]]`): export them unchanged.
            variables: { ...this.variables },
        };
    }

    private _applyTemplateIfPossible(vacuumPlatform: string, config: MapModeConfig): void {
        if (!config.template || !PlatformGenerator.isValidModeTemplate(vacuumPlatform, config.template)) return;
        const templateValue = PlatformGenerator.getModeTemplate(vacuumPlatform, config.template);
        if (!config.icon && templateValue.icon) this.icon = templateValue.icon;
        if (!config.selection_type && templateValue.selection_type)
            this.selectionType = SelectionType[templateValue.selection_type as unknown as keyof typeof SelectionType];
        if (!config.id_type && templateValue.id_type) this.idType = templateValue.id_type;
        if (!config.max_selections && templateValue.max_selections) this.maxSelections = templateValue.max_selections;
        if (config.coordinates_rounding === undefined && templateValue.coordinates_rounding !== undefined)
            this.coordinatesRounding = templateValue.coordinates_rounding;
        if (
            config.coordinates_to_meters_divider === undefined &&
            templateValue.coordinates_to_meters_divider !== undefined
        )
            this.coordinatesToMetersDivider = templateValue.coordinates_to_meters_divider;
        if (config.run_immediately === undefined && templateValue.run_immediately !== undefined)
            this.runImmediately = templateValue.run_immediately;
        if (!config.repeats_type && templateValue.repeats_type)
            this.repeatsType = RepeatsType[templateValue.repeats_type as unknown as keyof typeof RepeatsType];
        if (!config.max_repeats && templateValue.max_repeats)
            this.maxRepeats = MapMode._maxRepeats(templateValue.max_repeats);
        if (!config.service_call_schema && templateValue.service_call_schema) {
            this.serviceCallSchema = new ServiceCallSchema(templateValue.service_call_schema);
            this.legacyServiceCallSchemas = MapMode._legacySchemas(templateValue.legacy_service_call_schemas);
        }
        // Unlike `cleaning_order`, this holds for a replaced call too: the template's ids are saved zones
        // or spots whatever call sends them, and `room_source: camera` undoes it.
        if (!config.room_source && templateValue.room_source) this.roomSource = templateValue.room_source;
        // The template's claim is about the template's own service call; a replaced call has to
        // make its own claim.
        if (config.cleaning_order === undefined && !config.service_call_schema)
            this.cleaningOrder = templateValue.cleaning_order === true;
    }

    /**
     * A ROOM mode whose ids are its own (`room_source: predefined`): its rooms are its
     * `predefined_selections`, never the camera's, and their ids are not audited against the camera.
     */
    public hasPredefinedRooms(): boolean {
        return this.selectionType === SelectionType.ROOM && this.roomSource === "predefined";
    }

    /**
     * Whether rooms show their position in the cleaning order. Only where the platform follows the
     * order: a number on a vacuum that plans its own route promises something it does not do. A
     * mode that takes one room has no order to show.
     */
    public showsRoomOrder(): boolean {
        return this.selectionType === SelectionType.ROOM && this.cleaningOrder && this.maxSelections > 1;
    }

    /**
     * The repeats a mode cycles through: a whole number of at least 1. `0`, a word or a quoted
     * number (`"3"`, which made a decrement build the text "13") left the repeats NaN or wrong.
     */
    private static _maxRepeats(value: unknown): number {
        const number = Math.trunc(Number(value ?? 1));
        return Number.isFinite(number) && number >= 1 ? number : 1;
    }

    private static _legacySchemas(
        legacy: LegacyServiceCallSchemaConfig[] | undefined,
    ): Array<{ beforeHaVersion: string; schema: ServiceCallSchema }> {
        return (legacy ?? [])
            .map(entry => ({
                beforeHaVersion: entry.before_ha_version,
                schema: new ServiceCallSchema(entry.service_call_schema),
            }))
            .sort((a, b) => (isHaVersionBefore(a.beforeHaVersion, b.beforeHaVersion) ? -1 : 1));
    }

    /** True for the free-drawn zone types: the plain rectangle and the rotatable one. */
    public isManualRectangleSelection(): boolean {
        return (
            this.selectionType === SelectionType.MANUAL_RECTANGLE ||
            this.selectionType === SelectionType.MANUAL_ROTATABLE_RECTANGLE
        );
    }

    /** True for the selection types whose selection is one point, `[x, y]` or `[x, y, repeats]`. */
    public isPointSelection(): boolean {
        return (
            this.selectionType === SelectionType.MANUAL_POINT || this.selectionType === SelectionType.PREDEFINED_POINT
        );
    }

    private _applyData(
        schema: ServiceCallSchema,
        entityId: string,
        selection: unknown[],
        repeats: number,
        selectionVariables: VariablesStorage,
    ): ServiceCall {
        return schema.apply(
            entityId,
            selection,
            repeats,
            { ...this.variables, ...selectionVariables },
            this.isPointSelection(),
        );
    }
}
