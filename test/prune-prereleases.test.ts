import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain ESM Node script without declaration file
import { collectPulls, parsePrerelease, selectPrunable } from "../scripts/prune-prereleases.mjs";

type Pull = { number: number; state: string; merged: boolean; inStable: boolean };

function release(tag: string, overrides: Record<string, unknown> = {}) {
    return {
        id: tag.length * 1000 + tag.charCodeAt(tag.length - 1),
        tag_name: tag,
        prerelease: tag.includes("-"),
        draft: false,
        ...overrides,
    };
}

function select(
    stableTag: string,
    tags: string[],
    pullsByIssue = new Map<number, Pull[]>(),
    releases = tags.map(tag => release(tag)),
) {
    const { remove, keep } = selectPrunable({ stableTag, releases, tags, pullsByIssue });
    return {
        removed: remove.map((entry: { tag: string }) => entry.tag),
        kept: keep.map((entry: { tag: string }) => entry.tag),
    };
}

describe("parsePrerelease", () => {
    it("reads betas and alpha.<issue>.<n> only", () => {
        expect(parsePrerelease("v1.23.0-beta.1")).toEqual({ base: [1, 23, 0], kind: "beta", issue: null });
        expect(parsePrerelease("v1.23.0-alpha.60.2")).toEqual({ base: [1, 23, 0], kind: "alpha", issue: 60 });
        for (const tag of [
            "v1.23.0",
            "v1.23.0-alpha.60",
            "v1.23.0-beta.1.2",
            "v1.23.0-rc.1",
            "1.23.0-beta.1",
            "v1.23.0-beta.1-x",
        ]) {
            expect(parsePrerelease(tag)).toBeNull();
        }
    });
});

describe("selectPrunable", () => {
    it("never touches stable tags", () => {
        const { removed, kept } = select("v1.23.0", ["v1.0.0", "v1.22.0", "v1.23.0", "v1.24.0"]);
        expect(removed).toEqual([]);
        expect(kept).toEqual([]);
    });

    it("deletes betas up to the stable version and keeps later ones", () => {
        const { removed, kept } = select("v1.23.0", [
            "v1.22.0-beta.3",
            "v1.23.0-beta.1",
            "v1.23.0-beta.2",
            "v1.23.1-beta.1",
            "v1.24.0-beta.1",
        ]);
        expect(removed).toEqual(["v1.22.0-beta.3", "v1.23.0-beta.1", "v1.23.0-beta.2"]);
        expect(kept).toEqual(["v1.23.1-beta.1", "v1.24.0-beta.1"]);
    });

    it("compares versions numerically, not as text", () => {
        expect(select("v1.9.0", ["v1.10.0-beta.1"]).removed).toEqual([]);
        expect(select("v1.10.0", ["v1.9.0-beta.1"]).removed).toEqual(["v1.9.0-beta.1"]);
    });

    it("deletes every alpha of an issue whose pull request merged into the stable", () => {
        const pulls = new Map([[60, [{ number: 61, state: "closed", merged: true, inStable: true }]]]);
        const { removed } = select("v1.23.0", ["v1.23.0-alpha.60.1", "v1.23.0-alpha.60.2"], pulls);
        expect(removed).toEqual(["v1.23.0-alpha.60.1", "v1.23.0-alpha.60.2"]);
    });

    it("keeps alphas of open pull requests waiting for their reporter, even below the stable version", () => {
        const pulls = new Map([[60, [{ number: 61, state: "open", merged: false, inStable: false }]]]);
        expect(select("v1.24.0", ["v1.23.0-alpha.60.1"], pulls).kept).toEqual(["v1.23.0-alpha.60.1"]);
    });

    it("keeps an issue's alphas while any of its pull requests is still open", () => {
        const pulls = new Map([
            [
                60,
                [
                    { number: 61, state: "closed", merged: true, inStable: true },
                    { number: 70, state: "open", merged: false, inStable: false },
                ],
            ],
        ]);
        expect(select("v1.23.0", ["v1.23.0-alpha.60.3"], pulls).removed).toEqual([]);
    });

    it("keeps alphas merged after the stable, closed unmerged, or with no pull request found", () => {
        const pulls = new Map([
            [60, [{ number: 61, state: "closed", merged: true, inStable: false }]],
            [80, [{ number: 81, state: "closed", merged: false, inStable: false }]],
        ]);
        const { removed, kept } = select(
            "v1.23.0",
            ["v1.23.0-alpha.60.1", "v1.23.0-alpha.80.1", "v1.23.0-alpha.90.1"],
            pulls,
        );
        expect(removed).toEqual([]);
        expect(kept).toEqual(["v1.23.0-alpha.60.1", "v1.23.0-alpha.80.1", "v1.23.0-alpha.90.1"]);
    });

    it("keeps drafts and releases not marked as pre-releases, whatever their tag says", () => {
        const releases = [release("v1.22.0-beta.1", { prerelease: false }), release("v1.22.0-beta.2", { draft: true })];
        const { removed, kept } = select("v1.23.0", ["v1.22.0-beta.1"], new Map(), releases);
        expect(removed).toEqual([]);
        expect(kept).toEqual(["v1.22.0-beta.1", "v1.22.0-beta.2"]);
    });

    it("deletes a pre-release tag left without a release, and a release left without its tag", () => {
        const { remove } = selectPrunable({
            stableTag: "v1.23.0",
            releases: [release("v1.23.0-beta.2")],
            tags: ["v1.23.0-beta.1"],
            pullsByIssue: new Map(),
        });
        expect(remove).toEqual([
            expect.objectContaining({ tag: "v1.23.0-beta.1", releaseId: null, tagExists: true }),
            expect.objectContaining({
                tag: "v1.23.0-beta.2",
                releaseId: release("v1.23.0-beta.2").id,
                tagExists: false,
            }),
        ]);
    });

    it("refuses a stable tag that is not vX.Y.Z", () => {
        expect(() => select("v1.23.0-beta.1", [])).toThrow(/stable/);
    });
});

