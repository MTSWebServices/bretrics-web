import { Bretrics, type Metrics } from "../index.js";
import { afterEach, beforeEach, describe, it } from "node:test";
import { captureBeacons, restoreStubs, stub } from "./stub.js";
import { collectDom, collectNavigation, collectResources } from "../collectors/timing.js";
import assert from "node:assert/strict";

afterEach(restoreStubs);

const timing = {
    domainLookupStart: 10,
    domainLookupEnd: 30,
    connectStart: 30,
    secureConnectionStart: 50,
    connectEnd: 90,
    domContentLoadedEventEnd: 150,
    loadEventEnd: 200
};

const mockEntries = (navigation: object[], resources: object[] = []): void => {
    stub(globalThis, "PerformanceNavigationTiming", Object);
    stub(window.performance, "getEntriesByType", (type: string) => (type === "navigation" ? navigation : resources));
};

const afterLoad = async (): Promise<void> => new Promise((resolve) => {
    window.setTimeout(resolve, 0);
});

describe("Navigation timing", () => {
    const values = [
        ["dns_duration", 20],
        ["tcp_duration", 20],
        ["tls_duration", 40],
        ["dom_content_loaded", 150],
        ["page_load_time", 200]
    ] as const;
    for (const [name, expected] of values) {
        it(`computes ${name} in milliseconds`, async () => {
            mockEntries([timing]);
            const metrics = await new Promise<Metrics>((resolve) => {
                collectNavigation(resolve);
            });
            assert.equal(metrics[name], expected);
        });
    }

    it("counts the full connection as TCP without TLS", async () => {
        mockEntries([{ ...timing, secureConnectionStart: 0 }]);
        const metrics = await new Promise<Metrics>((resolve) => {
            collectNavigation(resolve);
        });
        assert.equal(metrics.tcp_duration, 60);
        assert.equal(metrics.tls_duration, 0);
    });

    it("skips missing navigation entries", async () => {
        mockEntries([]);
        const metrics = await new Promise<Metrics>((resolve) => {
            collectNavigation(resolve);
        });
        assert.deepEqual(metrics, {});
    });
});

describe("Resource and DOM timing", () => {
    for (const sizes of [[], [100, 200, 300], [0, 0], [1, null, 2]]) {
        it(`counts resources with transfer sizes ${JSON.stringify(sizes)}`, async () => {
            mockEntries([], sizes.map((transferSize) => (transferSize === null ? {} : { transferSize })));
            const metrics = await new Promise<Metrics>((resolve) => {
                collectResources(resolve);
            });
            assert.equal(metrics.resources_count, sizes.length);
            const total = sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0);
            assert.equal(metrics.resources_transfer_size, total);
        });
    }

    it("counts the DOM only once after parsing", () => {
        stub(document, "readyState", "loading");
        const messages: Metrics[] = [];
        collectDom((metrics) => {
            messages.push(metrics);
        });
        assert.equal(messages.length, 0);
        document.dispatchEvent(new window.Event("DOMContentLoaded"));
        document.dispatchEvent(new window.Event("DOMContentLoaded"));
        assert.equal(messages.length, 1);
    });

    it("defers timing until after load and keeps the original path", async () => {
        mockEntries([timing], [{ transferSize: 24 }]);
        stub(document, "readyState", "loading");
        const messages = captureBeacons();
        new Bretrics().setPage("/orders/123")
            .useNavigationTiming()
            .useResourceTiming()
            .setPage("/next");
        await afterLoad();
        assert.equal(messages.length, 0);
        window.dispatchEvent(new window.Event("load"));
        await afterLoad();
        assert.partialDeepStrictEqual(messages[0].body.page_load_time, { labels: { path: "/orders/:id" } });
        assert.partialDeepStrictEqual(messages[1].body.resources_count, { labels: { path: "/orders/:id" } });
    });
});

class Observer {

    public static readonly supportedEntryTypes = ["longtask"];

    public static readonly observers = new Set<Observer>();

    public constructor (public readonly callback: (list: { getEntries: () => { duration: number }[] }) => void) {}

    public observe (options: PerformanceObserverInit): void {
        assert.deepEqual(options, { type: "longtask" });
        Observer.observers.add(this);
    }

    public disconnect (): void {
        Observer.observers.delete(this);
    }

}

describe("Long tasks", () => {
    beforeEach(() => {
        stub(globalThis, "PerformanceObserver", Observer);
    });

    afterEach(() => {
        Observer.observers.clear();
    });

    it("disconnects and resumes without duplicate subscriptions", () => {
        const client = new Bretrics().useLongTasks()
            .useLongTasks();
        assert.equal(Observer.observers.size, 1);
        client.disable();
        assert.equal(Observer.observers.size, 0);
        client.enable().enable();
        assert.equal(Observer.observers.size, 1);
        client.disable();
    });

    it("sums task durations", () => {
        const messages = captureBeacons();
        const client = new Bretrics().useLongTasks();
        for (const observer of Observer.observers) {
            observer.callback({ getEntries: () => [{ duration: 60 }, { duration: 75 }] });
        }
        client.disable();
        // eslint-disable-next-line camelcase, @typescript-eslint/naming-convention
        assert.deepEqual(messages.map(({ body }) => body), [{ long_tasks_count: 2, long_tasks_duration: 135 }]);
    });
});
