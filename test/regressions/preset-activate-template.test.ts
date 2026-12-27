import { expect, it, vi } from "vitest";
import { ACTIVITY_BUSY_DELAY_MS, ACTIVITY_NO_ANSWER_MS, beginActivity } from "../../src/card/control-activity";

import { executePresetsActivation, openNextPreset, openPreviousPreset } from "../../src/card/presets";
import type { XiaomiVacuumMapCardConfig } from "../../src/types/types";
import { fixtureConfig, fixtureHass, loadSyntheticFixture, mountCard, settle, useHarnessClock } from "../harness";

const config = (overrides: Record<string, unknown> = {}): XiaomiVacuumMapCardConfig =>
    ({
        ...fixtureConfig(loadSyntheticFixture()),
        tiles: [],
        icons: [],
        persist_map_view: false,
        ...overrides,
    }) as unknown as XiaomiVacuumMapCardConfig;

async function activate(message: Record<string, unknown>) {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    hass.connection.subscribeMessage = vi.fn(async (callback: (message: unknown) => void) => {
        callback(message);
        return () => undefined;
    }) as never;
    const activation = {
        service: "test.activate",
        evaluate_data_as_template: true,
        service_data: { floor: "{{ 1 + 1 }}" },
    };
    const card = await mountCard(config({ preset_name: "Upstairs", activate: activation }), hass);
    executePresetsActivation(card.element);
    await settle(card.element);
    return { card, calls: vi.mocked(hass.callService).mock.calls };
}

it("sends the rendered data of a templated activation", async () => {
    const { calls } = await activate({ result: { floor: 2 } });
    expect(calls).toHaveLength(1);
    expect(calls[0].slice(0, 3)).toEqual(["test", "activate", { floor: 2 }]);
});

it("sends nothing and reports a template that fails to render", async () => {
    const { card, calls } = await activate({ error: "bad template", level: "ERROR" });
    expect(calls).toHaveLength(0);
    expect(card.element.actionFeedback.message).toMatchObject({ tone: "failure", reason: "bad template" });
});

it("reports malformed rendered JSON without dispatching", async () => {
    const { card, calls } = await activate({ result: '{"floor":' });
    expect(calls).toHaveLength(0);
    expect(card.element.actionFeedback.message?.tone).toBe("failure");
});

it.each([{ result: { floor: 1 } }, { error: "late failure", level: "ERROR" }])(
    "activates the new preset once and ignores the previous render (%j)",
    async late => {
        useHarnessClock();
        const hass = fixtureHass(loadSyntheticFixture());
        const renders: { reply: (message: unknown) => void; template: string }[] = [];
        hass.connection.subscribeMessage = vi.fn(async (reply, { template }) => {
            renders.push({ reply, template });
            return () => undefined;
        }) as never;
        const activation = {
            service: "test.activate",
            evaluate_data_as_template: true,
            service_data: { floor: "{{ states('[[entity_id]]') }}" },
            target: { entity_id: "[[entity_id]]" },
        };
        const second = config({
            preset_name: "Second",
            entity: "vacuum.second",
            activate_on_switch: true,
            activate: activation,
        });
        const card = await mountCard(
            config({
                preset_name: "First",
                activate: activation,
                additional_presets: [second],
            }),
            hass,
        );
        executePresetsActivation(card.element);
        executePresetsActivation(card.element);
        expect(renders).toHaveLength(1);
        openNextPreset(card.element);
        expect(renders).toHaveLength(2);
        executePresetsActivation(card.element);
        expect(renders).toHaveLength(2);
        expect(renders[1].template).toContain("{{ states('vacuum.second') }}");
        renders[1].reply({ result: '{"floor":2}' });
        await settle(card.element);
        expect(hass.callService).toHaveBeenCalledWith(
            "test",
            "activate",
            { floor: 2 },
            { entity_id: "vacuum.second" },
            false,
        );
        const announcement = card.element.activityAnnouncement;
        expect(announcement).toContain("Second");
        renders[0].reply(late);
        await settle(card.element);
        expect(hass.callService).toHaveBeenCalledTimes(1);
        expect(card.element.activityAnnouncement).toBe(announcement);
        expect(card.element.actionFeedback.message).toBeFalsy();
    },
);

