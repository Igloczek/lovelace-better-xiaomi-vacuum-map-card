import { afterEach, expect, it, vi } from "vitest";

import { setPresetIndex } from "../../src/card/presets";
import { LIVE_PATH_MAX_POINTS, LIVE_PATH_STORE_KEY, loadLivePath, saveLivePath } from "../../src/model/live-path";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, settle, useHarnessClock } from "../harness";

const CAMERA = "camera.vacuum_map";

function snapshot(x: number, changed: string, updated: string, state = "cleaning"): ReturnType<typeof fixtureHass> {
    const hass = fixtureHass(loadSyntheticFixture());

    const times = { last_changed: changed, last_updated: updated };
    const camera = hass.states[CAMERA];
    const attributes = { ...camera.attributes, vacuum_position: { x, y: x } };
    hass.states = {
        ...hass.states,
        [vacuum]: { ...hass.states[vacuum], state, ...times },
        [CAMERA]: { ...camera, ...times, attributes },
    };
    return hass;
}

async function openCard(hass: ReturnType<typeof fixtureHass>, second: boolean | "attribute" = false) {
    const config = { ...fixtureConfig(loadSyntheticFixture()), tiles: [], icons: [], live_path: true };
    const card = await mountCard(
        second
            ? {
                  ...config,
                  preset_name: "One",
                  additional_presets: [
                      {
                          ...config,
                          preset_name: "Two",
                          live_path: second === "attribute" ? { attribute: "alternate" } : { entity: vacuum },
                      },
                  ],
              }
            : config,
        hass,
    );
    await card.fireMapLoad();
    return card;
}

async function points(hass: ReturnType<typeof fixtureHass>) {
    const card = await openCard(hass);
    const path = card.element.livePath?.points;
    await card.cleanup();
    return path;
}

it("does not join a run to an earlier one that ended while the card was closed", async () => {
    useHarnessClock();
    const morning = "2026-07-15T08:00:00Z";
    expect(await points(snapshot(100, morning, morning))).toEqual([[100, 100]]);
    // Reopened later in the same run: the path goes on.
    const same = withHistory(snapshot(200, morning, "2026-07-15T08:40:00Z"), "docked");
    expect(await points(same)).toHaveLength(2);
    expect(same.callApi).not.toHaveBeenCalled();
    // Reopened in the next run: a new path.
    const evening = "2026-07-15T18:00:00Z";
    expect(await points(withHistory(snapshot(300, evening, evening), "docked", "2026-07-15T10:00:00Z"))).toEqual([
        [300, 300],
    ]);
});

afterEach(() => window.localStorage.clear());

const vacuum = fixtureConfig(loadSyntheticFixture()).entity;
const start = "2026-07-15T08:00:00Z";
const middle = "2026-07-15T08:01:00Z";
const short = "2026-07-15T08:02:00Z";
const long = "2026-07-15T18:00:00Z";

function withHistory(hass: ReturnType<typeof fixtureHass>, state: string, last_changed = middle) {
    hass.callApi = vi.fn().mockResolvedValue([
        [
            { entity_id: vacuum, state, last_changed },
            { entity_id: vacuum, state: "cleaning", last_changed: hass.states[vacuum].last_changed },
        ],
    ]);
    return hass;
}

it.each([
    ["cleaning", "docked", short, true],
    ["cleaning", "paused", short, false],
    ["cleaning", "unavailable", short, false],
    ["cleaning", "docked", long, true],
    ["cleaning", "paused", long, false],
    ["cleaning", "unavailable", long, false],
    ["paused", "docked", short, true],
    ["paused", "unavailable", long, false],
] as const)("saved %s, then %s, cleaning at %s", async (saved, state, end, reset) => {
    useHarnessClock();
    await points(snapshot(100, start, start, saved));
    const hass = withHistory(snapshot(200, end, end), state);
    expect(await points(hass)).toEqual(
        reset
            ? [[200, 200]]
            : [
                  [100, 100],
                  [200, 200],
              ],
    );
    expect(hass.callApi).toHaveBeenCalledExactlyOnceWith(
        "GET",
        `history/period/${new Date(start).toISOString()}?filter_entity_id=${vacuum}&end_time=${encodeURIComponent(new Date(end).toISOString())}&no_attributes&skip_initial_state`,
    );
});

