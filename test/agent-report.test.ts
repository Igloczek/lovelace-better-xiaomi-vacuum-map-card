import { execFile } from "node:child_process";
import fs from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import {
    buildReport,
    cardVersionFromBundle,
    collectRaw,
    findCards,
    issueTitle,
    missingFields,
    parseIssueBody,
    renderIssueBody,
    reviewIssue,
    scrubSecrets,
    BODY_LIMIT,
    MARKER,
    // @ts-expect-error -- a plain JavaScript module without declarations.
} from "../scripts/agent-report/core.mjs";

const JWT = "eyJhbGciOiJIUzI1NiJ9.eyJpc3MiOiIxMjM0NTY3ODkwYWJjZGVmIn0.c2lnbmF0dXJlLXNpZ25hdHVyZQ";
const DUID = "5ab3Cd9eF0a1b2C3d4E5";

function rawSnapshot() {
    const card = {
        type: "custom:better-xiaomi-vacuum-map-card",
        entity: "vacuum.bartek_roborock",
        vacuum_platform: "Roborock",
        map_source: { camera: "image.bartek_roborock_downstairs" },
        calibration_source: { camera: true },
        tiles: [{ entity: "sensor.bartek_roborock_battery", label: "Battery" }],
    };
    return {
        raw_schema: 1,
        ha_config: {
            version: "2026.11.1",
            latitude: 52.1,
            longitude: 21.0,
            location_name: "Home",
            external_url: "https://my.home.example",
        },
        cards: [{ dashboard: "default", path: "views.0.cards.2", config: card }],
        resources: [
            {
                url: "/hacsfiles/lovelace-better-xiaomi-vacuum-map-card/xiaomi-vacuum-map-card.js?hacstag=12345",
                type: "module",
            },
        ],
        states: [
            {
                entity_id: "vacuum.bartek_roborock",
                state: "docked",
                attributes: { friendly_name: "Bartek's Roborock", battery_level: 100 },
            },
            {
                entity_id: "image.bartek_roborock_downstairs",
                state: "2026-11-14T10:00:00",
                attributes: {
                    friendly_name: "Downstairs",
                    entity_picture: `/api/image_proxy/image.bartek_roborock_downstairs?token=${"a".repeat(64)}`,
                    calibration_points: [{ vacuum: { x: 1, y: 2 }, map: { x: 3, y: 4 } }, {}, {}],
                    rooms: { 16: { name: "Kitchen", x0: 1, y0: 2, x1: 3, y1: 4 }, 17: { name: "Office" } },
                    ip: "192.168.1.23",
                    path: Array.from({ length: 3000 }, (_, i) => [i, i * 2]),
                },
            },
            { entity_id: "sensor.bartek_roborock_battery", state: "100", attributes: { unit_of_measurement: "%" } },
            { entity_id: "light.unrelated", state: "on", attributes: {} },
        ],
        entity_registry: [
            {
                entity_id: "vacuum.bartek_roborock",
                unique_id: `roborock.vacuum.${DUID}`,
                platform: "roborock",
                device_id: "dev123",
                translation_key: null,
            },
            {
                entity_id: "image.bartek_roborock_downstairs",
                unique_id: `${DUID}_map_0`,
                platform: "roborock",
                device_id: "dev123",
                translation_key: "map",
            },
            {
                entity_id: "sensor.bartek_roborock_battery",
                unique_id: `battery_${DUID}`,
                platform: "roborock",
                device_id: "dev123",
                translation_key: "battery",
            },
            {
                entity_id: "sensor.bartek_roborock_main_brush",
                unique_id: `main_brush_time_left_${DUID}`,
                platform: "roborock",
                device_id: "dev123",
                translation_key: "main_brush_time_left",
                name: "Brush of Bartek",
            },
            { entity_id: "light.unrelated", unique_id: "x", platform: "hue", device_id: "other" },
        ],
        device_registry: [
            {
                id: "dev123",
                manufacturer: "Roborock",
                model: "roborock.vacuum.a15",
                sw_version: "4.3.5",
                serial_number: "R1234567890",
                name_by_user: "Bartek's bot",
                connections: [["mac", "aa:bb:cc:dd:ee:ff"]],
            },
            { id: "other", manufacturer: "Signify" },
        ],
        system_log: [
            {
                level: "ERROR",
                name: "homeassistant.components.roborock",
                message: ["Failed to connect to 192.168.1.23 for bartek@example.com"],
                source: ["/home/bartek/x.py", 1],
                count: 2,
            },
            { level: "ERROR", name: "homeassistant.components.hue", message: ["unrelated"], count: 1 },
        ],
        manifests: { roborock: { version: null, is_built_in: true } },
    };
}

