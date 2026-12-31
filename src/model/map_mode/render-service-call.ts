import { evaluateJinjaTemplate, normalizeJinjaQuotes, replaceInTarget } from "../../templating";
import { HomeAssistantFixed } from "../../types/fixes";
import { Modifier } from "./modifier";
import { ServiceCall } from "./service-call";

/**
 * Renders the data of an `evaluate_data_as_template` call through Home Assistant's template engine.
 * A failed evaluation throws: sending the unevaluated `{{ }}` text to the vacuum would be wrong, and
 * the caller reports the failure instead of doing nothing. A call without data is returned as it is.
 */
export async function renderServiceCall(hass: HomeAssistantFixed, serviceCall: ServiceCall): Promise<ServiceCall> {
    if (!serviceCall.serviceData) return serviceCall;
    const template = normalizeJinjaQuotes(JSON.stringify(serviceCall.serviceData));
    let output: string | Record<string, unknown>;
    try {
        output = await evaluateJinjaTemplate(hass, template);
    } catch (e) {
        console.error("Failed to evaluate template", serviceCall.serviceData, e);
        throw e;
    }
    try {
        const serviceData = typeof output === "string" ? JSON.parse(output) : output;
        replaceInTarget(serviceData, v =>
            v.endsWith(Modifier.JSONIFY_JINJA) ? JSON.parse(v.replace(Modifier.JSONIFY_JINJA, "")) : v,
        );
        return new ServiceCall(serviceCall.domain, serviceCall.service, serviceData, serviceCall.target);
    } catch (e) {
        console.error("Failed to parse template output", output);
        throw e;
    }
}
