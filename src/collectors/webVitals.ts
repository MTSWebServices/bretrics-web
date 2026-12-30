import { type Metric, onCLS, onFCP, onINP, onLCP, onTTFB } from "web-vitals";

export const observeWebVitals = (report: (metric: Metric) => void): void => {
    if (typeof addEventListener !== "function" || typeof window.performance === "undefined" ||
        typeof window.performance.getEntriesByType !== "function") {
        return;
    }
    onLCP(report);
    onCLS(report);
    onFCP(report);
    onINP(report);
    onTTFB(report);
};
