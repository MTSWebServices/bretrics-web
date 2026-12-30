import assert from "node:assert/strict";

const restorers: (() => void)[] = [];

export const stub = (target: object, key: string, value: unknown): void => {
    const descriptor = Object.getOwnPropertyDescriptor(target, key);
    Object.defineProperty(target, key, { configurable: true, value });
    restorers.unshift(() => {
        if (descriptor) {
            Object.defineProperty(target, key, descriptor);
        } else {
            Reflect.deleteProperty(target, key);
        }
    });
};

export const restoreStubs = (): void => {
    for (const restore of restorers.splice(0)) {
        restore();
    }
};

export const isRecord = (value: unknown): value is Record<string, unknown> => (
    typeof value === "object" && value !== null && !Array.isArray(value)
);

export interface IBeacon {
    url: string;
    body: Record<string, unknown>;
}

export const captureBeacons = (messages: IBeacon[] = []): IBeacon[] => {
    stub(navigator, "sendBeacon", (url: string | URL, body: unknown) => {
        assert.ok(typeof body === "string", "Expected a JSON body");
        const metrics: unknown = JSON.parse(body);
        assert.ok(isRecord(metrics), "Expected a metrics object");
        messages.push({ url: String(url), body: metrics });
        return true;
    });
    return messages;
};
