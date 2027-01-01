import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error: plain ES module without type declarations
import { listedTests, parseDurations, split, testId } from "../scripts/visual-shard.mjs";

const ids = [
    ...["a", "b", "c", "d", "e"].map(name => testId("webkit", "slow.spec.ts", [name])),
    ...["a", "b", "c", "d", "e"].map(name => testId("chromium", "slow.spec.ts", [name])),
];
const durations: Record<string, number> = Object.fromEntries(ids.map(id => [id, id.startsWith("[webkit]") ? 10 : 2]));

describe("visual shards", () => {
    it("puts every test in exactly one shard", () => {
        const untimed = testId("webkit", "new.spec.ts", ["group", "not recorded yet"]);
        const shards = split([...ids, untimed], durations, 4);
        expect(shards.flatMap((shard: { ids: string[] }) => shard.ids).sort()).toEqual([...ids, untimed].sort());
    });

    it("splits by duration, not by count, the same way whatever the input order", () => {
        const shards = split(ids, durations, 2);
        expect(shards.map((shard: { seconds: number }) => shard.seconds).sort()).toEqual([30, 30]);
        expect(split([...ids].reverse(), durations, 2)).toEqual(shards);
    });

    it("estimates an untimed test from its spec in that engine", () => {
        const [shard] = split([testId("webkit", "slow.spec.ts", ["new"])], durations, 1);
        expect(shard.seconds).toBe(10);
    });

    it("names the tests of a JSON listing as --test-list reads them", () => {
        const spec = (title: string) => ({ title, file: "a.spec.ts", tests: [{ projectName: "webkit" }] });
        const report = {
            suites: [{ title: "a.spec.ts", specs: [spec("one")], suites: [{ title: "group", specs: [spec("two")] }] }],
        };
        expect(listedTests(report)).toEqual(["[webkit] › a.spec.ts › one", "[webkit] › a.spec.ts › group › two"]);
    });

    it("records the median of the passed runs from list reporter output", () => {
        const line = (mark: string, time: string) =>
            `2026-01-01T00:00:00Z   ${mark}  1 [webkit] › test/visual/a.spec.ts:1:2 › group › one (${time})`;
        const log = [line("✓", "2.0s"), line("✓", "900ms"), line("✘", "30.0s"), line("✓", "1.0m")].join("\n");
        expect(parseDurations([log])).toEqual({ "[webkit] › a.spec.ts › group › one": 2 });
    });

    it("has durations recorded for both engines", () => {
        const recorded = JSON.parse(readFileSync(resolve("test/visual/durations.json"), "utf8"));
        const engines = new Set(Object.keys(recorded).map(id => id.split(" ")[0]));
        expect([...engines].sort()).toEqual(["[chromium]", "[webkit]"]);
    });
});
