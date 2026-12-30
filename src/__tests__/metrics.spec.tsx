import { Bretrics, type IBretricsConfig, type Metrics, normalizePath } from "../index.js";
import { afterEach, describe, it } from "node:test";
import { restoreStubs, stub } from "./stub.js";
import assert from "node:assert/strict";
import { detectDevice } from "../utils/labels.js";
import { prepareData } from "../utils/prepareData.js";

afterEach(restoreStubs);

describe("Metric payload", () => {
    it("keeps numeric values without labels", () => {
        assert.deepEqual(prepareData({ count: 0, change: -1 }, {}), { count: 0, change: -1 });
    });

    it("merges labels without mutating input, preferring local values", () => {
        const metrics: Metrics = { api: { value: 340, labels: { env: "test" } }, other: 3 };
        const labels = { env: "prod", version: 1 };
        assert.deepEqual(prepareData(metrics, labels), {
            api: { value: 340, labels: { env: "test", version: 1 } },
            other: { value: 3, labels }
        });
        assert.deepEqual(metrics.api, { value: 340, labels: { env: "test" } });
        assert.equal(labels.env, "prod");
    });

    it("allows an object without labels", () => {
        assert.deepEqual(prepareData({ api: { value: 1 } }, {}), { api: { value: 1, labels: {} } });
    });

    for (const name of ["", "1count", "bad-name", "__reserved", "has spaces"]) {
        it(`omits invalid metric name '${name}'`, () => {
            assert.deepEqual(prepareData({ [name]: 1, ok: 2 }, {}), { ok: 2 });
        });
    }

    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
        it(`rejects ${String(value)} as a raw or structured value`, () => {
            assert.deepEqual(prepareData({ count: value, load: { value }, empty: null }, {}), {});
        });
    }

    it("filters invalid, reserved, oversized and non-finite labels", () => {
        // eslint-disable-next-line @typescript-eslint/naming-convention -- Intentionally invalid inputs.
        const labels = { "bad-key": 1, __reserved: 1, bad: Number.NaN, long: "x".repeat(257), ok: 0 };
        assert.deepEqual(prepareData({ api: { value: 1, labels } }, labels), { api: { value: 1, labels: { ok: 0 } } });
    });

    for (const length of [0, 255, 256, 257]) {
        it(`checks label length ${String(length)} after path normalization`, () => {
            const path = "x".repeat(length);
            const metrics = prepareData({ click: { value: 1, labels: { path: `${path}?secret`, code: path } } }, {});
            assert.deepEqual(metrics.click, { value: 1, labels: length <= 256 ? { path, code: path } : {} });
        });
    }
});

describe("Browser labels", () => {
    const clients = [
        ["Windows Chrome/1 Edg/1", "edge", "windows"],
        ["Linux Chrome/1 OPR/1", "opera", "linux"],
        ["Android Linux Chrome/1", "chrome", "android"],
        ["iPhone FxiOS/1 Safari/1", "firefox", "ios"],
        ["Macintosh Safari/1", "safari", "macos"],
        ["iPad CriOS/1 Safari/1", "chrome", "ios"],
        ["Linux Firefox/1", "firefox", "linux"],
        ["Unknown", "other", "other"]
    ];
    for (const [ua, browser, os] of clients) {
        it(`classifies ${ua} without emitting the user agent`, () => {
            stub(navigator, "userAgent", ua);
            const defaultLabels = { browser: true, os: true, path: false, deviceType: false };
            assert.deepEqual(new Bretrics().setup({ defaultLabels })
                .useDefaultLabels().labels, { browser, os });
        });
    }

    const widths = [[767, "small"], [768, "medium"], [1199, "medium"], [1200, "large"]] as const;
    for (const [width, category] of widths) {
        it(`classifies viewport width ${String(width)}`, () => {
            stub(window, "innerWidth", width);
            const client = new Bretrics().setup({ defaultLabels: { viewport: true } })
                .useDefaultLabels();
            assert.equal(client.labels.viewport, category);
        });
    }

    for (const effectiveType of ["slow-2g", "2g", "3g", "4g", "unexpected"]) {
        it(`limits connection categories for ${effectiveType}`, () => {
            stub(navigator, "connection", { effectiveType });
            const client = new Bretrics().setup({ defaultLabels: { connectionType: true } })
                .useDefaultLabels();
            assert.equal(client.labels.connection_type, effectiveType === "unexpected" ? "unknown" : effectiveType);
        });
    }
});

describe("Paths and labels", () => {
    const paths = [
        ["/orders/123/items/456", "/orders/:id/items/:id"],
        ["/users/550e8400-e29b-41d4-a716-446655440000", "/users/:uuid"],
        ["/sale/50%", "/sale/50%"],
        ["/shop?name=Alice#secret", "/shop"],
        ["/caf%C3%A9/%31", "/caf\u00e9/:id"],
        ["/catalog/v2/", "/catalog/v2/"]
    ];
    for (const [path, expected] of paths) {
        it(`normalizes ${path}`, () => {
            assert.equal(normalizePath(path), expected);
        });
    }

    it("normalizes custom router paths and supports manual overrides", () => {
        const config: IBretricsConfig = {
            getPagePath: () => "/shop/abc",
            normalizePath: (path) => path.replace("abc", ":sku")
        };
        const client = new Bretrics().setup(config)
            .useDefaultLabels();
        assert.equal(client.labels.path, "/shop/:sku");
        assert.equal(client.setPage("/other").labels.path, "/other");
        assert.equal(client.setPage().labels.path, "/shop/:sku");
    });

    it("does not enable additional labels by default", () => {
        const client = new Bretrics().useDefaultLabels();
        assert.deepEqual(new Set(Object.keys(client.labels)), new Set(["path", "device_type"]));
    });

    it("can disable default labels and opt into coarse browser labels", () => {
        const defaultLabels = {
            deviceType: false,
            path: false,
            browser: true,
            os: true,
            viewport: true,
            connectionType: true
        };
        const client = new Bretrics().setup({ defaultLabels })
            .useDefaultLabels();
        const expected = new Set(["browser", "os", "viewport", "connection_type"]);
        assert.deepEqual(new Set(Object.keys(client.labels)), expected);
    });
});

describe("Device detection", () => {
    const devices = [
        ["iPhone", "mobile"],
        ["Android Mobile", "mobile"],
        ["Android", "tablet"],
        ["iPad", "tablet"],
        ["Linux", "desktop"]
    ];
    for (const [ua, device] of devices) {
        it(`recognizes ${ua}`, () => {
            assert.equal(detectDevice(ua), device);
        });
    }
});