it("continues after a failed history request", async () => {
    useHarnessClock();
    await points(snapshot(100, start, start));
    const hass = snapshot(200, long, long);
    hass.callApi = vi.fn().mockRejectedValue(new Error("History disabled"));
    expect(await points(hass)).toEqual([
        [100, 100],
        [200, 200],
    ]);
});

const key = `${vacuum}|${CAMERA}`;
async function reopenPending(second: boolean | "attribute" = false) {
    useHarnessClock();
    await points(snapshot(100, start, start));
    const hass = snapshot(200, short, short);
    let resolve!: (history: unknown) => void;
    const history = new Promise(done => {
        resolve = done;
    });
    const api = vi.fn().mockReturnValueOnce(history).mockResolvedValue(hass.states[vacuum]);
    hass.callApi = api;
    const card = await openCard(hass, second);
    expect(hass.callApi).toHaveBeenCalledTimes(1);
    const finish = async (state: string) => {
        resolve([[{ entity_id: vacuum, state, last_changed: middle }]]);
        await history;
        await settle(card.element, 0);
    };
    return { card, finish, api };
}

it.each(["docked", "paused"])("keeps movement during the lookup for a missed %s state", async state => {
    const { card, finish } = await reopenPending();
    await card.updateHass(snapshot(300, short, long));
    await finish(state);
    const expected =
        state === "docked"
            ? [
                  [200, 200],
                  [300, 300],
              ]
            : [
                  [100, 100],
                  [200, 200],
                  [300, 300],
              ];
    expect(card.element.livePath?.points).toEqual(expected);
    expect(loadLivePath(key)?.points).toEqual(expected);
    await card.cleanup();
});

it("ignores late history when another tab replaced the track", async () => {
    const { card, finish } = await reopenPending();
    const newer = { points: [[400, 400] as [number, number]], vacuumState: "cleaning" };
    saveLivePath(key, newer);
    await finish("docked");
    expect(loadLivePath(key)).toEqual(newer);
    expect(card.element.livePath).toEqual(newer);
    await card.cleanup();
});

it("saves a newer observed run immediately and ignores late history", async () => {
    const { card, finish } = await reopenPending();
    await card.updateHass(snapshot(300, short, short, "docked"));
    await card.updateHass(snapshot(400, long, long));
    expect(loadLivePath(key)?.points).toEqual([[400, 400]]);
    await finish("paused");
    expect(card.element.livePath?.points).toEqual([[400, 400]]);
    await card.cleanup();
});

it.each(["paused", "docked"])("preserves pending points across reload after a missed %s", async state => {
    const { card, finish } = await reopenPending();
    await card.updateHass(snapshot(300, short, short));
    await card.cleanup();
    const reopened = withHistory(snapshot(400, long, long), state);
    const path = await points(reopened);
    const fresh = [
        [200, 200],
        [300, 300],
        [400, 400],
    ];
    expect(path).toEqual(state === "paused" ? [[100, 100], ...fresh] : fresh);
    await finish(state === "paused" ? "docked" : "paused");
    expect(loadLivePath(key)?.points).toEqual(path);
});

it("uses the last missed dock across two reopens", async () => {
    const { card } = await reopenPending();
    await card.cleanup();
    expect(await points(withHistory(snapshot(400, long, long), "docked", "2026-07-15T09:00:00Z"))).toEqual([
        [400, 400],
    ]);
});

it.each([true, false])("keeps a legacy tab's appended point when history separates runs (event %s)", async event => {
    const { card, finish } = await reopenPending();
    saveLivePath(key, {
        points: [
            [100, 100],
            [200, 200],
            [300, 300],
        ],
        vacuumState: "cleaning",
    });
    if (event) window.dispatchEvent(new StorageEvent("storage", { key: LIVE_PATH_STORE_KEY }));
    await finish("docked");
    expect(card.element.livePath?.points).toEqual([
        [200, 200],
        [300, 300],
    ]);
    expect(loadLivePath(key)?.points).toEqual(card.element.livePath?.points);
    await card.cleanup();
});

