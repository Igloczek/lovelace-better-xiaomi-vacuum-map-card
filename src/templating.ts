import { KeyReplacer, ReplacedKey, VariablesStorage } from "./types/types";
import { Modifier } from "./model/map_mode/modifier";
import { HomeAssistantFixed } from "./types/fixes";

const JINJA_TEMPLATE_TIMEOUT_MS = 10000;

/**
 * Renders a template once through Home Assistant and settles with the first result. A template
 * error rejects instead of waiting forever: without `report_errors` Home Assistant only logs the
 * error and never answers, which left the run button doing nothing at all.
 */
export async function evaluateJinjaTemplate(
    hass: HomeAssistantFixed,
    template: string,
): Promise<string | Record<string, unknown>> {
    return new Promise((resolve, reject) => {
        let settled = false;
        let unsubscribe: (() => Promise<void> | void) | undefined;
        const finish = (settle: () => void): void => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            settle();
            void Promise.resolve(unsubscribe?.()).catch(() => undefined);
        };
        const timeout = setTimeout(
            () => finish(() => reject(new Error("Template evaluation timed out"))),
            JINJA_TEMPLATE_TIMEOUT_MS,
        );
        hass.connection
            .subscribeMessage(
                (msg: { result?: string | Record<string, unknown>; error?: string; level?: string }) => {
                    if (msg.error !== undefined) {
                        // Warnings (an undefined variable, for example) still render a result.
                        if (msg.level === "ERROR") finish(() => reject(new Error(msg.error)));
                        return;
                    }
                    finish(() => resolve(msg.result as string | Record<string, unknown>));
                },
                { type: "render_template", template: template, report_errors: true },
            )
            .then(
                unsub => {
                    unsubscribe = unsub;
                    if (settled) void Promise.resolve(unsub()).catch(() => undefined);
                },
                e => finish(() => reject(e instanceof Error ? e : new Error(e?.message ?? String(e)))),
            );
    });
}

/**
 * The service data is evaluated as one JSON document, so the Jinja code inside `{{ }}` and `{% %}`
 * arrives JSON-escaped: a room id from `[[selection]]` becomes `[\"13\"]`, a syntax error in Jinja.
 * The code inside the delimiters never reaches the JSON output (only what it renders does), so it is
 * JSON-unescaped back to the code the user wrote. This also keeps `'[\"13\"]'|from_json` valid: the
 * double quotes inside a single-quoted Jinja string stay plain double quotes. Text outside the
 * delimiters is untouched.
 */
export function normalizeJinjaQuotes(template: string): string {
    return template.replace(/\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/g, block => {
        try {
            return JSON.parse(`"${block}"`) as string;
        } catch {
            return block;
        }
    });
}

export function replaceInTarget(target: Record<string, unknown>, keyReplacer: KeyReplacer): void {
    for (const [key, value] of Object.entries(target)) {
        // A `null` value is not a container: a registry entry without an icon of its own stores
        // `null`, and `Object.entries(null)` used to throw and reject the whole tile list.
        if (value === null) {
            continue;
        }
        if (typeof value === "object") {
            replaceInTarget(value as Record<string, unknown>, keyReplacer);
        } else if (typeof value === "string") {
            target[key] = keyReplacer(value);
        }
    }
}

export function getReplacedValue(value: string, variables: VariablesStorage): ReplacedKey {
    const vars = Object.fromEntries(Object.entries(variables ?? {}).map(([k, v]) => [`[[${k}]]`, v]));
    const fullValueReplacer = (v: string): ReplacedKey | null => (v in vars ? vars[v] : null);
    return fullValueReplacer(value) ?? replaceInStr(value, vars, fullValueReplacer);
}

export function replaceInStr(
    value: string,
    variables: VariablesStorage,
    kr: (key: string) => ReplacedKey | null,
): ReplacedKey {
    let output = value;
    Object.keys(variables).forEach(tv => {
        let replaced = kr(tv);
        if (typeof replaced === "object") {
            replaced = JSON.stringify(replaced);
        }
        output = output.replaceAll(tv, () => `${replaced}`);
    });
    if (output.endsWith(Modifier.JSONIFY)) {
        const text = output.replace(Modifier.JSONIFY, "");
        try {
            return JSON.parse(text);
        } catch {
            throw new InvalidJsonError(text);
        }
    }
    return output;
}

/** A `|[[jsonify]]` value that is not JSON once its variables are filled in. */
export class InvalidJsonError extends Error {
    constructor(readonly text: string) {
        super(`Not valid JSON: ${text}`);
        this.name = "InvalidJsonError";
    }
}

export function getFilledTemplate(
    template: Record<string, unknown>,
    ...variablesStorages: VariablesStorage[]
): ReplacedKey {
    const target = JSON.parse(JSON.stringify(template));
    let variables: VariablesStorage = {};
    for (const variablesStorage of variablesStorages) {
        variables = { ...variablesStorage, ...variables };
    }
    const keyReplacer = (v: string) => getReplacedValue(v, variables);
    replaceInTarget(target, keyReplacer);
    return target;
}
