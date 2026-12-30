import assert from "node:assert/strict";
import { test } from "node:test";
import { Bretrics, bretrics } from "@mts-pjsc/bretrics";

test("the public client is safe to invoke without a DOM", () => {
    assert.ok(bretrics instanceof Bretrics);
    assert.equal(bretrics.isEnabled(), false);
    const client = new Bretrics().useDefaultMonitoring().useNavigationTiming().useResourceTiming().useLongTasks().useErrorMonitoring();
    assert.equal(client.sendMetrics({ count: 1 }), client);
    assert.equal(client.measure("render", () => 42), 42);
    assert.deepEqual(client.labels, {});
});
