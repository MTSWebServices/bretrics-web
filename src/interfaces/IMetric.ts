export type MetricLabels = Record<string, number | string>;

export interface IMetric {
    value: number;
    labels?: MetricLabels;
}

export type Metrics = Record<string, IMetric | number>;
