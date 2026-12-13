#!/usr/bin/env node
// Deletes the temporary versions a stable release makes obsolete: the GitHub release and its tag.
// Run by .github/workflows/release.yml when a stable release is published; `--dry-run` only prints.
//
//   beta   vX.Y.Z-beta.N            deleted when X.Y.Z <= the stable version (its work is on master,
//                                  so the stable that reaches its base contains it).
//   alpha  vX.Y.Z-alpha.<issue>.<n> deleted, every build of that issue, when its pull request is
//                                  merged and the merge commit is in the stable, and no pull request
//                                  for it is still open. Pull requests are squash-merged, so an alpha's
//                                  own commit is never on master: the pull requests come from the
//                                  alpha commits (GitHub's commit -> pull request link) and from
//                                  `<issue>` itself when it is a pull request number.
//
// Everything else is kept: stable tags, any release not marked as a pre-release, drafts, alphas of
// open, abandoned or unknown pull requests (the daily sweep handles superseded and abandoned
// alphas), and betas of a later version.
//
//   GITHUB_TOKEN=$(gh auth token) node scripts/prune-prereleases.mjs --dry-run [--stable vX.Y.Z]

import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_REPO = "Igloczek/lovelace-better-xiaomi-vacuum-map-card";
const STABLE = /^v(\d+)\.(\d+)\.(\d+)$/;
const PRERELEASE = /^v(\d+)\.(\d+)\.(\d+)-(alpha|beta)\.(\d+)(?:\.(\d+))?$/;

export function parseStable(tag) {
    const match = STABLE.exec(tag);
    return match ? match.slice(1, 4).map(Number) : null;
}

export function parsePrerelease(tag) {
    const match = PRERELEASE.exec(tag);
    if (!match) return null;
    const [, major, minor, patch, kind, first, second] = match;
    if (kind === "alpha" && second === undefined) return null; // alphas are always alpha.<issue>.<n>
    if (kind === "beta" && second !== undefined) return null;
    return {
        base: [Number(major), Number(minor), Number(patch)],
        kind,
        issue: kind === "alpha" ? Number(first) : null,
    };
}

