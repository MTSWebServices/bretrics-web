const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/iu;

const normalizeSegment = (segment: string): string => {
    if ((/^\d+$/u).test(segment)) {
        return ":id";
    }
    return uuid.test(segment) ? ":uuid" : segment;
};

export const normalizePath = (input: string, custom?: (path: string) => string): string => {
    const [pathname] = input.split(/[?#]/u, 1);
    let path = pathname;
    try {
        path = decodeURIComponent(pathname);
    } catch {
        // A literal percent sign must not interrupt monitoring.
    }
    return custom ?
        custom(path) :
        path.split("/").map(normalizeSegment)
            .join("/");
};