it.each(["before movement", "before reply", "storage event"])(
    "keeps pending history when another vacuum saves its path (%s)",
    async timing => {
        const { card, finish } = await reopenPending();
        const move = () => card.updateHass(snapshot(300, short, long));
        if (timing === "before reply") await move();
        const otherKey = "vacuum.other|camera.other";
        saveLivePath(otherKey, { points: [[900, 900]], vacuumState: "cleaning" });
        if (timing === "storage event") {
            window.dispatchEvent(new StorageEvent("storage", { key: LIVE_PATH_STORE_KEY }));
        }
        if (timing !== "before reply") await move();
        await finish("docked");
        const expected = [
            [200, 200],
            [300, 300],
        ];
        expect(card.element.livePath?.points).toEqual(expected);
        expect(loadLivePath(key)?.points).toEqual(expected);
        expect(loadLivePath(otherKey)?.points).toEqual([[900, 900]]);
        await card.cleanup();
    },
);

it("still separates runs when an older tab saves the same continued points", async () => {
    const { card, finish } = await reopenPending();
    saveLivePath(key, {
        points: [
            [100, 100],
            [200, 200],
        ],
        vacuumState: "cleaning",
    });
    await finish("docked");
    expect(loadLivePath(key)?.points).toEqual([[200, 200]]);
    await card.cleanup();
});

it.each(["later run", "offline"])("preserves a matching legacy route without continuity proof (%s)", async reason => {
    const { card, finish, api } = await reopenPending();
    const newer = {
        points: [
            [100, 100],
            [200, 200],
            [300, 300],
        ] as [number, number][],
        vacuumState: "cleaning",
    };
    saveLivePath(key, newer);
    if (reason === "offline") api.mockRejectedValue(new Error("offline"));
    else api.mockResolvedValue(snapshot(300, long, long).states[vacuum]);
    window.dispatchEvent(new StorageEvent("storage", { key: LIVE_PATH_STORE_KEY }));
    await finish("docked");
    expect(loadLivePath(key)).toEqual(newer);
    expect(card.element.livePath).toEqual(newer);
    expect(api).toHaveBeenLastCalledWith("GET", "states/" + vacuum);
    await card.cleanup();
});

it("keeps the legacy append that thins a full path", async () => {
    useHarnessClock();
    const prior = Array.from({ length: LIVE_PATH_MAX_POINTS - 2 }, (_, i): [number, number] => [i, i]);
    saveLivePath(key, { points: prior, vacuumState: "cleaning", seenAt: Date.parse(start) });
    const { card, finish } = await reopenPending();
    const full = loadLivePath(key)!.points;
    expect(full).toHaveLength(LIVE_PATH_MAX_POINTS);
    saveLivePath(key, { points: [...full.filter((_, i) => i % 2 === 0), [300, 300]], vacuumState: "cleaning" });
    await finish("docked");
    expect(loadLivePath(key)?.points).toEqual([
        [200, 200],
        [300, 300],
    ]);
    await card.cleanup();
});

it("revokes the previous preset's pending history before the next hass update", async () => {
    const { card, finish } = await reopenPending(true);
    setPresetIndex(card.element, 1, true);
    await finish("paused");
    expect(card.element.livePathReadFor?.key).toBe(vacuum + "|" + vacuum);
    expect(card.element.livePath?.points).toEqual([]);
    await card.cleanup();
});

it("finishes a lookup inherited from a closing tab without a new hass update", async () => {
    useHarnessClock();
    const hass = withHistory(snapshot(100, start, start), "paused");
    const receiver = await openCard(hass);
    const { card } = await reopenPending();
    await card.cleanup();
    window.dispatchEvent(new StorageEvent("storage", { key: LIVE_PATH_STORE_KEY }));
    await settle(receiver.element, 0);
    expect(receiver.element.livePath?.points).toEqual([
        [100, 100],
        [200, 200],
    ]);
    expect(loadLivePath(key)?.pending).toBeUndefined();
    await receiver.cleanup();
});

