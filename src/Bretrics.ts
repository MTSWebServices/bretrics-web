import {
    type Collector,
    collectDom,
    collectNavigation,
    collectResources,
    observeLongTasks
} from "./collectors/timing.js";
import { type ITimer, startTimer } from "./utils/timer.js";
import type { MetricLabels, Metrics } from "./interfaces/IMetric.js";
import { browserLabels, detectDevice } from "./utils/labels.js";
import type { IBretricsConfig } from "./interfaces/IBretricsConfig.js";
import type { Metric } from "web-vitals";
import { normalizePath } from "./utils/normalizePath.js";
import { observeErrors } from "./collectors/errors.js";
import { observeWebVitals } from "./collectors/webVitals.js";
import { prepareData } from "./utils/prepareData.js";
import { send } from "./transport/send.js";

const isBrowser = (): boolean => typeof window !== "undefined" && typeof document !== "undefined" &&
    typeof navigator !== "undefined";

export class Bretrics {

    public apiPath: string = "/bretrics";

    public labels: MetricLabels = {};

    private config: IBretricsConfig = {};

    private sample?: number;

    private defaultLabelsRequested = false;

    private page?: string;

    private vitalsRequested = false;

    private vitalsStarted = false;

    private documentRoute?: { path?: string };

    private readonly requested = new Set<Collector>();

    private readonly active = new Map<Collector, ReturnType<Collector>>();

    private automaticLabels: MetricLabels = {};

    public setup (config: IBretricsConfig): this {
        const { sampleRate } = config;
        if (typeof sampleRate !== "undefined" && (!Number.isFinite(sampleRate) || sampleRate < 0 || sampleRate > 1)) {
            throw new RangeError("sampleRate must be between 0 and 1");
        }
        this.apiPath = config.apiPath ?? this.apiPath;
        this.config = {
            ...this.config,
            ...config,
            defaultLabels: { ...this.config.defaultLabels, ...config.defaultLabels }
        };
        if (config.labels) {
            this.setLabels(config.labels);
        }
        this.updateMonitoring();
        return this;
    }

    public enable (): this {
        return this.setup({ enabled: true });
    }

    public disable (): this {
        return this.setup({ enabled: false });
    }

    public isEnabled (): boolean {
        const { enabled = true, sampleRate = 1 } = this.config;
        if (!enabled || !isBrowser() || sampleRate === 0) {
            return false;
        }
        // Reuse the same draw for all collectors and for subsequent enable() calls.
        return sampleRate === 1 || (this.sample ??= Math.random()) < sampleRate;
    }

    public sendMetrics (metrics: Metrics): this {
        if (this.isEnabled()) {
            this.sendToMicroservice(metrics);
        }
        return this;
    }

    public startTimer (name: string, labels?: MetricLabels): ITimer {
        const enabled = this.isEnabled();
        return startTimer((value) => {
            if (enabled) {
                this.sendMetrics({ [name]: labels ? { value, labels } : value });
            }
        });
    }

    public measure<T> (name: string, task: () => T, labels?: MetricLabels): T {
        const timer = this.startTimer(name, labels);
        try {
            const result = task();
            if (result instanceof Promise) {
                void result.then(timer.stop, timer.stop);
            } else {
                timer.stop();
            }
            return result;
        } catch (error) {
            timer.stop();
            throw error;
        }
    }

    public setLabels (labels: MetricLabels): this {
        this.labels = { ...this.labels, ...labels };
        if (typeof labels.path === "string") {
            this.page = labels.path;
        }
        return this;
    }

    /** Pass no argument to resume reading the current route from the router or location. */
    public setPage (path?: string): this {
        this.page = path;
        if (this.isEnabled()) {
            this.updatePath();
        }
        return this;
    }

    public useDefaultLabels (): this {
        this.defaultLabelsRequested = true;
        this.updateMonitoring();
        return this;
    }

    public sendWebVitalsMetrics (): this {
        this.vitalsRequested = true;
        this.updateMonitoring();
        return this;
    }

    public useDefaultMonitoring (): this {
        this.requested.add(collectDom);
        return this.useDefaultLabels().sendWebVitalsMetrics();
    }

