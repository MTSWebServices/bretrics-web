import { Bretrics, bretrics, type IBretricsConfig, type IMetric, type ITimer, type MetricLabels, type Metrics } from "@mts-pjsc/bretrics";

declare function expectType<T>(value: T): void;

const labels: MetricLabels = { stage: "test", version: 1 };
const config: IBretricsConfig = { labels, sampleRate: 0.5, getPagePath: () => "/orders/:id" };
const metric: IMetric = { value: 42, labels };
const metrics: Metrics = { count: 1, duration: metric, size: { value: 5 } };
const client: Bretrics = bretrics.setup(config).sendMetrics(metrics);
const timer: ITimer = client.startTimer("checkout");
const elapsed: number = timer.stop();
const result: Promise<number> = client.measure("task", () => Promise.resolve(elapsed));
const enabled: boolean = client.measure("sync", () => client.isEnabled());

// @ts-expect-error Methods are not configuration options.
client.setup({ sendMetrics: () => client });
// @ts-expect-error Metric values must be numeric.
client.sendMetrics({ invalid: { value: "1" } });
// @ts-expect-error Only strings and numbers are valid labels.
client.setLabels({ enabled });
// @ts-expect-error Async results must not lose their type.
expectType<Promise<string>>(result);