function legacyWrite(...xs: number[]) {
    saveLivePath(key, { points: xs.map(x => [x, x]), vacuumState: "cleaning" });
}

it("keeps local movement after a legacy append while waiting for history", async () => {
    const { card, finish, api } = await reopenPending();
    legacyWrite(100, 200, 300);
    const hass = snapshot(400, short, long);
    hass.callApi = api;
    await card.updateHass(hass);
    await finish("docked");
    expect(loadLivePath(key)?.points).toEqual([
        [200, 200],
        [300, 300],
        [400, 400],
    ]);
    await card.cleanup();
});

it("validates the newest legacy append if storage changes during the state request", async () => {
    const { card, finish, api } = await reopenPending();
    legacyWrite(100, 200, 300);
    api.mockImplementationOnce(async () => {
        legacyWrite(100, 200, 300, 400);
        return snapshot(400, short, long).states[vacuum];
    });
    await finish("docked");
    expect(loadLivePath(key)?.points).toEqual([
        [200, 200],
        [300, 300],
        [400, 400],
    ]);
    await card.cleanup();
});

it("retains samples in memory when the continuation cannot be saved", async () => {
    useHarnessClock();
    await points(snapshot(100, start, start));
    const storage = window.localStorage;
    const write = vi.fn(() => {
        throw new Error("quota");
    });
    const mock = vi
        .spyOn(window, "localStorage", "get")
        .mockReturnValue({ ...storage, getItem: storage.getItem.bind(storage), setItem: write });
    try {
        expect(await points(withHistory(snapshot(200, short, short), "paused"))).toEqual([
            [100, 100],
            [200, 200],
        ]);
        expect(write).toHaveBeenCalled();
    } finally {
        mock.mockRestore();
    }
});

it("reads the new preset's attribute from an unchanged camera", async () => {
    useHarnessClock();
    const hass = snapshot(100, start, start);
    hass.states[CAMERA].attributes.alternate = [500, 500];
    const card = await openCard(hass, "attribute");
    setPresetIndex(card.element, 1, true);
    expect(card.element.livePosition?.x).toBe(500);
    await card.cleanup();
});

it("allows a healthy tab to finish after a peer's recorder request failed", async () => {
    const { card, finish } = await reopenPending();
    const hass = snapshot(200, short, short);
    hass.callApi = vi.fn().mockRejectedValue(new Error("offline"));
    await points(hass);
    window.dispatchEvent(new StorageEvent("storage", { key: LIVE_PATH_STORE_KEY }));
    await finish("docked");
    expect(loadLivePath(key)?.points).toEqual([[200, 200]]);
    await card.cleanup();
});

it("dates movement after a missed dock by the new cleaning transition", async () => {
    const { card } = await reopenPending();
    const hass = snapshot(300, long, long);
    hass.callApi = vi.fn().mockReturnValue(new Promise(() => {}));
    await card.updateHass(hass);
    await card.cleanup();
    expect(await points(withHistory(snapshot(400, long, long), "docked", "2026-07-15T09:00:00Z"))).toEqual([
        [300, 300],
        [400, 400],
    ]);
});

it.each(["pause", "reload"])("retains movement after a legacy write across a %s", async mode => {
    const { card, finish, api } = await reopenPending();
    legacyWrite(100, 200, 300);
    const move = snapshot(400, short, short);
    move.callApi = api;
    await card.updateHass(move);
    const next = mode === "pause" ? snapshot(500, long, long, "paused") : snapshot(500, short, short);
    next.callApi = vi
        .fn()
        .mockResolvedValueOnce([[{ entity_id: vacuum, state: "docked", last_changed: middle }]])
        .mockResolvedValue(next.states[vacuum]);
    if (mode === "reload") {
        await card.cleanup();
        await points(next);
    } else {
        await card.updateHass(next);
        await card.cleanup();
    }
    await finish("paused");
    expect(loadLivePath(key)?.points).toEqual([
        [200, 200],
        [300, 300],
        [400, 400],
        [500, 500],
    ]);
    expect(next.callApi).toHaveBeenLastCalledWith("GET", "states/" + vacuum);
});