it("discards the first render even when switching back without another activation", async () => {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    let reply!: (message: unknown) => void;
    hass.connection.subscribeMessage = vi.fn(async callback => {
        reply = callback;
        return () => undefined;
    }) as never;
    const card = await mountCard(
        config({
            preset_name: "First",
            activate: { service: "test.activate", evaluate_data_as_template: true, service_data: { floor: "{{ 1 }}" } },
            additional_presets: [config({ preset_name: "Second" })],
        }),
        hass,
    );
    executePresetsActivation(card.element);
    openNextPreset(card.element);
    openPreviousPreset(card.element);
    reply({ result: { floor: 1 } });
    await settle(card.element);
    expect(hass.callService).not.toHaveBeenCalled();
});

it.each([false, true])(
    "reports a dispatched call's failure after switching presets (templated: %s)",
    async templated => {
        useHarnessClock();
        const hass = fixtureHass(loadSyntheticFixture());
        hass.connection.subscribeMessage = vi.fn(async callback => {
            callback({ result: { floor: 1 } });
            return () => undefined;
        }) as never;
        let rejectFirst!: (error: Error) => void;
        vi.mocked(hass.callService).mockImplementationOnce(
            () =>
                new Promise<never>((_, reject) => {
                    rejectFirst = reject;
                }),
        );
        const card = await mountCard(
            config({
                preset_name: "First",
                activate: {
                    service: "test.first",
                    evaluate_data_as_template: templated,
                    service_data: { floor: templated ? "{{ 1 }}" : 1 },
                },
                additional_presets: [
                    config({
                        preset_name: "Second",
                        activate_on_switch: true,
                        activate: { service: "test.second" },
                    }),
                ],
            }),
            hass,
        );
        executePresetsActivation(card.element);
        await settle(card.element);
        const calls = vi.mocked(hass.callService).mock.calls;
        expect(calls[0].slice(0, 3)).toEqual(["test", "first", { floor: 1 }]);
        openNextPreset(card.element);
        await settle(card.element);
        expect(calls.map(call => call[1])).toEqual(["first", "second"]);
        rejectFirst(new Error("Floor unavailable"));
        await settle(card.element);
        expect(card.element.actionFeedbackPlace).toEqual({ kind: "previous-preset" });
        expect(card.shadowRoot.querySelector(".map-feedback")?.textContent).toContain("Couldn't activate First");
        expect(card.element.actionFeedback.message).toMatchObject({
            tone: "failure",
            title: "Couldn't activate First",
            reason: "Floor unavailable",
        });
        const pill = card.shadowRoot.querySelector<HTMLElement>(".map-feedback")!;
        expect(pill.tabIndex).toBe(0);
        expect(pill.getAttribute("aria-hidden")).not.toBe("true");
        pill.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
        await settle(card.element);
        expect(card.element.actionFeedback.expanded).toBe(true);
        expect(pill.getAttribute("aria-expanded")).toBe("true");
        expect(calls).toHaveLength(2);
    },
);

async function pendingActivation() {
    useHarnessClock();
    const hass = fixtureHass(loadSyntheticFixture());
    let reply!: (message: unknown) => void;
    hass.connection.subscribeMessage = vi.fn(async callback => {
        reply = callback;
        return () => undefined;
    }) as never;
    const first = config({
        preset_name: "First",
        activate: { service: "test.first", evaluate_data_as_template: true, service_data: { floor: "{{ 1 }}" } },
        additional_presets: [config({ preset_name: "Second" })],
    });
    const { element } = await mountCard(first, hass);
    executePresetsActivation(element);
    return { element, hass, first, finish: () => reply({ result: { floor: 1 } }) };
}

it.each(["replace", "disconnect"])("drops a pending render on %s", async change => {
    const { element, hass, first, finish } = await pendingActivation();
    if (change === "replace") element.setConfig({ ...first, activate: { service: "test.replacement" } });
    else element.remove();
    finish();
    await settle(element);
    expect(hass.callService).not.toHaveBeenCalled();
});

