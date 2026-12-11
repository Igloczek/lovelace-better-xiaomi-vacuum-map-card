#!/usr/bin/env node
// Offline copy of the checks `Validate HACS` (.github/workflows/hacs.yaml, hacs/action, category
// "plugin") makes on the repository tree, so a broken hacs.json or README is caught before a push.
//
// The action validates the pushed ref through the GitHub API with the checks in hacs/integration
// (custom_components/hacs/validate/). The tree-dependent ones are mirrored here:
//   hacsjson     hacs.json exists, parses and matches HACS_MANIFEST_JSON_SCHEMA (no extra keys)
//   information  a README/INFO file exists
//   images       the README has an image that is not a shield or buy-me-a-coffee badge
//   license      a LICENSE file exists (GitHub's SPDX detection itself needs the API)
// plus the plugin's `filename`: the bundle the build writes and release.yml uploads must carry it.
//
// The rest reads repository settings or releases on GitHub and cannot run before a push:
// archived, description, topics, issues enabled, the license's SPDX/OSI status and the release
// asset (Validate HACS fails while the latest release has no xiaomi-vacuum-map-card.js).

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const errors = [];

// HACS_MANIFEST_JSON_SCHEMA in custom_components/hacs/utils/validate.py.
const schema = {
    content_in_root: "boolean",
    country: "country",
    filename: "string",
    hacs: "string",
    hide_default_branch: "boolean",
    homeassistant: "string",
    persistent_directory: "string",
    render_readme: "boolean",
    zip_release: "boolean",
    name: "string",
};

const files = fs.readdirSync(root);
let manifest;
if (!files.includes("hacs.json")) {
    errors.push("hacsjson: the repository has no 'hacs.json' file");
} else {
    try {
        manifest = JSON.parse(fs.readFileSync(path.join(root, "hacs.json"), "utf8"));
    } catch (error) {
        errors.push(`hacsjson: hacs.json is not valid JSON (${error.message})`);
    }
}
if (manifest !== undefined) {
    if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) {
        errors.push("hacsjson: hacs.json must be an object");
    } else {
        if (typeof manifest.name !== "string") {
            errors.push("hacsjson: required key 'name' (a string) is missing");
        }
        for (const [key, value] of Object.entries(manifest)) {
            const type = schema[key];
            if (type === undefined) {
                errors.push(`hacsjson: extra key not allowed @ data['${key}']`);
            } else if (type === "country") {
                const ok =
                    typeof value === "string" ||
                    (Array.isArray(value) && value.every(item => typeof item === "string"));
                if (!ok) errors.push(`hacsjson: 'country' must be a string or a list of strings`);
            } else if (typeof value !== type) {
                errors.push(`hacsjson: '${key}' must be a ${type}, got ${JSON.stringify(value)}`);
            }
        }
        // The plugin category's file: the production bundle (rolldown.config.mjs) and the asset
        // release.yml uploads both use this name, and HACS looks for it in the release.
        const bundle = "xiaomi-vacuum-map-card.js";
        if (manifest.filename !== bundle) {
            errors.push(
                `hacsjson: 'filename' is ${JSON.stringify(manifest.filename)}, but the build and the release upload ${bundle}`,
            );
        }
    }
}

const info = files.find(name => ["readme", "readme.md", "info", "info.md"].includes(name.toLowerCase()));
if (info === undefined) {
    errors.push("information: the repository has no information file (README.md)");
} else {
    const ignored = ["-shield", "img.shields.io", "buymeacoffee.com"];
    const hasImage = fs
        .readFileSync(path.join(root, info), "utf8")
        .split("\n")
        .some(line => (line.includes("<img") || line.includes("![")) && !ignored.some(item => line.includes(item)));
    if (!hasImage) errors.push(`images: ${info} has no image (badges from shields.io do not count)`);
}

if (!files.some(name => /^licen[cs]e(\.|$)/i.test(name))) {
    errors.push("license: the repository has no LICENSE file");
}

if (errors.length > 0) {
    for (const error of errors) console.error(`check-hacs: ${error}`);
    process.exit(1);
}
console.log("check-hacs: hacs.json, README, images, LICENSE and the plugin filename pass");
console.log(
    "check-hacs: not checkable before a push (GitHub API): archived, description, topics, issues, license SPDX, release asset",
);
