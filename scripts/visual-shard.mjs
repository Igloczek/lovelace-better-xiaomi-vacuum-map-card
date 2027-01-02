// Runs one shard of the visual suite, split by recorded duration instead of by test count
// (`playwright test --shard` gives the shard holding the slow WebKit specs several times the time of
// the others).
//
//   node scripts/visual-shard.mjs <shard>/<total> [playwright test arguments...]
//   node scripts/visual-shard.mjs --record <log>...   rewrite test/visual/durations.json from the
//                                                     output of Playwright's list reporter (CI logs)
//
// Every shard lists the whole suite, splits it the same way and runs its own part through
// `--test-list`. It then checks Playwright selects exactly that part, so the shards together run
// every test once. A test with no recorded duration is still run; only the balance is estimated.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DURATIONS = join(dirname(fileURLToPath(import.meta.url)), "../test/visual/durations.json");
const SEPARATOR = " › ";

/** `[project] › spec file › describe titles › test title`, the form `--test-list` reads. */
export function testId(project, file, titles) {
    return [`[${project}]`, file, ...titles].join(SEPARATOR);
}

/** The tests in a `--list --reporter=json` report. */
export function listedTests(report) {
    const walk = (suite, titles) => [
        ...(suite.specs ?? []).flatMap(spec =>
            spec.tests.map(test => testId(test.projectName, spec.file, [...titles, spec.title])),
        ),
        ...(suite.suites ?? []).flatMap(child => walk(child, [...titles, child.title])),
    ];
    return report.suites.flatMap(file => walk(file, []));
}

function median(values) {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
}

/** The estimate for a test nobody has timed: its spec's median in that engine, else the overall one. */
function estimator(durations) {
    const groups = new Map();
    for (const [id, seconds] of Object.entries(durations)) {
        const group = id.split(SEPARATOR).slice(0, 2).join(SEPARATOR);
        groups.set(group, [...(groups.get(group) ?? []), seconds]);
    }
    const overall = median(Object.values(durations)) ?? 1;
    return id =>
        durations[id] ?? median(groups.get(id.split(SEPARATOR).slice(0, 2).join(SEPARATOR)) ?? [overall]) ?? overall;
}

/** Longest first into the lightest shard. The result depends only on the arguments. */
export function split(ids, durations, total) {
    const estimate = estimator(durations);
    const shards = Array.from({ length: total }, () => ({ seconds: 0, ids: [] }));
    const ordered = [...ids].sort((a, b) => estimate(b) - estimate(a) || (a < b ? -1 : a > b ? 1 : 0));
    for (const id of ordered) {
        const lightest = shards.reduce((best, shard) => (shard.seconds < best.seconds ? shard : best));
        lightest.ids.push(id);
        lightest.seconds += estimate(id);
    }
    return shards;
}

/** Median seconds per test from list reporter output; only passed tests count. */
export function parseDurations(logs) {
    const line = /✓\s+\d+ \[([\w-]+)\] › test\/visual\/([\w./-]+):\d+:\d+ › (.*?) \(([\d.]+)(ms|s|m)\)\s*$/;
    const unit = { ms: 0.001, s: 1, m: 60 };
    const seen = new Map();
    for (const log of logs) {
        for (const text of log.split("\n")) {
            const match = line.exec(text);
            if (!match) continue;
            const [, project, file, titles, value, suffix] = match;
            const id = testId(project, file, titles.split(SEPARATOR));
            seen.set(id, [...(seen.get(id) ?? []), Number(value) * unit[suffix]]);
        }
    }
    return Object.fromEntries(
        [...seen]
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([id, values]) => [id, Math.round(median(values) * 10) / 10]),
    );
}

function playwright(args, options) {
    const cli = join(createRequire(import.meta.url).resolve("@playwright/test/package.json"), "../cli.js");
    return [process.execPath, [cli, "test", ...args], options];
}

function list(args) {
    const listing = spawnSync(
        ...playwright([...args, "--list", "--reporter=json"], { encoding: "utf8", maxBuffer: 1 << 28 }),
    );
    if (listing.status !== 0) {
        const errors = listing.stdout.startsWith("{") ? JSON.parse(listing.stdout).errors : [];
        const detail = errors.map(error => error.message).join("\n") || listing.stderr;
        throw new Error(`playwright test --list failed:\n${detail}`);
    }
    return listedTests(JSON.parse(listing.stdout));
}

function main([first, ...rest]) {
    if (first === "--record") {
        if (!rest.length) throw new Error("--record needs at least one log file");
        const durations = parseDurations(rest.map(file => readFileSync(file, "utf8")));
        writeFileSync(DURATIONS, `${JSON.stringify(durations, null, 4)}\n`);
        console.log(`${Object.keys(durations).length} durations written to ${DURATIONS}`);
        return 0;
    }
    const [current, total] = (first ?? "").split("/").map(Number);
    if (!(Number.isInteger(current) && Number.isInteger(total) && current >= 1 && current <= total)) {
        console.error("usage: node scripts/visual-shard.mjs <shard>/<total> [playwright test arguments...]");
        return 2;
    }
    const all = list([]);
    if (new Set(all).size !== all.length) throw new Error("two tests share a project, file and title");
    const shard = split(all, JSON.parse(readFileSync(DURATIONS, "utf8")), total)[current - 1];
    const directory = mkdtempSync(join(tmpdir(), "visual-shard-"));
    try {
        const file = join(directory, "tests.txt");
        writeFileSync(file, `${shard.ids.join("\n")}\n`);
        const selected = list(["--test-list", file]);
        const wanted = new Set(shard.ids);
        if (selected.length !== wanted.size || !selected.every(id => wanted.has(id))) {
            throw new Error(`Playwright selected ${selected.length} tests for the ${wanted.size} of this shard`);
        }
        console.log(
            `Shard ${current}/${total}: ${shard.ids.length} of ${all.length} tests, ` +
                `about ${Math.round(shard.seconds / 60)} min by recorded durations`,
        );
        // `--fully-parallel` as before: the split goes by test, not by spec file.
        const run = spawnSync(
            ...playwright(["--test-list", file, "--fully-parallel", "--forbid-only", ...rest], { stdio: "inherit" }),
        );
        return run.status ?? 1;
    } finally {
        rmSync(directory, { recursive: true, force: true });
    }
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    process.exitCode = main(process.argv.slice(2));
}
