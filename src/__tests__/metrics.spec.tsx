import { Bretrics, type IBretricsConfig, type Metrics, normalizePath } from "../index.js";
import { assert } from "chai";
import { detectDevice } from "../utils/labels.js";
import { prepareData } from "../utils/prepareData.js";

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
        const config: IBretricsConfig = { getPagePath: () => "/shop/abc", normalizePath: (path) => path.replace("abc", ":sku") };
        const client = new Bretrics().setup(config)
            .useDefaultLabels();
        assert.equal(client.labels.path, "/shop/:sku");
        assert.equal(client.setPage("/other").labels.path, "/other");
        assert.equal(client.setPage().labels.path, "/shop/:sku");
    });

    it("does not enable additional labels by default", () => {
        const client = new Bretrics().useDefaultLabels();
        assert.sameMembers(Object.keys(client.labels), ["path", "device_type"]);
    });

    it("can disable default labels and opt into coarse browser labels", () => {
        const defaultLabels = { deviceType: false, path: false, browser: true, os: true, viewport: true, connectionType: true };
        const client = new Bretrics().setup({ defaultLabels })
            .useDefaultLabels();
        assert.sameMembers(Object.keys(client.labels), ["browser", "os", "viewport", "connection_type"]);
    });

    const devices = [["iPhone", "mobile"], ["Android Mobile", "mobile"], ["Android", "tablet"], ["iPad", "tablet"], ["Linux", "desktop"]];
    for (const [ua, device] of devices) {
        it(`recognizes ${ua}`, () => {
            assert.equal(detectDevice(ua), device);
        });
    }
});
