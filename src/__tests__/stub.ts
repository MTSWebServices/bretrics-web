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
