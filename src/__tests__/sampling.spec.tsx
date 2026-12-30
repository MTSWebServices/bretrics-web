import { afterEach, describe, it } from "node:test";
import { restoreStubs, stub } from "./stub.js";
import { Bretrics } from "../index.js";
import assert from "node:assert/strict";

afterEach(restoreStubs);

describe("Sampling", () => {
    for (const sampleRate of [-1, 1.1, Number.NaN]) {
        it(`rejects sampleRate ${String(sampleRate)}`, () => {
            assert.throws(() => {
                new Bretrics().setup({ sampleRate });
            }, RangeError);
        });
    }

    const samples = [[0, 0, false], [0.5, 0.49, true], [0.5, 0.5, false], [0.5, 0.51, false], [1, 0.99, true]] as const;
    for (const [sampleRate, draw, included] of samples) {
        it(`samples draw ${String(draw)} at rate ${String(sampleRate)} across re-enabling`, () => {
            const sends: string[] = [];
            const draws: number[] = [];
            stub(navigator, "sendBeacon", (url: string) => sends.push(url));
            stub(Math, "random", () => {
                draws.push(draw);
                return draw;
            });
            const monitor = new Bretrics().setup({ sampleRate });
            monitor.sendMetrics({ first: 1 }).disable()
                .enable()
                .sendMetrics({ second: 2 });
            assert.equal(monitor.isEnabled(), included);
            assert.equal(sends.length, included ? 2 : 0);
            assert.equal(draws.length, sampleRate === 0.5 ? 1 : 0);
        });
    }

    it("does not collect at zero sample rate", () => {
        stub(navigator, "sendBeacon", () => assert.fail("unexpected delivery"));
        new Bretrics().setup({ sampleRate: 0 })
            .useErrorMonitoring()
            .sendMetrics({ count: 1 });
        window.dispatchEvent(new window.Event("error"));
    });
});
