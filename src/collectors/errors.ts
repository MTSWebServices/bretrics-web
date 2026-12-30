import type { Collector } from "./timing.js";

export const observeErrors: Collector = (report) => {
    // Count events only. Messages, URLs and stack traces can contain personal data.
    // eslint-disable-next-line camelcase, @typescript-eslint/naming-convention
    const error = (): void => report({ js_errors_count: 1 });
    // eslint-disable-next-line camelcase, @typescript-eslint/naming-convention
    const rejection = (): void => report({ unhandled_rejections_count: 1 });
    window.addEventListener("error", error);
    window.addEventListener("unhandledrejection", rejection);
    return () => {
        window.removeEventListener("error", error);
        window.removeEventListener("unhandledrejection", rejection);
    };
};
