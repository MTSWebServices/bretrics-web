import { restoreStubs, stub } from "./stub.js";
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
        restoreStubs();
        client.disable();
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

    it("normalizes explicit labels before capturing document vitals", () => {
        const monitor = new TestClient().setLabels({ path: "/orders/123?token=example" });
        monitor.sendWebVitalsMetrics().setPage("/cart")
            .report("LCP");
        assert.nestedPropertyVal(messages[0], "body.lcp.labels.path", "/orders/:id");
    });

    it("normalizes metric-specific paths without modifying the caller's labels", () => {
        const labels = { path: "/users/550e8400-e29b-41d4-a716-446655440000?token=example" };
        client.setPage("/cart").sendMetrics({ user: { value: 1, labels }, clicks: 2 });
        assert.nestedPropertyVal(messages[0], "body.user.labels.path", "/users/:uuid");
        assert.nestedPropertyVal(messages[0], "body.clicks.labels.path", "/cart");
        assert.include(labels.path, "?token=example");
    });

    it("applies a custom route normalizer only once to each emitted path", () => {
        client.setup({ normalizePath: (path) => `/prefix${path}` }).setPage("/cart")
            .sendMetrics({
                custom: { value: 1, labels: { path: "/products#private" } },
                count: 2
            });
        assert.nestedPropertyVal(messages[0], "body.custom.labels.path", "/prefix/products");
        assert.nestedPropertyVal(messages[0], "body.count.labels.path", "/prefix/cart");
    });

    it("keeps DOM counts on the initial route during immediate SPA navigation", async () => {
        client.setPage("/orders/123").useDefaultMonitoring()
            .setPage("/cart");
        await Promise.resolve();
        client.sendMetrics({ click: 1 });
        assert.nestedPropertyVal(messages[0], "body.elements_count.labels.path", "/orders/:id");
        assert.nestedPropertyVal(messages[1], "body.click.labels.path", "/cart");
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

    it("does not leak a local path when its normalizer fails", () => {
        const error = new Error("cannot normalize");
        const errors: unknown[] = [];
        client.setup({
            normalizePath: () => {
                throw error;
            },
            onError: (reason) => {
                errors.push(reason);
            }
        });
        client.sendMetrics({ click: { value: 1, labels: { path: "/private", env: "test" } } });
        assert.deepEqual(errors, [error]);
        assert.deepEqual(messages[0].body, { click: { value: 1, labels: { env: "test" } } });
    });

    it("never substitutes the next page for an unavailable document path", () => {
        const monitor = new TestClient().sendWebVitalsMetrics();
        monitor.setPage("/next").report("CLS");
        assert.deepEqual(messages[0].body, { cls: 10 });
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
        let now = 100;
        stub(performance, "now", () => now);
        const timer = client.startTimer("checkout", { step: 1 });
        now = 350;
        const duration = timer.stop();
        assert.equal(duration, 250);
        now = 900;
        assert.equal(timer.stop(), duration);
        assert.lengthOf(messages, 1);
        assert.deepEqual(messages[0].body, { checkout: { value: duration, labels: { step: 1 } } });
    });

    it("never reports timers started or stopped while disabled", () => {
        const first = client.startTimer("first");
        client.disable();
        first.stop();
        const second = client.startTimer("second");
        client.enable();
        second.stop();
        assert.lengthOf(messages, 0);
    });

    it("does not replace a measured result or exception on a reporting failure", () => {
        navigator.sendBeacon = (): never => {
            throw new Error("transport");
        };
        assert.equal(client.measure("work", () => 42), 42);
        const original = new Error("task");
        assert.throws(() => client.measure("work", () => {
            throw original;
        }), original);
    });

    it("preserves synchronous results", () => {
        let now = 10;
        stub(performance, "now", () => now);
        assert.equal(client.measure("work", () => {
            now = 22.5;
            return 42;
        }), 42);
        assert.deepEqual(messages[0].body, { work: 12.5 });
    });

    it("preserves synchronous exceptions", () => {
        const error = new Error("failed");
        assert.throws(() => client.measure("work", () => {
            throw error;
        }), error);
        assert.lengthOf(messages, 1);
    });

    it("waits for async work", async () => {
        let now = 20;
        stub(performance, "now", () => now);
        const work = client.measure("work", async () => Promise.resolve(42));
        assert.lengthOf(messages, 0);
        now = 120;
        assert.equal(await work, 42);
        assert.deepEqual(messages[0].body, { work: 100 });
    });

    it("preserves promise rejections", async () => {
        const error = new Error("failed");
        const work = client.measure("work", async () => Promise.reject(error));
        assert.strictEqual(await work.catch((reason: unknown) => reason), error);
        assert.lengthOf(messages, 1);
    });
});
