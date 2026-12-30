import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
    await page.route("https://bretrics.test/**", (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === "/vitals.js") {
            return route.fulfill({ path: "node_modules/web-vitals/dist/web-vitals.js" });
        }
        if (/^\/dist\/[a-zA-Z/]+\.js$/u.test(pathname)) {
            return route.fulfill({ path: pathname.slice(1) });
        }
        return route.fulfill({
            contentType: "text/html",
            body: `<!doctype html><script type="importmap">{"imports":{"web-vitals":"/vitals.js"}}</script>
                <main>Bretrics</main><script type="module">
                import { bretrics } from '/dist/index.js';
                window.messages = [];
                navigator.sendBeacon = (url, body) => { messages.push(JSON.parse(body)); return true; };
                window.client = bretrics.useDefaultMonitoring().useDefaultMonitoring();
                history.pushState(null, "", "/cart/123");
                </script>`
        });
    });
    await page.goto("https://bretrics.test/orders/42?token=private");
});

test("navigation, resources and DOM are reported once per document", async ({ page }) => {
    await page.evaluate(() => {
        window.client.useNavigationTiming().useNavigationTiming().useResourceTiming().useResourceTiming();
    });
    await page.waitForFunction(() => window.messages.some((item) => item.resources_count));
    const messages = await page.evaluate(() => window.messages);
    for (const key of ["elements_count", "page_load_time", "dns_duration", "tcp_duration", "tls_duration", "dom_content_loaded",
        "resources_count", "resources_transfer_size"]) {
        const values = messages.filter((item) => item[key]);
        expect(values, key).toHaveLength(1);
        expect(values[0][key].value).toBeGreaterThanOrEqual(0);
        expect(values[0][key].labels.path, key).toBe("/orders/:id");
    }
});

test("SPA metrics follow the route, but late document vitals keep the original path", async ({ page }) => {
    await page.evaluate(() => {
        window.client.sendMetrics({ checkout: 1 });
    });
    await page.mouse.click(10, 10);
    // web-vitals skips TTFB for intercepted WebKit responses with responseStart = 0.
    const responseStart = await page.evaluate(() => performance.getEntriesByType("navigation")[0]?.responseStart);
    if (responseStart > 0) {
        await page.waitForFunction(() => window.messages.some((item) => item.ttfb));
    }
    const messages = await page.evaluate(() => window.messages);
    expect(messages.find((item) => item.checkout).checkout.labels.path).toBe("/cart/:id");
    for (const { ttfb, fcp, lcp } of messages.filter((item) => item.ttfb || item.fcp || item.lcp)) {
        expect((ttfb ?? fcp ?? lcp).labels.path).toBe("/orders/:id");
    }
});

test("registers each Web Vital once and forwards its callback", async ({ page }) => {
    const names = ["LCP", "CLS", "FCP", "INP", "TTFB"];
    await page.route("https://bretrics.test/vitals.js", (route) => route.fulfill({
        contentType: "text/javascript",
        body: "window.vitalCallbacks = [];\n" + names.map((name, index) =>
            `export const on${name} = report => vitalCallbacks.push(() => report({name: '${name}', value: ${index + 1}}));`
        ).join("\n")
    }));
    await page.goto("https://bretrics.test/orders/42");
    const messages = await page.evaluate(() => {
        window.vitalCallbacks.forEach((report) => report());
        return window.messages;
    });
    for (const [index, name] of names.entries()) {
        const key = name.toLowerCase();
        const reports = messages.filter((item) => item[key]);
        expect(reports, name).toHaveLength(1);
        expect(reports[0][key].value).toBe(index + 1);
        expect(reports[0][key].labels.path).toBe("/orders/:id");
    }
});

test("long tasks are counted once and observers disconnect when disabled", async ({ page }) => {
    const supported = await page.evaluate(() => PerformanceObserver.supportedEntryTypes?.includes("longtask"));
    test.skip(!supported, "The browser does not support longtask observations");
    await page.evaluate(() => {
        window.client.useLongTasks().useLongTasks();
        window.longTask = () => new Promise((resolve) => setTimeout(() => {
            const start = performance.now();
            while (performance.now() - start < 80) {
                // Deliberately create a long task for the native PerformanceObserver.
            }
            setTimeout(resolve, 0);
        }, 0));
        return window.longTask();
    });
    await page.waitForFunction(() => window.messages.some((item) => item.long_tasks_count));
    const tasks = await page.evaluate(async () => {
        window.client.disable();
        await window.longTask();
        return window.messages.filter((item) => item.long_tasks_count);
    });
    expect(tasks).toHaveLength(1);
    expect(tasks[0].long_tasks_duration.value).toBeGreaterThanOrEqual(50);
    await page.evaluate(() => {
        window.client.enable().enable();
        return window.longTask();
    });
    await page.waitForFunction(() => window.messages.filter((item) => item.long_tasks_count).length >= 2);
    expect(await page.evaluate(() => window.messages.filter((item) => item.long_tasks_count))).toHaveLength(2);
});