it.each(["busy", "success"])("clears the old preset's %s announcement on switch", async state => {
    const { element, finish } = await pendingActivation();
    if (state === "success") finish();
    else await vi.advanceTimersByTimeAsync(ACTIVITY_BUSY_DELAY_MS);
    await settle(element);
    expect(element.activityAnnouncement).toContain("First");
    openNextPreset(element);
    expect(element.activityAnnouncement).toBe("");
});

it("keeps a different control's identical announcement on switch", async () => {
    const { element } = await pendingActivation();
    await vi.advanceTimersByTimeAsync(ACTIVITY_BUSY_DELAY_MS);
    beginActivity(element, { kind: "control", key: "another" }, { variant: "control", name: "First" });
    await vi.advanceTimersByTimeAsync(ACTIVITY_BUSY_DELAY_MS);
    openNextPreset(element);
    expect(element.activityAnnouncement).toContain("First");
});

it("suppresses a dispatched activation on return until the no-answer timeout", async () => {
    const { element, hass, finish } = await pendingActivation();
    vi.mocked(hass.callService).mockImplementationOnce(() => new Promise<never>(() => undefined));
    finish();
    await settle(element);
    expect(hass.callService).toHaveBeenCalledTimes(1);
    openNextPreset(element);
    openPreviousPreset(element);
    executePresetsActivation(element);
    expect(hass.connection.subscribeMessage).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(ACTIVITY_NO_ANSWER_MS);
    executePresetsActivation(element);
    expect(hass.connection.subscribeMessage).toHaveBeenCalledTimes(2);
});

it("retires the first success announcement when a retry is cancelled before the busy delay", async () => {
    const { element, finish } = await pendingActivation();
    finish();
    await settle(element);
    expect(element.activityAnnouncement).toContain("First");
    executePresetsActivation(element);
    openNextPreset(element);
    expect(element.activityAnnouncement).toBe("");
});

it.each([false, true])(
    "measures the no-answer window from dispatch after a slow render (switch: %s)",
    async switched => {
        const { element, hass, finish } = await pendingActivation();
        vi.mocked(hass.callService).mockImplementationOnce(() => new Promise<never>(() => undefined));
        await vi.advanceTimersByTimeAsync(5000);
        finish();
        await settle(element);
        if (switched) {
            openNextPreset(element);
            openPreviousPreset(element);
        }
        await vi.advanceTimersByTimeAsync(ACTIVITY_NO_ANSWER_MS - 1000);
        expect(element.actionFeedback.message).toBeFalsy();
        executePresetsActivation(element);
        expect(hass.connection.subscribeMessage).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1000);
        executePresetsActivation(element);
        expect(hass.connection.subscribeMessage).toHaveBeenCalledTimes(2);
    },
);

it.each(["map", "preset"])("keeps historical rejections independent of the current %s action", async action => {
    const { element, hass, first, finish } = await pendingActivation();
    let reject!: (error: Error) => void;
    vi.mocked(hass.callService).mockImplementationOnce(
        () =>
            new Promise<never>((_, fail) => {
                reject = fail;
            }),
    );
    finish();
    await settle(element);
    element.setConfig({
        ...first,
        additional_presets: [config({ preset_name: "Second", activate: { service: "test.second" } })],
    });
    openNextPreset(element);
    const run = action === "map" ? beginActivity(element, { kind: "map" }, { variant: "run" }) : undefined;
    if (!run) {
        vi.mocked(hass.callService).mockRejectedValueOnce(new Error("Second error"));
        executePresetsActivation(element);
        await settle(element);
    }
    reject(new Error("First error"));
    await settle(element);
    run?.accepted();
    const message = element.actionFeedback.message;
    expect(message?.reason).toContain("First error");
    if (!run) {
        expect(message?.title).toContain("Second");
        expect(message?.reason).toContain("Second error");
        expect(element.actionFeedbackPlace).toEqual({ kind: "control", key: "preset" });
    }
});

