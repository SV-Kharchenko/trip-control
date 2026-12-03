// Спільні засоби браузерних тестів (playwright-core + Chrome): один браузер і один сервер на тестовий файл, готовність сервера перед першим goto.
// Чому так: раніше кожен тест запускав власний Chrome і сервер, а сторінки відкривались за адресою `localhost`, тоді як сервер слухав лише 127.0.0.1 —
// Chrome спершу пробував ::1, і під навантаженням (кілька Chrome паралельно) goto вичерпував таймаут. Тепер: адреса 127.0.0.1, вільний порт (0),
// перевірка відповіді сервера, один браузер на файл, браузерні файли запускаються послідовно (scripts/run-tests.mjs).
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Імпорт пакета спершу від каталогів, які передали (пакет, що викликає: process.cwd() або resolveDir), потім від кореня репо (де лежить цей хелпер).
// Звичайний import('pkg') резолвиться лише від кореня, тож залежність, встановлена тільки в apps/kontrol-plus, не знаходилась і файли мовчки скіпались.
export async function importPackage(name, fromDirs = [process.cwd()]) {
    const bases = [...fromDirs.map((dir) => join(dir, 'package.json')), import.meta.url];
    for (const base of bases) {
        let resolved;
        try { resolved = createRequire(base).resolve(name); } catch { continue; }
        // require-резолв дає CJS-вхід пакета: його іменовані експорти беремо з default (як у звичайного import() через exports → ESM).
        const mod = await import(pathToFileURL(resolved).href);
        return { ...(mod.default && typeof mod.default === 'object' ? mod.default : {}), ...mod };
    }
    return null;
}

export const GOTO_TIMEOUT = 30000;   // страховка; справжній фікс — адреса без IPv6-обхідного шляху і послідовний запуск браузерних файлів

const SKIP_MESSAGE = 'SKIPPED browser tests: no playwright-core/Chromium';
let skipAnnounced = false;
function announceSkip() {
    if (skipAnnounced) return;
    skipAnnounced = true;
    process.stderr.write(SKIP_MESSAGE + '\n');
}

async function launchBrowser(options = {}) {
    const browser = await launchRaw(options);
    if (!browser) { announceSkip(); return null; }
    return isolateNetwork(browser);
}

async function launchRaw({ bundled = false } = {}) {
    const pw = await importPackage('playwright-core');
    if (!pw) return null;
    // bundled: власний Chromium Playwright (не встановлений Chrome) — для тестів, відкаліброваних під його метрики.
    if (bundled) { try { return await pw.chromium.launch({ headless: true }); } catch { return null; } }
    const candidates = [process.env.CHROME_PATH, process.env.PLAYWRIGHT_CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
    for (const executablePath of candidates) {
        try { return await pw.chromium.launch({ executablePath, headless: true }); } catch { /* наступний */ }
    }
    try { return await pw.chromium.launch({ headless: true }); } catch { return null; }
}

// ----- Мережева ізоляція сторінок -----
// Сторінки сайту тягнуть зовнішні ресурси (fonts.googleapis/gstatic, googletagmanager, bank.gov.ua, мапи) і синхронний supabase-js із CDN:
// інколи ці запити зависали на 10–30 с і ламали goto / waitForSelector. Тут усе зовнішнє відсікається, а supabase-js віддається з node_modules.
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);
const SUPABASE_CDN = /^https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js(@[^/]*)?(\/|$)/;
let supabaseUmd = null;
function supabaseBundle() {
    if (supabaseUmd === null) {
        try { supabaseUmd = readFileSync(createRequire(import.meta.url).resolve('@supabase/supabase-js/dist/umd/supabase.js'), 'utf8'); } catch { supabaseUmd = ''; }
    }
    return supabaseUmd;
}

// Атрибут integrity у <script src=".../supabase-js@…"> не збігається з локальною версією — тестовий HTML віддається без нього.
export function localizeHtml(html) {
    return html.replace(/(<script[^>]*supabase-js[^>]*?)\s+integrity="[^"]*"/g, '$1');
}

