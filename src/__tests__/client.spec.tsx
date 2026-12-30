import { Bretrics } from "../index.js";
import type { Metric } from "web-vitals";
import { assert } from "chai";

class TestClient extends Bretrics {

    public report (name: Metric["name"]): void {
        this.sendWebVitals({
            name,
            value: 10,
            delta: 10,
            id: "test",
            rating: "good",
            entries: [],
            navigationId: 1,
            navigationType: "navigate"
        });
    }

}

// eslint-disable-next-line max-lines-per-function, max-statements -- Shared setup for this suite.
describe("Bretrics", () => {
    let client: Bretrics;
    const messages: { url: string; body: unknown }[] = [];
    const originalFetch = globalThis.fetch;
    const originalRandom = Math.random;
    const originalBeacon = Object.getOwnPropertyDescriptor(navigator, "sendBeacon");

    beforeEach(() => {
        client = new Bretrics();
        messages.length = 0;
        navigator.sendBeacon = (url, body): boolean => {
            if (typeof body !== "string") {
                throw new TypeError("Expected a JSON body");
            }
            messages.push({ url: String(url), body: JSON.parse(body) });
            return true;
        };
    });

    afterEach(() => {
        client.disable();
        Math.random = originalRandom;
        globalThis.fetch = originalFetch;
        Reflect.deleteProperty(navigator, "sendBeacon");
        if (originalBeacon) {
            Object.defineProperty(navigator, "sendBeacon", originalBeacon);
        }
    });

    it("uses the default endpoint and returns the client", () => {
        assert.strictEqual(client.sendMetrics({ clicks: 1 }), client);
        assert.deepEqual(messages, [{ url: "/bretrics/send-metrics/metrics", body: { clicks: 1 } }]);
    });

    it("uses setup labels, preserves updates and strips trailing separators", () => {
        client.setup({ apiPath: "/my/api///", labels: { env: "dev" } }).setLabels({ version: 3 })
            .sendMetrics({ api: 7 });
        assert.deepEqual(messages[0], {
            url: "/my/api/send-metrics/metrics",
            body: { api: { value: 7, labels: { env: "dev", version: 3 } } }
        });
    });

    it("accepts structured and numeric metrics in one call", () => {
        const metrics = { load: 5, api: { value: 3, labels: { endpoint: "/users" } } };
        client.sendMetrics(metrics);
        assert.deepEqual(messages[0].body, metrics);
    });

    it("keeps labels isolated between instances", () => {
        client.setLabels({ version: 3 });
        new Bretrics().sendMetrics({ result: 1 });
        assert.deepEqual(messages[0].body, { result: 1 });
    });

    it("omits stale and raw paths when a custom router fails", () => {
        const error = new Error("router not ready");
        const errors: unknown[] = [];
        client.useDefaultLabels().setup({
            getPagePath: () => {
                throw error;
            },
            onError: (reason) => {
                errors.push(reason);
            }
        });
        client.sendMetrics({ click: 1 });
        assert.include(errors, error);
        assert.notNestedProperty(messages[0], "body.click.labels.path");
    });

    it("ignores empty payloads", () => {
        client.sendMetrics({}).sendMetrics({ invalid: Number.NaN });
        assert.lengthOf(messages, 0);
    });

    it("uses keepalive POST when beacon is absent", () => {
        Reflect.deleteProperty(navigator, "sendBeacon");
        const requests: (RequestInit | undefined)[] = [];
        globalThis.fetch = async (input, init): Promise<Response> => {
            assert.equal(input, "/bretrics/send-metrics/metrics");
            requests.push(init);
            return Promise.resolve(new Response());
        };
        client.sendMetrics({ count: 1 });
        assert.deepEqual(requests, [{ body: JSON.stringify({ count: 1 }), method: "POST", keepalive: true }]);
        assert.lengthOf(messages, 0);
    });

    it("does not retry a refused beacon", () => {
        navigator.sendBeacon = (): boolean => false;
        globalThis.fetch = (): never => assert.fail("unexpected fallback");
        client.sendMetrics({ count: 1 });
    });

    it("can disable and resume delivery", () => {
        client.setup({ enabled: false }).sendMetrics({ count: 0 });
        assert.isFalse(client.isEnabled());
        client.enable().sendMetrics({ count: 1 })
            .disable()
            .sendMetrics({ count: 2 });
        assert.lengthOf(messages, 1);
        assert.deepEqual(messages[0].body, { count: 1 });
    });

    for (const sampleRate of [-1, 1.1, Number.NaN]) {
        it(`rejects sampleRate ${String(sampleRate)}`, () => {
            assert.throws(() => {
                new Bretrics().setup({ sampleRate });
            }, RangeError);
        });
    }

    it("samples once for all metrics even after re-enabling", () => {
        let draws = 0;
        Math.random = (): number => {
            draws += 1;
            return 0.4;
        };
        client.setup({ sampleRate: 0.5 }).sendMetrics({ first: 1 })
            .disable()
            .enable()
            .sendMetrics({ next: 2 });
        assert.equal(draws, 1);
        assert.lengthOf(messages, 2);
    });

    it("does not collect at zero sample rate", () => {
        client.setup({ sampleRate: 0 }).useErrorMonitoring()
            .sendMetrics({ count: 1 });
        window.dispatchEvent(new window.Event("error"));
        assert.lengthOf(messages, 0);
    });

    it("reports DOM once on repeated initialization", async () => {
        client.useDefaultMonitoring().useDefaultMonitoring();
        await Promise.resolve();
        assert.lengthOf(messages, 1);
        assert.deepNestedPropertyVal(messages[0], "body.elements_count.value", document.getElementsByTagName("*").length);
    });

    const vitals: Metric["name"][] = ["LCP", "CLS", "FCP", "INP", "TTFB"];
    for (const name of vitals) {
        it(`keeps the initial normalized path for ${name}`, () => {
            const monitor = new TestClient().setPage("/orders/42")
                .sendWebVitalsMetrics();
            monitor.setPage("/cart").report(name);
            assert.deepEqual(messages[0].body, { [name.toLowerCase()]: { value: 10, labels: { path: "/orders/:id" } } });
        });
    }

    it("does not reintroduce a disabled path label in late Web Vitals", () => {
        const monitor = new TestClient().useDefaultLabels()
            .sendWebVitalsMetrics();
        monitor.setup({ defaultLabels: { path: false } }).report("LCP");
        assert.notNestedProperty(messages[0], "body.lcp.labels.path");
        monitor.disable().report("LCP");
        assert.lengthOf(messages, 1);
    });

    it("observes errors and rejections once without transmitting their content", () => {
        client.useErrorMonitoring().useErrorMonitoring();
        window.dispatchEvent(new window.ErrorEvent("error", { message: "private" }));
        client.disable();
        window.dispatchEvent(new window.Event("error"));
        client.enable();
        window.dispatchEvent(new window.Event("unhandledrejection"));
        assert.lengthOf(messages, 2);
        // eslint-disable-next-line camelcase, @typescript-eslint/naming-convention
        assert.deepEqual(messages[0].body, { js_errors_count: 1 });
        // eslint-disable-next-line camelcase, @typescript-eslint/naming-convention
        assert.deepEqual(messages[1].body, { unhandled_rejections_count: 1 });
    });

    it("tolerates unsupported performance APIs", () => {
        client.useNavigationTiming().useResourceTiming()
            .useLongTasks();
        assert.lengthOf(messages, 0);
    });

    it("stops a timer only once", () => {
        const timer = client.startTimer("checkout", { step: 1 });
        const duration = timer.stop();
        assert.isAtLeast(duration, 0);
        assert.equal(timer.stop(), duration);
        assert.lengthOf(messages, 1);
        assert.deepEqual(messages[0].body, { checkout: { value: duration, labels: { step: 1 } } });
    });

    it("preserves synchronous results", () => {
        assert.equal(client.measure("work", () => 42), 42);
        assert.lengthOf(messages, 1);
    });

    it("preserves synchronous exceptions", () => {
        const error = new Error("failed");
        assert.throws(() => client.measure("work", () => {
            throw error;
        }), error);
        assert.lengthOf(messages, 1);
    });

    it("waits for async work", async () => {
        const work = client.measure("work", async () => Promise.resolve(42));
        assert.lengthOf(messages, 0);
        assert.equal(await work, 42);
        assert.lengthOf(messages, 1);
    });

    it("preserves promise rejections", async () => {
        const error = new Error("failed");
        const work = client.measure("work", async () => Promise.reject(error));
        assert.strictEqual(await work.catch((reason: unknown) => reason), error);
        assert.lengthOf(messages, 1);
    });
});
