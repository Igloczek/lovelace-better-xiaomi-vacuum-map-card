import { describe, expect, it } from "vitest";
// @ts-expect-error: plain ES module without type declarations
import { checkChangedCoverage, isGuardedSource, parseChangedLines } from "../scripts/changed-coverage.mjs";

const diff = [
    "diff --git a/src/card/run.ts b/src/card/run.ts",
    "--- a/src/card/run.ts",
    "+++ b/src/card/run.ts",
    "@@ -10,0 +11,2 @@ export function run()",
    "+    const a = 1;",
    "+    return a;",
    "@@ -20 +22 @@",
    "-old",
    "+new",
    "@@ -30,3 +31,0 @@",
    "diff --git a/src/gone.ts b/src/gone.ts",
    "--- a/src/gone.ts",
    "+++ /dev/null",
    "@@ -1,2 +0,0 @@",
    "diff --git a/src/new.ts b/src/new.ts",
    "--- /dev/null",
    "+++ b/src/new.ts",
    "@@ -0,0 +1,3 @@",
].join("\n");

function record(statements: Array<[line: number, hits: number]>) {
    return {
        statementMap: Object.fromEntries(
            statements.map(([line], i) => [String(i), { start: { line, column: 0 }, end: { line, column: 1 } }]),
        ),
        s: Object.fromEntries(statements.map(([, hits], i) => [String(i), hits])),
    };
}

describe("scripts/guard changed-line coverage", () => {
    it("reads added and changed lines of the new file version, skipping deletions", () => {
        const changed = parseChangedLines(diff);
        expect([...changed["src/card/run.ts"]]).toEqual([11, 12, 22]);
        expect(changed["src/gone.ts"]).toBeUndefined();
        expect([...changed["src/new.ts"]]).toEqual([1, 2, 3]);
    });

    it("guards card TypeScript only", () => {
        expect(isGuardedSource("src/card/run.ts")).toBe(true);
        expect(isGuardedSource("src/types/types.ts")).toBe(false);
        expect(isGuardedSource("src/model/generators/platform_templates/x.json")).toBe(false);
        expect(isGuardedSource("test/smoke.test.ts")).toBe(false);
    });

    it("passes when the changed executable lines ran, ignoring lines without statements", () => {
        const changed = { "src/a.ts": new Set([1, 2, 3, 4]) };
        const result = checkChangedCoverage(
            changed,
            {
                "src/a.ts": record([
                    [1, 1],
                    [2, 3],
                    [5, 0],
                ]),
            },
            0.8,
        );
        expect(result.problems).toEqual([]);
        expect(result.total).toBe(2);
    });

    it("fails a changed file whose changed lines never ran, or that no test loaded", () => {
        const changed = { "src/a.ts": new Set([1, 2]), "src/b.ts": new Set([7]), "src/c.ts": new Set([3]) };
        const coverage = {
            "src/a.ts": record([
                [1, 5],
                [2, 5],
            ]),
            "src/b.ts": record([[7, 0]]),
        };
        const result = checkChangedCoverage(changed, coverage, 0.5);
        expect(result.problems).toEqual([
            "src/b.ts: none of its 1 changed lines ran",
            "src/c.ts: changed, but no test loaded it",
        ]);
    });

    it("fails when overall changed-line coverage is below the threshold", () => {
        const changed = { "src/a.ts": new Set([1, 2, 3, 4, 5]) };
        const result = checkChangedCoverage(
            changed,
            {
                "src/a.ts": record([
                    [1, 1],
                    [2, 0],
                    [3, 0],
                    [4, 0],
                    [5, 0],
                ]),
            },
            0.8,
        );
        expect(result.problems).toEqual(["changed-line coverage 20.0% (1/5) is below 80%"]);
        expect(result.files[0].uncovered).toEqual([2, 3, 4, 5]);
    });
});