function filled(report: any) {
    return {
        ...report,
        agent: { name: "Claude Code", model: "claude-opus-5-5" },
        problem: {
            summary: "Room outlines are offset after rotating the map. More detail.",
            expected: "Outlines stay on the rooms.",
            actual: "Outlines shift right by about 40 px.",
            reproduction: ["Open the dashboard", "Rotate the map 90°"],
            diagnosis: "",
            workaround: "",
            related: [],
        },
    };
}

describe("agent report collection", () => {
    it("finds the card inside nested stacks and sections, not other cards", () => {
        const found = findCards({
            views: [
                {
                    sections: [
                        {
                            cards: [
                                {
                                    type: "vertical-stack",
                                    cards: [{ type: "custom:better-xiaomi-vacuum-map-card", entity: "vacuum.a" }],
                                },
                            ],
                        },
                    ],
                },
                { cards: [{ type: "entities" }] },
            ],
        });
        expect(found).toHaveLength(1);
        expect(found[0].path).toBe("views.0.sections.0.cards.0.cards.0");
    });

    it("finds a dashboard that still uses the upstream card type", () => {
        const found = findCards({
            views: [{ cards: [{ type: "custom:xiaomi-vacuum-map-card", entity: "vacuum.a" }] }],
        });
        expect(found).toHaveLength(1);
        expect(found[0].config.type).toBe("custom:xiaomi-vacuum-map-card");
    });

    it("keeps collecting when one Home Assistant command fails", async () => {
        const raw = await collectRaw(async (msg: { type: string; url_path?: string | null }) => {
            if (msg.type === "lovelace/dashboards/list") return [{ url_path: "vacuum" }];
            if (msg.type === "lovelace/config") {
                if (msg.url_path === null) throw new Error("config not found");
                return { views: [{ cards: [{ type: "custom:better-xiaomi-vacuum-map-card", entity: "vacuum.a" }] }] };
            }
            if (msg.type === "system_log/list") throw new Error("unknown command");
            return [];
        });
        expect(raw.cards).toEqual([expect.objectContaining({ dashboard: "vacuum" })]);
        expect(raw.system_log).toEqual({ __error: "unknown command" });
    });

    it("never sends the Home Assistant token to the host that serves the card", async ({ onTestFinished }) => {
        const requests: IncomingHttpHeaders[] = [];
        const cdn = createServer((request, response) => {
            requests.push(request.headers);
            response.end('var v="v1.25.0"');
        });
        await new Promise<void>(resolve => cdn.listen(0, "127.0.0.1", resolve));
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), "agent-report-"));
        onTestFinished(() => {
            cdn.close();
            fs.rmSync(directory, { recursive: true });
        });
        const { port } = cdn.address() as AddressInfo;
        const snapshot = path.join(directory, "raw.json");
        const resources = [{ url: `http://127.0.0.1:${port}/xiaomi-vacuum-map-card.js`, type: "module" }];
        fs.writeFileSync(snapshot, JSON.stringify({ ...rawSnapshot(), resources }));

        const { stdout } = await promisify(execFile)(
            process.execPath,
            [path.resolve("scripts/agent-report/cli.mjs"), "collect", "--raw", snapshot],
            { env: { ...process.env, HA_URL: "http://ha.invalid:8123", HA_TOKEN: JWT } },
        );

        expect(JSON.parse(stdout).card.version).toBe("v1.25.0");
        expect(requests).toHaveLength(1);
        expect(JSON.stringify(requests)).not.toContain(JWT);
    });

    it("reads the card version from the bundle", () => {
        expect(cardVersionFromBundle('var a="v1.0.1",b=1')).toBe("v1.0.1");
        expect(cardVersionFromBundle("nothing")).toBeNull();
    });
});

