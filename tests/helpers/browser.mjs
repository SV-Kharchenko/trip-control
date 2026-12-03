// Спільні засоби браузерних тестів (playwright-core + Chrome): один браузер і один сервер на тестовий файл, готовність сервера перед першим goto.
// Чому так: раніше кожен тест запускав власний Chrome і сервер, а сторінки відкривались за адресою `localhost`, тоді як сервер слухав лише 127.0.0.1 —
// Chrome спершу пробував ::1, і під навантаженням (кілька Chrome паралельно) goto вичерпував таймаут. Тепер: адреса 127.0.0.1, вільний порт (0),
// перевірка відповіді сервера, один браузер на файл, браузерні файли запускаються послідовно (scripts/run-tests.mjs).
import { createServer } from 'node:http';

export const GOTO_TIMEOUT = 30000;   // страховка; справжній фікс — адреса без IPv6-обхідного шляху і послідовний запуск браузерних файлів

async function launchBrowser({ bundled = false } = {}) {
    let pw;
    try { pw = await import('playwright-core'); } catch { return null; }
    // bundled: власний Chromium Playwright (не встановлений Chrome) — для тестів, відкаліброваних під його метрики.
    if (bundled) { try { return await pw.chromium.launch({ headless: true }); } catch { return null; } }
    const candidates = [process.env.CHROME_PATH, process.env.PLAYWRIGHT_CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
    for (const executablePath of candidates) {
        try { return await pw.chromium.launch({ executablePath, headless: true }); } catch { /* наступний */ }
    }
    try { return await pw.chromium.launch({ headless: true }); } catch { return null; }
}

// Сервер на вільному порту з перевіркою готовності (запит до самого себе), перш ніж віддати адресу.
export async function startServer(handler) {
    const server = createServer(handler);
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
    const origin = 'http://127.0.0.1:' + server.address().port;
    let lastError;
    for (let i = 0; i < 40; i += 1) {
        try {
            const res = await fetch(origin + '/__ready', { signal: AbortSignal.timeout(2000) });
            await res.arrayBuffer();
            return { server, origin };
        } catch (error) { lastError = error; await new Promise((r) => setTimeout(r, 50)); }
    }
    server.close();
    throw lastError || new Error('test server is not ready');
}

// Фікстура файлу: фабрика лишається ледачою (без браузера файл не падає, а пропускає тест), закривається в after() файлу:
//   const fixture = createBrowserFixture(); after(() => fixture.close());
export function createBrowserFixture(options = {}) {
    let browserPromise = null;
    const servers = new Map();
    return {
        browser() {
            if (!browserPromise) browserPromise = launchBrowser(options);
            return browserPromise;
        },
        // handler обробляє запити; той самий key повертає той самий сервер (один на файл).
        async server(key, handler) {
            if (!servers.has(key)) servers.set(key, startServer((req, res) => { if (new URL(req.url, 'http://x').pathname === '/__ready') { res.writeHead(204); res.end(); return; } handler(req, res); }));
            return (await servers.get(key)).origin;
        },
        async goto(page, url, options = {}) {
            return page.goto(url, { waitUntil: 'domcontentloaded', timeout: GOTO_TIMEOUT, ...options });
        },
        async close() {
            const browser = browserPromise ? await browserPromise.catch(() => null) : null;
            if (browser) await browser.close().catch(() => {});
            for (const started of servers.values()) { const { server } = await started.catch(() => ({})); if (server) await new Promise((r) => server.close(() => r())); }
            servers.clear();
            browserPromise = null;
        },
    };
}
