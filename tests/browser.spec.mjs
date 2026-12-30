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
    }
});

test("SPA metrics follow the route, but late document vitals keep the original path", async ({ page }) => {
    await page.evaluate(() => {
        window.client.sendMetrics({ checkout: 1 });
    });
    await page.mouse.click(10, 10);
    await page.waitForFunction(() => window.messages.some((item) => item.ttfb));
    const messages = await page.evaluate(() => window.messages);
    expect(messages.find((item) => item.checkout).checkout.labels.path).toBe("/cart/:id");
    for (const { ttfb, fcp, lcp } of messages.filter((item) => item.ttfb || item.fcp || item.lcp)) {
        expect((ttfb ?? fcp ?? lcp).labels.path).toBe("/orders/:id");
    }
});

test("long tasks are counted once and observers disconnect when disabled", async ({ page }) => {
    await page.evaluate(() => {
        window.client.useLongTasks().useLongTasks();
        setTimeout(() => {
            const start = performance.now();
            while (performance.now() - start < 80) {
                // Deliberately create a long task for the native PerformanceObserver.
            }
        }, 0);
    });
    await page.waitForFunction(() => window.messages.some((item) => item.long_tasks_count));
    const tasks = await page.evaluate(async () => {
        window.client.disable();
        await new Promise((resolve) => setTimeout(resolve, 0));
        return window.messages.filter((item) => item.long_tasks_count);
    });
    expect(tasks).toHaveLength(1);
    expect(tasks[0].long_tasks_duration.value).toBeGreaterThanOrEqual(50);
});