describe("agent report redaction", () => {
    const report = buildReport(rawSnapshot(), { cardVersion: "v1.0.1" });
    const text = JSON.stringify(report);

    it("selects only what the card reads", () => {
        expect(text).not.toContain("light.");
        expect(text).not.toContain("Signify");
        expect(report.registry).toHaveLength(4);
        expect(report.logs.ha).toHaveLength(1);
        expect(report.map).toMatchObject({
            source_type: "camera",
            rooms_count: 2,
            calibration_points: 3,
            camera_integration: "roborock",
        });
        expect(report.card).toMatchObject({ version: "v1.0.1", install: "hacs", build: "fork" });
    });

    it("removes tokens, network identifiers, serials, personal names and home location", () => {
        for (const leak of [
            "bartek",
            "Bartek",
            DUID,
            "R1234567890",
            "aa:bb:cc",
            "192.168.1.23",
            "example.com",
            "a".repeat(64),
            "52.1",
            "my.home.example",
        ]) {
            expect(text).not.toContain(leak);
        }
        expect(report.states["vacuum.vacuum"].attributes.friendly_name).toBe("<friendly name>");
        expect(report.camera_attributes.entity_picture).toBe("/api/image_proxy/image.map?<redacted>");
    });

    function withSensors(sensors: Record<string, unknown>[]) {
        const raw = rawSnapshot();
        for (const { state, ...entry } of sensors) {
            raw.states.push({ entity_id: entry.entity_id, state, attributes: {} } as never);
            raw.entity_registry.push({ unique_id: "x", platform: "roborock", device_id: "dev123", ...entry } as never);
        }
        return raw;
    }

    it.each([
        { entity_id: "sensor.bartek_roborock_a", translation_key: "wifi_ssid" },
        { entity_id: "sensor.bartek_roborock_a", translation_key: "serial_number" },
        { entity_id: "sensor.bartek_roborock_a", original_name: "SSID" },
        { entity_id: "sensor.bartek_roborock_ssid_2" },
        { entity_id: "sensor.bartek_roborock_wifi_name" },
        { entity_id: "sensor.bartek_roborock_network_name" },
        { entity_id: "sensor.bartek_roborock_serialnumber" },
        { entity_id: "sensor.bartek_roborock_hostname" },
        { entity_id: "sensor.bartek_roborock_a", original_name: "Wi-Fi name" },
        { entity_id: "sensor.bartek_roborock_a", original_name: "Serial No" },
    ])("removes the value of a sensor that holds a network name, a host or a serial: %o", entry => {
        expect(JSON.stringify(buildReport(withSensors([{ ...entry, state: "PrivateValue" }])))).not.toContain(
            "PrivateValue",
        );
    });

    it("keeps the state of other entities on a device named like a private value", () => {
        const text = JSON.stringify(
            buildReport(
                withSensors([
                    { entity_id: "vacuum.mac", state: "kept-vacuum" },
                    { entity_id: "sensor.mac_battery", state: "kept-battery" },
                    { entity_id: "sensor.sn_robot_description", state: "kept-description" },
                ]),
            ),
        );
        for (const kept of ["kept-vacuum", "kept-battery", "kept-description"]) expect(text).toContain(kept);
    });

    function reportedLog(message: string): string {
        const raw = rawSnapshot();
        raw.system_log = [{ level: "ERROR", name: "vacuum", message: [message], source: ["v.py", 1], count: 1 }];
        return buildReport(raw).logs.ha[0].message[0];
    }

    const HEX_TOKEN = "0123456789abcdef".repeat(2);

    it.each([
        [`token ${HEX_TOKEN} refused`, "token <redacted-token> refused"],
        [`token_${HEX_TOKEN} refused`, "token_<redacted-token> refused"],
        ["refused by fe80::1ff:fe23:4567:890a at 10:20:30", "refused by <ip> at 10:20:30"],
        ["connect to 2001:db8::1: timed out", "connect to <ip>: timed out"],
        ["addr:fe80::1 lost", "addr:<ip> lost"],
        ["[2001:db8:0:0:0:0:0:1]:8123", "[<ip>]:8123"],
        ["http://[2001:db8::1]:8123/ failed", "http://[<ip>]:8123/ failed"],
        ["peer[fe80::1] lost", "peer[<ip>] lost"],
        ["peer[2001:1234::5678] lost", "peer[<ip>] lost"],
        ["peer[2001::5678] lost", "peer[<ip>] lost"],
        ["{{ x[100::2] }} failed for peer[2001::5678]", "{{ x[100::2] }} failed for peer[<ip>]"],
        ["from fdab::beef lost", "from <ip> lost"],
        ["from 2001:db8:1:2:3:4:192.168.7.9 lost", "from <ip> lost"],
        ["from ::ffff:192.168.7.9 lost", "from <ip> lost"],
        ["to 2001:db8:1:2:3:4:5:6:8123 lost", "to <ip>:8123 lost"],
        ["to 2001:db8:1:2:3:4:5:6:51820: lost", "to <ip>:51820: lost"],
        ["on fe80::1%eth0 and fe80::1/64", "on <ip>%eth0 and <ip>/64"],
        ["from fe80:0:ac:aa:ed:dc:cf:bd lost", "from <ip> lost"],
        ["192.168.7.9:8123 and 11:22:33:44:55:66 at 10:20:30.123", "<ip>:8123 and <mac> at 10:20:30.123"],
        ["route 2001:db8:1:: lost", "route <ip> lost"],
        ["route 2001:db8:1::: lost", "route <ip>: lost"],
        ["from ::ffff:c0a8:117 port 1", "from <ip> port 1"],
        ["addr:::ffff:c0a8:117 lost", "addr:<ip> lost"],
        ["from fdab:abcd:abcd::beef: lost", "from <ip>: lost"],
    ])("removes tokens and IPv6 addresses from logs: %s", (message, expected) => {
        expect(reportedLog(message)).toBe(expected);
    });

    it.each([
        "ha-card::before { top: 0 }",
        "ha-card::after {}",
        "{{ x[::2] }}",
        "{{ x[::-1] }}",
        "{{ x[100::2] }}",
        "{{ x[100::-1] }}",
        "{% set y = x[100::2] %}",
        "{{ (x | list)[ 100::2 ] }}",
        "d::bef",
        "std::vector",
    ])("keeps styles and templates as written: %s", text => {
        const raw = rawSnapshot();
        Object.assign(raw.cards[0].config, { card_mod: { style: text } });
        expect(buildReport(raw).card_config.card_mod.style).toBe(text);
    });

    it("stays fast on a long run of hex digits", () => {
        const payload = "ab12".repeat(50_000);
        const start = performance.now();
        reportedLog(`${payload}:${payload}`);
        reportedLog(":".repeat(200_000));
        reportedLog("a:".repeat(100_000));
        expect(performance.now() - start).toBeLessThan(1000);
    });

    it("aliases a device id in a list and hides the host of the card's resource", () => {
        const raw = rawSnapshot();
        const deviceId = "fedcba9876543210".repeat(2);
        const parsed = JSON.parse(JSON.stringify(raw).replaceAll("dev123", deviceId));
        parsed.cards[0].config.target = { device_id: [deviceId] };
        parsed.resources = [{ url: "https://user:pw@my.home.example/local/better/xiaomi-vacuum-map-card.js?v=1" }];

        const report = buildReport(parsed);

        expect(report.card_config.target.device_id).toEqual(["device_1"]);
        expect(report.card.resource_url).toBe("https://<host>/local/better/xiaomi-vacuum-map-card.js?v=1");
    });

    it("aliases entity ids consistently across config, states and registry", () => {
        expect(report.card_config.entity).toBe("vacuum.vacuum");
        expect(report.card_config.map_source.camera).toBe("image.map");
        expect(report.card_config.tiles[0].entity).toBe("sensor.battery");
        expect(Object.keys(report.states).sort()).toEqual(["image.map", "sensor.battery", "vacuum.vacuum"]);
        expect(report.registry.map((e: any) => e.entity_id)).toContain("sensor.main_brush_time_left");
        expect(report.registry.find((e: any) => e.entity_id === "sensor.main_brush_time_left").renamed).toBe(true);
    });

    it("keeps the unique_id words platform templates match", () => {
        const ids = report.registry.map((e: any) => e.unique_id);
        expect(ids).toContain("main_brush_time_left_ID1");
        expect(ids).toContain("battery_ID1");
        expect(ids).toContain("ID1_map_0");
    });

    it("keeps the room geometry and names a map bug needs", () => {
        expect(report.camera_attributes.rooms["16"]).toEqual({ name: "Kitchen", x0: 1, y0: 2, x1: 3, y1: 4 });
    });

    it("lists what it redacted", () => {
        expect(report.redactions).toEqual(
            expect.arrayContaining(["map image not collected", expect.stringMatching(/^entity ids aliased/)]),
        );
    });
});