export async function isolateContext(context) {
    await context.route('**/*', (route) => {
        const url = route.request().url();
        let host = '';
        try { host = new URL(url).hostname; } catch { /* data:, blob:, about: */ }
        if (!host || LOCAL_HOSTS.has(host)) return route.continue();
        if (SUPABASE_CDN.test(url)) {
            const body = supabaseBundle();
            if (body) return route.fulfill({ status: 200, contentType: 'application/javascript; charset=utf-8', body });
        }
        return route.abort('blockedbyclient');
    });
    return context;
}

// browser.newPage() / newContext() кожного тесту одразу ізольовані; сторінка закриває свій контекст.
function isolateNetwork(browser) {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (opts) => isolateContext(await newContext(opts));
    browser.newPage = async (opts) => {
        const context = await browser.newContext(opts);
        const page = await context.newPage();
        const close = page.close.bind(page);
        page.close = async (...args) => { try { await close(...args); } finally { await context.close().catch(() => {}); } };
        return page;
    };
    return browser;
}

// Збірка esbuild для тестів зі своїм ENTRY: esbuild береться з пакета, якому належить resolveDir (apps/kontrol-plus), а сервіс esbuild
// зупиняється завжди — навіть якщо збірка впала (інакше живий сервіс не дає node завершитись). Немає esbuild → null (тест пропускається).
export async function buildEntry({ contents, resolveDir, sourcefile = 'entry.js', options = {} }) {
    const esbuild = await importPackage('esbuild', [resolveDir]);
    if (!esbuild) { process.stderr.write('SKIPPED browser tests: no esbuild\n'); return null; }
    try {
        const built = await esbuild.build({ stdin: { contents, resolveDir, sourcefile }, bundle: true, format: 'esm', write: false, absWorkingDir: resolveDir, logLevel: 'silent', ...options });
        return built.outputFiles[0].text;
    } finally { await esbuild.stop(); }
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
    const delegates = new Map();
    return {
        browser() {
            if (!browserPromise) browserPromise = launchBrowser(options);
            return browserPromise;
        },
        // Прогрів: запуск Chromium і порожня сторінка, щоб перший тест файлу не платив за холодний старт (виклик у before() файлу).
        async warmUp() {
            const browser = await this.browser();
            if (!browser) return;
            const page = await browser.newPage();
            await page.goto('about:blank').catch(() => {});
            await page.close();
        },
        // handler обробляє запити; той самий key повертає той самий сервер (один на файл).
        async server(key, handler) {
            if (!servers.has(key)) servers.set(key, startServer((req, res) => { if (new URL(req.url, 'http://x').pathname === '/__ready') { res.writeHead(204); res.end(); return; } handler(req, res); }));
            return (await servers.get(key)).origin;
        },
        // Закрити всі сторінки, які тест відкрив (кожна живе у своєму контексті): браузер і сервер лишаються до after().
        async closePages() {
            const browser = browserPromise ? await browserPromise.catch(() => null) : null;
            if (browser) for (const context of browser.contexts()) await context.close().catch(() => {});
        },
        // Один сервер на файл, а обробник — поточний: тест, якому потрібні власні дані (тема, фікстури), кожного разу підставляє свій handler.
        async serve(key, handler) {
            delegates.set(key, handler);
            return this.server(key, (req, res) => delegates.get(key)(req, res));
        },
        async goto(page, url, options = {}) {
            return page.goto(url, { waitUntil: 'domcontentloaded', timeout: GOTO_TIMEOUT, ...options });
        },
        async close() {
            const browser = browserPromise ? await browserPromise.catch(() => null) : null;
            if (browser) await browser.close().catch(() => {});
            for (const started of servers.values()) { const { server } = await started.catch(() => ({})); if (server) await new Promise((r) => server.close(() => r())); }
            servers.clear();
            delegates.clear();
            browserPromise = null;
        },
    };
}
