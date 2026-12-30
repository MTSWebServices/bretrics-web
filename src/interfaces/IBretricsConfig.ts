import type { MetricLabels } from "./IMetric.js";

export interface IDefaultLabels {
    deviceType?: boolean;
    path?: boolean;
    browser?: boolean;
    os?: boolean;
    connectionType?: boolean;
    viewport?: boolean;
}

export interface IBretricsConfig {
    apiPath?: string;
    labels?: MetricLabels;
    defaultLabels?: IDefaultLabels;
    enabled?: boolean;

    /** Fraction of page views to monitor, from 0 to 1. */
    sampleRate?: number;

    /** Return a route template instead of the current pathname. */
    getPagePath?: () => string;

    /** Overrides the built-in numeric ID and UUID replacement. */
    normalizePath?: (path: string) => string;

    /** Reports errors from user-provided routing callbacks, not transport failures. */
    onError?: (error: unknown) => void;
}
