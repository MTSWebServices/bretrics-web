export interface ITimer {

    /** Report at most once and return the elapsed time in milliseconds. */
    stop: () => number;
}

export const startTimer = (report: (duration: number) => void): ITimer => {
    const start = performance.now();
    let elapsed: number | undefined;
    return {
        stop: (): number => {
            if (typeof elapsed !== "number") {
                elapsed = performance.now() - start;
                try {
                    report(elapsed);
                } catch {
                    // Telemetry must not change the result or error of a measured operation.
                }
            }
            return elapsed;
        }
    };
};