describe("agent report issue body", () => {
    const base = buildReport(rawSnapshot(), { cardVersion: "v1.0.1" });

    it("requires the narrative fields before filing", () => {
        expect(missingFields(base)).toEqual([
            "agent.name",
            "problem.summary",
            "problem.expected",
            "problem.actual",
            "problem.reproduction",
        ]);
        expect(missingFields(filled(base))).toEqual([]);
    });

    it("renders a marked body under GitHub's size limit that round-trips", () => {
        const body = renderIssueBody(filled(base));
        expect(body.startsWith(MARKER)).toBe(true);
        expect(body.length).toBeLessThanOrEqual(BODY_LIMIT);
        const parsed = parseIssueBody(body);
        expect(parsed.error).toBeNull();
        expect(parsed.report.camera_attributes.path.at(-1)).toMatch(/more trimmed/);
        expect(reviewIssue(body)).toMatchObject({ isAgent: true, complete: true, redactedBody: null });
        expect(issueTitle(filled(base))).toBe("Room outlines are offset after rotating the map (roborock, v1.0.1)");
    });

    it("flags an agent report whose data is missing or incomplete", () => {
        expect(reviewIssue(`${MARKER}\nno data`)).toMatchObject({
            isAgent: true,
            complete: false,
            error: "report data block not found",
        });
        expect(reviewIssue(renderIssueBody(base))).toMatchObject({
            isAgent: true,
            complete: false,
            missing: expect.arrayContaining(["problem.summary"]),
        });
    });

    it("leaves human reports unlabelled but still strips leaked secrets", () => {
        const review = reviewIssue(
            `My config\n\`\`\`\ntoken: ${JWT}\nurl: http://user:pass@ha.local/api?access_token=abc123\n\`\`\``,
        );
        expect(review.isAgent).toBe(false);
        expect(review.redactedBody).not.toContain(JWT);
        expect(review.redactedBody).not.toContain("user:pass");
        expect(review.redactedBody).not.toContain("abc123");
        expect(review.secretHits).toMatchObject({ jwt: 1, "url-credentials": 1, "url-token": 1 });
    });

    it("does not rewrite ordinary text", () => {
        expect(scrubSecrets("Vacuum at 192.168.1.5 stops at room 16").hits).toEqual({});
    });
});

describe("report-problem skill", () => {
    const skillPath = path.resolve(__dirname, "../.agents/skills/report-problem/SKILL.md");
    const skill = fs.readFileSync(skillPath, "utf8");

    it("requires showing the rendered report and waiting for user confirmation before filing", () => {
        expect(skill).not.toMatch(/do not ask for\s+confirmation before filing/i);
        expect(skill).not.toMatch(/without further human work/i);
        expect(skill).toMatch(/show.*rendered report/i);
        expect(skill).toMatch(/wait for.*(?:yes|confirmation)/i);
    });
});
