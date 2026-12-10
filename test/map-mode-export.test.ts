import { describe, expect, it } from "vitest";

import { PlatformGenerator } from "../src/model/generators/platform-generator";
import { MapMode } from "../src/model/map_mode/map-mode";
import type { HomeAssistantFixed } from "../src/types/fixes";
import type { MapModeConfig } from "../src/types/types";

/**
 * The editor's "Set static config" writes every mode as `toMapModeConfig()`. Pasted back, that
 * config has to describe the same mode: same export, same service calls. The suite only checked
 * single fields of the export, so mode `variables` lost two characters from each end of every name
 * (`room` exported as an empty key) and the written config sent unfilled `[[...]]` placeholders.
 */

const hass = { config: { version: "2026.12.0" } } as unknown as HomeAssistantFixed;

const variables = { test_variable: 123, ab: 1, room: "Кухня", "[[odd]]": { nested: [1, 2] } };

function reimport(platform: string, mode: MapMode): MapMode {
    // The editor writes plain data: go through JSON, as the stored dashboard config does.
    return new MapMode(platform, JSON.parse(JSON.stringify(mode.toMapModeConfig())) as MapModeConfig, "en");
}

describe("exported map mode", () => {
    it("keeps variables as written", () => {
        const mode = new MapMode("Roborock", { template: "vacuum_clean_segment", variables }, "en");
        expect(mode.toMapModeConfig().variables).toEqual(variables);
    });

    it("pasted back sends the same service call with its variables filled", async () => {
        const config: MapModeConfig = {
            name: "Custom",
            icon: "mdi:robot",
            selection_type: "ROOM",
            service_call_schema: {
                service: "vacuum.send_command",
                service_data: {
                    entity_id: "[[entity_id]]",
                    command: "clean",
                    params: { rooms: "[[selection]]", label: "[[test_variable]]-[[room]]", ab: "[[ab]]" },
                },
            },
            variables,
        };
        const original = new MapMode("send_command", config, "en");
        const pasted = reimport("send_command", original);
        const before = await original.getServiceCalls(hass, "vacuum.robot", [16, 17], 1, {});
        const after = await pasted.getServiceCalls(hass, "vacuum.robot", [16, 17], 1, {});
        expect(after).toEqual(before);
        expect(JSON.stringify(after)).not.toContain("[[");
        expect(after[0].serviceData).toMatchObject({ params: { label: "123-Кухня", ab: 1 } });
    });

    // Every template of every platform, with variables: the export is a fixed point.
    const cases = PlatformGenerator.getPlatforms().flatMap(platform =>
        PlatformGenerator.getModeTemplateNames(platform).map(template => [platform, template] as const),
    );
    it.each(cases)("%s / %s survives export and paste-back unchanged", (platform, template) => {
        const mode = new MapMode(platform, { template, variables }, "en");
        const exported = mode.toMapModeConfig();
        expect(reimport(platform, mode).toMapModeConfig()).toEqual(exported);
        expect(exported.variables).toEqual(variables);
    });
});