    public useNavigationTiming (): this {
        return this.register(collectNavigation);
    }

    public useResourceTiming (): this {
        return this.register(collectResources);
    }

    public useLongTasks (): this {
        return this.register(observeLongTasks);
    }

    public useErrorMonitoring (): this {
        return this.register(observeErrors);
    }

    protected sendWebVitals (metric: Metric): void {
        this.sendDocumentMetrics({ [metric.name.toLowerCase()]: metric.value });
    }

    protected sendToMicroservice (metrics: Metrics, documentMetric = false): void {
        if (!documentMetric) {
            this.updatePath();
        }
        send(this.apiPath, this.prepareData(metrics, documentMetric));
    }

    protected prepareData (metrics: Metrics, documentMetric = false): Metrics {
        const labels = { ...this.labels };
        if (documentMetric) {
            delete labels.path;
            if (this.config.defaultLabels?.path !== false && typeof this.documentRoute?.path === "string") {
                labels.path = this.documentRoute.path;
            }
        }
        return prepareData(metrics, labels, this.config);
    }

    // eslint-disable-next-line @typescript-eslint/class-methods-use-this -- Override point for custom device detection.
    protected getDeviceType (): string {
        return detectDevice(navigator.userAgent);
    }

    private sendDocumentMetrics (metrics: Metrics): void {
        if (this.isEnabled()) {
            this.sendToMicroservice(metrics, true);
        }
    }

    private updatePath (): void {
        if (typeof this.page !== "string" &&
            (!this.defaultLabelsRequested || this.config.defaultLabels?.path === false)) {
            delete this.labels.path;
            return;
        }
        try {
            const path = this.page ?? (this.config.getPagePath ? this.config.getPagePath() : window.location.pathname);
            this.labels.path = normalizePath(path, this.config.normalizePath);
        } catch (error) {
            // Never substitute the raw URL when the application's route resolver fails.
            delete this.labels.path;
            this.config.onError?.(error);
        }
    }

    private updateMonitoring (): void {
        if (!this.isEnabled()) {
            this.stopObservers();
            return;
        }
        if (this.defaultLabelsRequested) {
            this.refreshLabels();
        }
        this.startVitals();
        for (const collector of this.requested) {
            if (!this.active.has(collector)) {
                this.startCollector(collector);
            }
        }
    }

    private refreshLabels (): void {
        const custom = Object.entries(this.labels).filter(([name, value]) => this.automaticLabels[name] !== value);
        this.automaticLabels = browserLabels(this.config.defaultLabels ?? {}, () => this.getDeviceType());
        this.labels = { ...this.automaticLabels, ...Object.fromEntries(custom) };
        this.updatePath();
    }

    private register (collector: Collector): this {
        this.requested.add(collector);
        this.updateMonitoring();
        return this;
    }

    private startCollector (collector: Collector): void {
        if (collector === collectDom || collector === collectNavigation || collector === collectResources) {
            this.captureDocumentRoute();
            this.active.set(collector, collector((metrics) => this.sendDocumentMetrics(metrics)));
        } else {
            this.active.set(collector, collector((metrics) => {
                this.sendMetrics(metrics);
            }));
        }
    }

    private captureDocumentRoute (): void {
        // A missing path is also a snapshot: never attribute this document to a later SPA route.
        if (!this.documentRoute) {
            if (!this.defaultLabelsRequested) {
                this.updatePath();
            }
            this.documentRoute = typeof this.labels.path === "string" ? { path: this.labels.path } : {};
        }
    }

    private stopObservers (): void {
        // One-shot collectors stay registered; web-vitals has no unsubscribe API.
        for (const [collector, stop] of this.active) {
            if (stop) {
                stop();
                this.active.delete(collector);
            }
        }
    }

    private startVitals (): void {
        if (this.vitalsRequested && !this.vitalsStarted) {
            this.vitalsStarted = true;
            this.captureDocumentRoute();
            observeWebVitals((metric) => this.sendWebVitals(metric));
        }
    }

}

export const bretrics = new Bretrics();
