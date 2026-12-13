// Changed-line coverage for scripts/guard: which source lines changed since a base ref, and
// whether the test run executed them. Pure functions, so test/changed-coverage.test.ts covers them.

/** Source files the guard holds to coverage: the card's TypeScript, not data or type-only files. */
export function isGuardedSource(file) {
    return /^src\/.+\.ts$/.test(file) && !file.endsWith(".d.ts") && !file.startsWith("src/types/");
}

/**
 * Parse `git diff --unified=0` output into { file: Set<line> } of added or changed lines in the
 * new version of each file. Deleted lines have no new line to cover and are skipped.
 */
export function parseChangedLines(diff) {
    const changed = {};
    let file = null;
    for (const line of diff.split("\n")) {
        if (line.startsWith("+++ ")) {
            const target = line.slice(4).trim();
            file = target === "/dev/null" ? null : target.replace(/^b\//, "");
            continue;
        }
        const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
        if (hunk && file) {
            const start = Number(hunk[1]);
            const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
            if (count === 0) continue;
            const lines = (changed[file] ??= new Set());
            for (let n = start; n < start + count; n++) lines.add(n);
        }
    }
    return changed;
}

/**
 * For each line that starts at least one statement in an istanbul file coverage record, whether
 * any statement starting there ran. Lines without a statement (comments, types, blank) are absent.
 */
export function executedLines(fileCoverage) {
    const lines = new Map();
    for (const [id, location] of Object.entries(fileCoverage.statementMap)) {
        const line = location.start.line;
        const hit = (fileCoverage.s[id] ?? 0) > 0;
        lines.set(line, (lines.get(line) ?? false) || hit);
    }
    return lines;
}

/**
 * Check changed lines against coverage. `coverage` maps repository-relative paths to istanbul
 * file coverage. A guarded file with changed executable lines fails when none of them ran (an
 * untested code path) or when its file is missing from the coverage (never loaded by a test);
 * overall, at least `minRatio` of all changed executable lines must have run.
 */
export function checkChangedCoverage(changed, coverage, minRatio) {
    const files = [];
    let total = 0;
    let covered = 0;
    for (const [file, lines] of Object.entries(changed)) {
        if (!isGuardedSource(file)) continue;
        const record = coverage[file];
        if (!record) {
            files.push({ file, executable: null, covered: 0, uncovered: [...lines].sort((a, b) => a - b) });
            continue;
        }
        const executed = executedLines(record);
        const executable = [...lines].filter(line => executed.has(line)).sort((a, b) => a - b);
        if (executable.length === 0) continue;
        const uncovered = executable.filter(line => !executed.get(line));
        total += executable.length;
        covered += executable.length - uncovered.length;
        files.push({ file, executable: executable.length, covered: executable.length - uncovered.length, uncovered });
    }
    const problems = [];
    for (const entry of files) {
        if (entry.executable === null) problems.push(`${entry.file}: changed, but no test loaded it`);
        else if (entry.covered === 0) problems.push(`${entry.file}: none of its ${entry.executable} changed lines ran`);
    }
    const ratio = total === 0 ? 1 : covered / total;
    if (ratio < minRatio) {
        problems.push(
            `changed-line coverage ${(ratio * 100).toFixed(1)}% (${covered}/${total}) is below ${(minRatio * 100).toFixed(0)}%`,
        );
    }
    return { files, total, covered, ratio, problems };
}
