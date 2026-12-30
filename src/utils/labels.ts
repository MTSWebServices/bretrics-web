import type { IDefaultLabels } from "../interfaces/IBretricsConfig.js";
import type { MetricLabels } from "../interfaces/IMetric.js";

const browserFamilies: [RegExp, string][] = [
    [/Edg(?:e|A|iOS)?\//u, "edge"],
    [/OPR\//u, "opera"],
    [/Firefox|FxiOS/u, "firefox"],
    [/Chrome|CriOS/u, "chrome"],
    [/Safari/u, "safari"]
];
const systems: [RegExp, string][] = [
    [/Android/u, "android"],
    [/iPhone|iPad|iPod/u, "ios"],
    [/Windows/u, "windows"],
    [/Macintosh/u, "macos"],
    [/Linux/u, "linux"]
];

export const detectDevice = (ua: string): string => {
    if ((/tablet|ipad|playbook|silk|android(?!.*mobi)/iu).test(ua)) {
        return "tablet";
    }
    return (/mobile|iphone|ipod|android|blackberry|iemobile|kindle|webos|opera mini/iu).test(ua) ? "mobile" : "desktop";
};

const connectionType = (client: Navigator & { connection?: { effectiveType?: string } }): string => {
    const type = client.connection?.effectiveType ?? "unknown";
    return ["slow-2g", "2g", "3g", "4g"].includes(type) ? type : "unknown";
};

const viewport = (width: number): string => {
    if (width < 768) {
        return "small";
    }
    return width < 1200 ? "medium" : "large";
};

export const browserLabels = (options: IDefaultLabels, device: () => string): MetricLabels => {
    const { userAgent } = navigator;
    return {
        // eslint-disable-next-line camelcase, @typescript-eslint/naming-convention
        ...options.deviceType !== false && { device_type: device() },
        ...options.browser === true && {
            browser: browserFamilies.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "other"
        },
        ...options.os === true && { os: systems.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "other" },
        // eslint-disable-next-line camelcase, @typescript-eslint/naming-convention
        ...options.connectionType === true && { connection_type: connectionType(navigator) },
        ...options.viewport === true && { viewport: viewport(window.innerWidth) }
    };
};