function compareVersions(a, b) {
    for (let i = 0; i < 3; i++) {
        if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return 0;
}

/**
 * Decides what to delete. Pure: all GitHub state is passed in.
 *
 * @param {object} input
 * @param {string} input.stableTag  the stable release just published, `vX.Y.Z`
 * @param {{id: number, tag_name: string, prerelease: boolean, draft: boolean}[]} input.releases
 * @param {string[]} input.tags     every tag name in the repository
 * @param {Map<number, {number: number, state: string, merged: boolean, inStable: boolean}[]>} input.pullsByIssue
 *        the pull requests found for each alpha issue number
 * @returns {{remove: {tag: string, releaseId: number | null, tagExists: boolean, reason: string}[],
 *            keep: {tag: string, reason: string}[]}}
 */
export function selectPrunable({ stableTag, releases, tags, pullsByIssue }) {
    const stable = parseStable(stableTag);
    if (!stable) throw new Error(`Not a stable version tag: ${stableTag}`);

    const releaseByTag = new Map(releases.map(release => [release.tag_name, release]));
    const names = [...new Set([...tags, ...releases.map(release => release.tag_name)])].sort();
    const remove = [];
    const keep = [];

    for (const tag of names) {
        const parsed = parsePrerelease(tag);
        if (!parsed) continue; // stable tags and anything unrecognised are never touched
        const release = releaseByTag.get(tag) ?? null;
        const tagExists = tags.includes(tag);
        if (release && release.draft) {
            keep.push({ tag, reason: "draft release" });
            continue;
        }
        if (release && !release.prerelease) {
            keep.push({ tag, reason: "release is not marked as a pre-release" });
            continue;
        }

        const entry = { tag, releaseId: release ? release.id : null, tagExists };
        if (parsed.kind === "beta") {
            if (compareVersions(parsed.base, stable) <= 0) {
                remove.push({ ...entry, reason: `beta of ${parsed.base.join(".")}, shipped by ${stableTag}` });
            } else {
                keep.push({ tag, reason: `beta of a later version than ${stableTag}` });
            }
            continue;
        }

        const pulls = pullsByIssue.get(parsed.issue) ?? [];
        const open = pulls.filter(pull => pull.state === "open");
        const shipped = pulls.filter(pull => pull.merged && pull.inStable);
        if (open.length > 0) {
            keep.push({ tag, reason: `pull request #${open.map(pull => pull.number).join(", #")} is open` });
        } else if (shipped.length > 0) {
            remove.push({
                ...entry,
                reason: `pull request #${shipped.map(pull => pull.number).join(", #")} merged and shipped in ${stableTag}`,
            });
        } else if (pulls.some(pull => pull.merged)) {
            keep.push({ tag, reason: `its pull request merged after ${stableTag}` });
        } else if (pulls.length > 0) {
            keep.push({ tag, reason: "pull request closed without merging (the daily sweep decides)" });
        } else {
            keep.push({ tag, reason: "no pull request found" });
        }
    }

    return { remove, keep };
}

class GitHub {
    constructor(repo, token) {
        this.repo = repo;
        this.token = token;
    }

    async request(method, route, { allow404 = false } = {}) {
        const url = `https://api.github.com/repos/${this.repo}${route}`;
        const headers = {
            Accept: "application/vnd.github+json",
            "User-Agent": "better-xiaomi-vacuum-map-card-prune-prereleases",
            "X-GitHub-Api-Version": "2022-11-28",
        };
        if (this.token) headers.Authorization = `Bearer ${this.token}`;
        const response = await fetch(url, { method, headers });
        if (allow404 && response.status === 404) return null;
        if (!response.ok) {
            throw new Error(`GitHub API ${response.status} ${response.statusText} for ${method} ${url}`);
        }
        return response.status === 204 ? null : response.json();
    }

    async paginate(route) {
        const items = [];
        for (let page = 1; ; page++) {
            const separator = route.includes("?") ? "&" : "?";
            const batch = await this.request("GET", `${route}${separator}per_page=100&page=${page}`);
            items.push(...batch);
            if (batch.length < 100) return items;
        }
    }

    /** True when `sha` is the stable tag's commit or one of its ancestors. */
    async contains(stableTag, sha) {
        const result = await this.request("GET", `/compare/${sha}...${encodeURIComponent(stableTag)}`);
        return result.status === "ahead" || result.status === "identical";
    }
}

export async function collectPulls(github, stableTag, tags) {
    const pullsByIssue = new Map();
    const seen = new Map();
    const add = async (issue, pull) => {
        if (!pullsByIssue.has(issue)) pullsByIssue.set(issue, []);
        const list = pullsByIssue.get(issue);
        if (list.some(known => known.number === pull.number)) return;
        if (!seen.has(pull.number)) {
            const merged = Boolean(pull.merged_at);
            seen.set(pull.number, {
                number: pull.number,
                state: pull.state,
                merged,
                inStable:
                    merged && pull.merge_commit_sha ? await github.contains(stableTag, pull.merge_commit_sha) : false,
            });
        }
        list.push(seen.get(pull.number));
    };

    for (const { name, commit } of tags) {
        const parsed = parsePrerelease(name);
        if (!parsed || parsed.kind !== "alpha") continue;
        if (!pullsByIssue.has(parsed.issue)) {
            pullsByIssue.set(parsed.issue, []);
            const own = await github.request("GET", `/pulls/${parsed.issue}`, { allow404: true });
            if (own) await add(parsed.issue, own);
        }
        const linked = (await github.request("GET", `/commits/${commit.sha}/pulls`, { allow404: true })) ?? [];
        for (const pull of linked) await add(parsed.issue, pull);
    }
    return pullsByIssue;
}

async function main() {
    const args = process.argv.slice(2);
    const dryRun = args.includes("--dry-run") || process.env.PRUNE_DRY_RUN === "1";
    const stableArg = args.includes("--stable") ? args[args.indexOf("--stable") + 1] : undefined;
    const repo = process.env.GITHUB_REPOSITORY || DEFAULT_REPO;
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
    if (!token) throw new Error("GITHUB_TOKEN is required");
    const github = new GitHub(repo, token);

    const releases = await github.paginate("/releases");
    const tags = await github.paginate("/tags");

    let stableTag = stableArg || process.env.RELEASE_TAG;
    if (!stableTag) {
        stableTag = releases.find(
            release => !release.draft && !release.prerelease && parseStable(release.tag_name),
        )?.tag_name;
    }
    const stableRelease = releases.find(release => release.tag_name === stableTag);
    if (!parseStable(stableTag ?? "") || !stableRelease || stableRelease.prerelease || stableRelease.draft) {
        throw new Error(`${stableTag} is not a published stable release; nothing pruned`);
    }

    const pullsByIssue = await collectPulls(github, stableTag, tags);
    const { remove, keep } = selectPrunable({
        stableTag,
        releases,
        tags: tags.map(tag => tag.name),
        pullsByIssue,
    });

    console.log(`${dryRun ? "[dry run] " : ""}Pruning pre-releases shipped by ${stableTag} in ${repo}`);
    for (const { tag, reason } of keep) console.log(`keep    ${tag}: ${reason}`);
    for (const { tag, releaseId, tagExists, reason } of remove) {
        console.log(`delete  ${tag}: ${reason}`);
        if (dryRun) continue;
        // Guarded again right before the call: only pre-release tags are ever deleted.
        if (!parsePrerelease(tag)) throw new Error(`Refusing to delete ${tag}`);
        if (releaseId !== null) await github.request("DELETE", `/releases/${releaseId}`, { allow404: true });
        if (tagExists) {
            await github.request("DELETE", `/git/refs/tags/${encodeURIComponent(tag)}`, { allow404: true });
        }
    }
    if (remove.length === 0) console.log("Nothing to delete.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main().catch(error => {
        console.error(error);
        process.exit(1);
    });
}
