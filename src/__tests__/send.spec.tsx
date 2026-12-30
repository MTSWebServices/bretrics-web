import { type IBeacon, captureBeacons, restoreStubs } from "./stub.js";
import { afterEach, it } from "node:test";
import assert from "node:assert/strict";
import { send } from "../transport/send.js";

afterEach(restoreStubs);

it("only strips trailing separators from the API path", () => {
    const messages: IBeacon[] = [];
    captureBeacons(messages);
    send("", { clicks: 1 });
    send("/".repeat(10000), { clicks: 1 });
    send("https://example.com/api//v1///", { clicks: 1 });
    assert.deepEqual(messages.map((message) => message.url), [
        "/send-metrics/metrics",
        "/send-metrics/metrics",
        "https://example.com/api//v1/send-metrics/metrics"
    ]);
});
