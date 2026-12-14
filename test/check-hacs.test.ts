import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

/**
 * scripts/check-hacs.cjs is the offline part of Validate HACS that `scripts/verify --ci` runs before
 * a push. It reads the tree around itself, so each case copies it into a scratch repository.
 */
const SCRIPT = path.resolve(__dirname, "../scripts/check-hacs.cjs");
const MANIFEST = { name: "Better Xiaomi Vacuum Map Card", filename: "xiaomi-vacuum-map-card.js", render_readme: true };
const README = "# Card\n\n![Demo](docs/media/demo.gif)\n";

const scratch: string[] = [];
afterEach(() => {
    for (const dir of scratch.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function checkTree(files: Record<string, string>): { status: number | null; output: string } {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "check-hacs-"));
    scratch.push(root);
    fs.mkdirSync(path.join(root, "scripts"));
    fs.copyFileSync(SCRIPT, path.join(root, "scripts", "check-hacs.cjs"));
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(root, name), content);
    const run = spawnSync(process.execPath, [path.join(root, "scripts", "check-hacs.cjs")], { encoding: "utf8" });
    return { status: run.status, output: run.stdout + run.stderr };
}

function tree(overrides: Record<string, string | null> = {}): Record<string, string> {
    const files: Record<string, string | null> = {
        "hacs.json": JSON.stringify(MANIFEST),
        "README.md": README,
        LICENSE: "MIT",
        ...overrides,
    };
    return Object.fromEntries(Object.entries(files).filter((entry): entry is [string, string] => entry[1] !== null));
}

describe("scripts/check-hacs.cjs", () => {
    it("passes the repository itself", () => {
        const run = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8" });
        expect(run.stderr).toBe("");
        expect(run.status).toBe(0);
    });

    it("passes a complete plugin tree, with a country list and any LICENSE spelling", () => {
        const manifest = JSON.stringify({ ...MANIFEST, country: ["PL", "DE"], homeassistant: "2024.1.0" });
        const run = checkTree(tree({ "hacs.json": manifest, LICENSE: null, "LICENCE.md": "MIT" }));
        expect(run.output).toContain("pass");
        expect(run.status).toBe(0);
    });

    it.each([
        ["no hacs.json", { "hacs.json": null }, "hacsjson: the repository has no 'hacs.json' file"],
        ["broken JSON", { "hacs.json": "{" }, "hacsjson: hacs.json is not valid JSON"],
        ["a list instead of an object", { "hacs.json": "[]" }, "hacsjson: hacs.json must be an object"],
        [
            "no name",
            { "hacs.json": JSON.stringify({ filename: MANIFEST.filename }) },
            "hacsjson: required key 'name' (a string) is missing",
        ],
        [
            "a key HACS does not know",
            { "hacs.json": JSON.stringify({ ...MANIFEST, domains: ["vacuum"] }) },
            "hacsjson: extra key not allowed @ data['domains']",
        ],
        [
            "a key of the wrong type",
            { "hacs.json": JSON.stringify({ ...MANIFEST, render_readme: "yes" }) },
            `hacsjson: 'render_readme' must be a boolean, got "yes"`,
        ],
        [
            "a country that is not text",
            { "hacs.json": JSON.stringify({ ...MANIFEST, country: [48] }) },
            "hacsjson: 'country' must be a string or a list of strings",
        ],
        [
            "a filename the release does not upload",
            { "hacs.json": JSON.stringify({ ...MANIFEST, filename: "card.js" }) },
            `hacsjson: 'filename' is "card.js", but the build and the release upload xiaomi-vacuum-map-card.js`,
        ],
        ["no README", { "README.md": null }, "information: the repository has no information file (README.md)"],
        [
            "a README with only badges",
            {
                "README.md":
                    "# Card\n[![HACS](https://img.shields.io/badge/HACS-Default-41BDF5.svg)](https://hacs.xyz)\n",
            },
            "images: README.md has no image",
        ],
        ["no LICENSE", { LICENSE: null }, "license: the repository has no LICENSE file"],
    ])("fails on %s", (_case, overrides, message) => {
        const run = checkTree(tree(overrides));
        expect(run.output).toContain(`check-hacs: ${message}`);
        expect(run.status).toBe(1);
    });
});