it("keeps the dispatch guard when a configuration update moves the preset", async () => {
    const { element, hass, first, finish } = await pendingActivation();
    vi.mocked(hass.callService).mockImplementationOnce(() => new Promise<never>(() => undefined));
    finish();
    await settle(element);
    element.setConfig(
        config({
            preset_name: "Second",
            additional_presets: [config({ preset_name: "First", activate: first.activate })],
        }),
    );
    openNextPreset(element);
    expect(element.currentPreset?.preset_name).toBe("First");
    executePresetsActivation(element);
    expect(hass.connection.subscribeMessage).toHaveBeenCalledTimes(1);
});

it.each(["current", "historical", "waiting"])(
    "keeps the earlier rejection when the second activation is %s",
    async state => {
        useHarnessClock();
        const hass = fixtureHass(loadSyntheticFixture());
        const rejects: ((error: Error) => void)[] = [];
        vi.mocked(hass.callService).mockImplementation(() => new Promise<never>((_, reject) => rejects.push(reject)));
        const { element } = await mountCard(
            config({
                preset_name: "First",
                activate: { service: "test.first" },
                additional_presets: [
                    config({ preset_name: "Second", activate_on_switch: true, activate: { service: "test.second" } }),
                    config({ preset_name: "Third" }),
                ],
            }),
            hass,
        );
        executePresetsActivation(element);
        if (state === "waiting") await vi.advanceTimersByTimeAsync(1000);
        openNextPreset(element);
        if (state === "historical") openNextPreset(element);
        if (state === "waiting") await vi.advanceTimersByTimeAsync(ACTIVITY_NO_ANSWER_MS - 2000);
        rejects[0](new Error("First error"));
        await settle(element);
        if (state === "waiting") await vi.advanceTimersByTimeAsync(2100);
        else rejects[1](new Error("Second error"));
        await settle(element);
        const message = element.actionFeedback.message;
        expect(message?.reason).toContain("First error");
        if (state !== "waiting") expect(message?.reason).toContain("Second error");
        expect(element.actionFeedbackPlace?.kind).toBe(state === "current" ? "control" : "previous-preset");
        if (state === "current") {
            element.shadowRoot!.querySelector<HTMLElement>(".preset-label-wrapper")!.click();
            await settle(element);
            expect(element.actionFeedback.expanded).toBe(true);
            expect(element.actionFeedback.message?.reason).toContain("First error");
            expect(hass.callService).toHaveBeenCalledTimes(2);
        }
    },
);

it.each([true, false])(
    "preserves a waiting notice and an older rejection until the answer (waiting first: %s)",
    async waitingFirst => {
        useHarnessClock();
        const hass = fixtureHass(loadSyntheticFixture());
        let rejectFirst!: (error: Error) => void;
        let acceptSecond!: () => void;
        hass.callService = vi
            .fn()
            .mockImplementationOnce(
                () =>
                    new Promise<never>((_, reject) => {
                        rejectFirst = reject;
                    }),
            )
            .mockImplementationOnce(
                () =>
                    new Promise<void>(resolve => {
                        acceptSecond = resolve;
                    }),
            ) as never;
        const { element } = await mountCard(
            config({
                preset_name: "First",
                activate: { service: "test.first" },
                additional_presets: [
                    config({ preset_name: "Second", activate_on_switch: true, activate: { service: "test.second" } }),
                ],
            }),
            hass,
        );
        executePresetsActivation(element);
        openNextPreset(element);
        await vi.advanceTimersByTimeAsync(ACTIVITY_NO_ANSWER_MS + (waitingFirst ? 500 : -500));
        rejectFirst(new Error("First error"));
        await settle(element);
        if (!waitingFirst) await vi.advanceTimersByTimeAsync(1000);
        expect(element.actionFeedback.message?.reason).toContain("First error");
        expect(element.actionFeedback.message?.reason).toContain("Second: still waiting");
        acceptSecond();
        await settle(element);
        expect(element.actionFeedback.message?.reason).toBe("First error");
    },
);
