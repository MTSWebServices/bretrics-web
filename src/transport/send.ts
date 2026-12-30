import type { Metrics } from "../interfaces/IMetric.js";

export const send = (apiPath: string, metrics: Metrics): void => {
    if (!Object.keys(metrics).length) {
        return;
    }
    let end = apiPath.length;
    while (end > 0 && apiPath[end - 1] === "/") {
        end -= 1;
    }
    const path = `${apiPath.slice(0, end)}/send-metrics/metrics`;
    const body = JSON.stringify(metrics);
    if (typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon(path, body);
    } else {
        // Do not feed a failed telemetry request back into unhandledrejection monitoring.
        void fetch(path, { body, method: "POST", keepalive: true }).catch(() => void 0);
    }
};
