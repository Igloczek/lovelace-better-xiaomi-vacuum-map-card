import { ConditionalObjectConfig, ConditionConfig, VariablesStorage } from "./types/types";
import { HomeAssistantFixed } from "./types/fixes";

export function isConditionMet(
    condition: ConditionConfig,
    internalVariables: VariablesStorage,
    hass: HomeAssistantFixed | undefined,
): boolean {
    // No source, or a source without a value: undefined, which no `value` (not even `false` or `0`)
    // and no numeric comparison matches.
    let currentValue: unknown = undefined;
    if (condition.internal_variable && condition.internal_variable in internalVariables) {
        currentValue = internalVariables[condition.internal_variable];
    } else if (condition.entity) {
        // A removed or not-yet-loaded entity (or no hass yet) has no state: its value is unknown, so
        // a `value` condition is not met and a `value_not` condition is.
        const entity = hass?.states[condition.entity];
        currentValue = condition.attribute ? entity?.attributes?.[condition.attribute] : entity?.state;
    }
    const { value, value_not, above, below } = condition;
    if (value === undefined && value_not === undefined && above === undefined && below === undefined) return false;
    // Every operator on the condition must hold, so `above: 20, below: 80` is a range.
    // Loose on purpose: a state is a string and the YAML value may be a number (`value: 1`).
    // oxlint-disable-next-line eqeqeq
    if (value !== undefined && !(currentValue == value)) return false;
    // oxlint-disable-next-line eqeqeq
    if (value_not !== undefined && !(currentValue != value_not)) return false;
    if (above !== undefined || below !== undefined) {
        // As Home Assistant's numeric_state condition: a value that is not a number (unavailable,
        // unknown, a blank state, a boolean or null) never meets a numeric comparison.
        const number = numericValue(currentValue);
        if (number === undefined) return false;
        if (above !== undefined && !(number > Number(above))) return false;
        if (below !== undefined && !(number < Number(below))) return false;
    }
    return true;
}

/** A finite number, or a non-blank string that parses to one; anything else is not a number. */
function numericValue(value: unknown): number | undefined {
    if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
    if (typeof value !== "string" || value.trim() === "") return undefined;
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
}

export function areConditionsMet(
    config: ConditionalObjectConfig,
    internalVariables: VariablesStorage,
    hass: HomeAssistantFixed | undefined,
): boolean {
    return (config.conditions ?? []).every(condition => isConditionMet(condition, internalVariables, hass));
}