it("ignores an older vacuum snapshot while inheriting a newer lookup", async () => {
    useHarnessClock();
    let resolve!: (history: unknown) => void;
    const history = new Promise(done => {
        resolve = done;
    });
    const old = snapshot(100, start, start);
    old.callApi = vi.fn().mockReturnValue(history);
    const receiver = await openCard(old);
    const { card } = await reopenPending();
    await card.cleanup();
    window.dispatchEvent(new StorageEvent("storage", { key: LIVE_PATH_STORE_KEY }));
    await receiver.updateHass(snapshot(150, start, start));
    resolve([[{ entity_id: vacuum, state: "docked", last_changed: middle }]]);
    await settle(receiver.element, 0);
    expect(loadLivePath(key)?.points).toEqual([[200, 200]]);
    expect(receiver.element.livePosition).toBeUndefined();
    await receiver.updateHass(snapshot(160, start, start));
    expect(loadLivePath(key)?.points).toEqual([[200, 200]]);
    await receiver.updateHass(snapshot(300, short, short));
    expect(loadLivePath(key)?.points).toEqual([
        [200, 200],
        [300, 300],
    ]);
    await receiver.cleanup();
});

it.each([false, true])("retries legacy validation without fetching the dock again (persisted %s)", async persisted => {
    const { card, finish, api } = await reopenPending();
    legacyWrite(100, 200, 300);
    api.mockRejectedValueOnce(new Error("offline"));
    if (persisted) {
        const move = snapshot(400, short, short);
        move.callApi = api;
        await card.updateHass(move);
    }
    await finish("docked");
    expect(loadLivePath(key)?.points[0]).toEqual([100, 100]);
    const next = snapshot(500, short, long);
    next.callApi = api;
    await card.updateHass(next);
    expect(loadLivePath(key)?.points.map(p => p[0])).toEqual(persisted ? [200, 300, 400, 500] : [200, 300, 500]);
    expect(api.mock.calls.map(call => call[1].split("/")[0])).toEqual(["history", "states", "states"]);
    await card.cleanup();
});

it("waits for the camera to catch up with the new run", async () => {
    useHarnessClock();
    await points(snapshot(100, start, start));
    const hass = withHistory(snapshot(100, short, short), "docked");
    hass.states[CAMERA] = snapshot(100, start, start).states[CAMERA];
    const card = await openCard(hass);
    expect(card.element.livePath?.points).toEqual([]);
    const stillBehind = snapshot(100, short, short);
    stillBehind.states[CAMERA] = hass.states[CAMERA];
    await card.updateHass(stillBehind);
    expect(loadLivePath(key)?.points).toEqual([]);
    await card.updateHass(snapshot(200, short, short));
    expect(loadLivePath(key)?.points).toEqual([[200, 200]]);
    await card.cleanup();
});

it.each([true, false])("records a fresh camera point while the vacuum lags (pending %s)", async pending => {
    const { card, finish } = await reopenPending();
    if (!pending) await finish("docked");
    const lag = snapshot(300, start, start, "docked");
    lag.states[CAMERA] = snapshot(300, short, long).states[CAMERA];
    await card.updateHass(lag);
    expect(loadLivePath(key)?.vacuumState).toBe("cleaning");
    expect(loadLivePath(key)?.seenAt).toBe(Date.parse(short));
    if (pending) await finish("docked");
    await card.updateHass(snapshot(400, short, long));
    expect(loadLivePath(key)?.points).toEqual([
        [200, 200],
        [300, 300],
        [400, 400],
    ]);
    await card.cleanup();
});

it("does not replay a lagging camera after a confirmed dock", async () => {
    const { card, finish } = await reopenPending();
    await finish("docked");
    await card.updateHass(snapshot(300, short, long));
    await card.updateHass(snapshot(200, short, short));
    await card.updateHass(snapshot(400, short, long));
    expect(loadLivePath(key)?.points.map(p => p[0])).toEqual([200, 300, 400]);
    await card.cleanup();
});

