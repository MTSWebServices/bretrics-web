import type { IMetric, MetricLabels, Metrics } from "../interfaces/IMetric.js";
import type { IBretricsConfig } from "../interfaces/IBretricsConfig.js";
import { normalizePath } from "./normalizePath.js";

const metricName = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/u;
const labelName = /^[a-zA-Z_][a-zA-Z0-9_]*$/u;
const maxLabelLength = 256;

const validLabels = (labels: MetricLabels): MetricLabels => Object.fromEntries(
    Object.entries(labels).filter(([name, value]) => {
        if (!labelName.test(name) || name.startsWith("__")) {
            return false;
        }
        return typeof value === "string" ? value.length <= maxLabelLength : Number.isFinite(value);
    })
);

const metricLabels = (defaults: MetricLabels, local: MetricLabels, config: IBretricsConfig): MetricLabels => {
    const labels = { ...defaults, ...validLabels(local) };
    if (typeof local.path === "string") {
        delete labels.path;
        try {
            Object.assign(labels, validLabels({ path: normalizePath(local.path, config.normalizePath) }));
        } catch (error) {
            config.onError?.(error);
        }
    }
    return labels;
};

export const prepareData = (
    metrics: Record<string, IMetric | number | null>,
    labels: MetricLabels,
    config: IBretricsConfig = {}
): Metrics => {
    const defaults = validLabels(labels);
    const hasDefaults = Object.keys(defaults).length > 0;
    const result: Metrics = {};
    for (const [name, metric] of Object.entries(metrics)) {
        const value = typeof metric === "number" ? metric : metric?.value;
        if (metric !== null && metricName.test(name) && !name.startsWith("__") &&
            typeof value === "number" && Number.isFinite(value)) {
            if (typeof metric === "number") {
                result[name] = hasDefaults ? { value, labels: defaults } : value;
            } else {
                result[name] = { value, labels: metricLabels(defaults, metric.labels ?? {}, config) };
            }
        }
    }
    return result;
};
