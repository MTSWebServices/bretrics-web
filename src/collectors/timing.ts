import type { Metrics } from "../interfaces/IMetric.js";

export type Collector = (report: (metrics: Metrics) => void) => (() => void) | undefined;

export const collectDom: Collector = (report) => {
    const count = (): void => {
        // eslint-disable-next-line camelcase, @typescript-eslint/naming-convention -- Prometheus metric.
        report({ elements_count: document.getElementsByTagName("*").length });
    };
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", count, { once: true });
    } else {
        queueMicrotask(count);
    }
    return void 0;
};

const afterLoad = (read: () => Metrics): Collector => (report) => {
    if (typeof window.performance === "undefined" || typeof window.performance.getEntriesByType !== "function") {
        return void 0;
    }
    // LoadEventEnd is populated only after the load handlers have returned.
    const schedule = (): void => {
        window.setTimeout(() => report(read()), 0);
    };
    if (document.readyState === "complete") {
        schedule();
    } else {
        window.addEventListener("load", schedule, { once: true });
    }
    return void 0;
};

/* eslint-disable camelcase, @typescript-eslint/naming-convention -- Prometheus metric names. */
export const collectNavigation = afterLoad((): Metrics => {
    const [entry] = window.performance.getEntriesByType("navigation");
    if (typeof PerformanceNavigationTiming === "undefined" || !(entry instanceof PerformanceNavigationTiming)) {
        return {};
    }
    const tlsStart = entry.secureConnectionStart;
    return {
        dom_content_loaded: entry.domContentLoadedEventEnd,
        page_load_time: entry.loadEventEnd,
        dns_duration: entry.domainLookupEnd - entry.domainLookupStart,
        tcp_duration: (tlsStart || entry.connectEnd) - entry.connectStart,
        tls_duration: tlsStart ? entry.connectEnd - tlsStart : 0
    };
});

export const collectResources = afterLoad(() => {
    const resources = window.performance.getEntriesByType("resource");
    let bytes = 0;
    for (const entry of resources) {
        if ("transferSize" in entry && typeof entry.transferSize === "number") {
            bytes += entry.transferSize;
        }
    }
    return { resources_count: resources.length, resources_transfer_size: bytes };
});

export const observeLongTasks: Collector = (report) => {
    if (typeof PerformanceObserver === "undefined" || !Array.isArray(PerformanceObserver.supportedEntryTypes) ||
        !PerformanceObserver.supportedEntryTypes.includes("longtask")) {
        return void 0;
    }
    const observer = new PerformanceObserver((list) => {
        const tasks = list.getEntries();
        report({
            long_tasks_count: tasks.length,
            long_tasks_duration: tasks.reduce((sum, entry) => sum + entry.duration, 0)
        });
    });
    observer.observe({ type: "longtask" });
    return () => observer.disconnect();
};
/* eslint-enable camelcase, @typescript-eslint/naming-convention */