it.each(["paused", "docked"])("classifies a camera observation before a missed %s by its own time", async state => {
    useHarnessClock();
    await points(snapshot(100, start, start));
    const hass = withHistory(snapshot(200, short, short), state);
    hass.states[CAMERA] = snapshot(200, start, "2026-07-15T08:00:30Z").states[CAMERA];
    const card = await openCard(hass);
    expect(card.element.livePosition?.x).toBe(state === "paused" ? 200 : undefined);
    await card.updateHass(snapshot(300, short, long));
    expect(loadLivePath(key)?.points.map(p => p[0])).toEqual(state === "paused" ? [100, 200, 300] : [300]);
    await card.cleanup();
});

it("displays local points when both storage and legacy validation fail", async () => {
    const { card, finish, api } = await reopenPending();
    legacyWrite(100, 200, 300);
    const storage = window.localStorage;
    const mock = vi.spyOn(window, "localStorage", "get").mockReturnValue({
        ...storage,
        getItem: storage.getItem.bind(storage),
        setItem: () => {
            throw new Error("quota");
        },
    });
    try {
        const move = snapshot(400, short, long);
        move.callApi = api.mockRejectedValueOnce(new Error("offline"));
        await card.updateHass(move);
        await finish("docked");
        expect(card.element.livePath?.points.at(-1)).toEqual([400, 400]);
    } finally {
        mock.mockRestore();
        await card.cleanup();
    }
});

it("does not import a legacy coordinate known to precede a dock", async () => {
    useHarnessClock();
    await points(snapshot(100, start, start));
    const hass = snapshot(150, short, short);
    hass.states[CAMERA] = snapshot(150, start, "2026-07-15T08:00:30Z").states[CAMERA];
    let resolve!: (history: unknown) => void;
    hass.callApi = vi
        .fn()
        .mockReturnValueOnce(
            new Promise(done => {
                resolve = done;
            }),
        )
        .mockResolvedValue(hass.states[vacuum]);
    const card = await openCard(hass);
    legacyWrite(100, 150);
    resolve([[{ entity_id: vacuum, state: "docked", last_changed: middle }]]);
    await settle(card.element, 0);
    expect(loadLivePath(key)?.points).toEqual([]);
    await card.cleanup();
});

it("restores the camera marker when a peer confirms a pause", async () => {
    useHarnessClock();
    const hass = snapshot(200, start, "2026-07-15T08:00:30Z");
    hass.callApi = vi.fn().mockReturnValue(new Promise(() => {}));
    const receiver = await openCard(hass);
    const saved = loadLivePath(key)!;
    saveLivePath(key, {
        ...saved,
        pending: {
            start: Date.parse(start),
            end: Date.parse(short),
            samples: [[200, 200, Date.parse("2026-07-15T08:00:30Z")]],
        },
    });
    window.dispatchEvent(new StorageEvent("storage", { key: LIVE_PATH_STORE_KEY }));
    saveLivePath(key, saved);
    window.dispatchEvent(new StorageEvent("storage", { key: LIVE_PATH_STORE_KEY }));
    expect(receiver.element.livePosition?.x).toBe(200);
    await receiver.cleanup();
});

it.each([
    ["start and end", 8.7e15, 8.8e15],
    ["end", Date.parse(start), 8.8e15],
])("starts afresh when the stored lookup's %s cannot be a date", async (_name, from, end) => {
    useHarnessClock();
    window.localStorage.setItem(
        LIVE_PATH_STORE_KEY,
        JSON.stringify({
            [key]: { points: [[100, 100]], vacuumState: "cleaning", pending: { start: from, end, samples: [] } },
        }),
    );
    const hass = withHistory(snapshot(200, long, long), "docked");
    expect(await points(hass)).toEqual([[200, 200]]);
    expect(hass.callApi).not.toHaveBeenCalled();
    expect(loadLivePath(key)?.pending).toBeUndefined();
});