describe("collectPulls", () => {
    // Pull requests are squash-merged, so the alpha commit is never on master: the pull request is
    // found from the commit, and its merge commit is what the stable must contain.
    function fakeGitHub(pulls: Record<string, unknown>, commitPulls: Record<string, unknown[]>, inStable: Set<string>) {
        return {
            async request(_method: string, route: string) {
                const own = /^\/pulls\/(\d+)$/.exec(route);
                if (own) return pulls[own[1]] ?? null;
                const linked = /^\/commits\/([^/]+)\/pulls$/.exec(route);
                if (linked) return commitPulls[linked[1]] ?? [];
                throw new Error(`unexpected ${route}`);
            },
            async contains(_stable: string, sha: string) {
                return inStable.has(sha);
            },
        };
    }

    it("finds an issue's pull request from any of its alpha commits and checks the squash merge", async () => {
        const pr61 = { number: 61, state: "closed", merged_at: "2026-12-14T10:00:00Z", merge_commit_sha: "squash61" };
        const github = fakeGitHub({}, { head2: [pr61] }, new Set(["squash61"]));
        const tags = [
            { name: "v1.23.0", commit: { sha: "stable" } },
            { name: "v1.23.0-alpha.60.1", commit: { sha: "head1-force-pushed-away" } },
            { name: "v1.23.0-alpha.60.2", commit: { sha: "head2" } },
        ];
        const pulls = await collectPulls(github, "v1.23.0", tags);
        expect(pulls.get(60)).toEqual([{ number: 61, state: "closed", merged: true, inStable: true }]);
        expect(
            select(
                "v1.23.0",
                tags.map(tag => tag.name),
                pulls,
            ).removed,
        ).toEqual(["v1.23.0-alpha.60.1", "v1.23.0-alpha.60.2"]);
    });

    it("uses the issue number itself when the alpha is for a pull request", async () => {
        const pr72 = { number: 72, state: "open", merged_at: null, merge_commit_sha: "test-merge" };
        const github = fakeGitHub({ 72: pr72 }, {}, new Set());
        const pulls = await collectPulls(github, "v1.23.0", [{ name: "v1.23.0-alpha.72.1", commit: { sha: "head" } }]);
        expect(pulls.get(72)).toEqual([{ number: 72, state: "open", merged: false, inStable: false }]);
    });
});
