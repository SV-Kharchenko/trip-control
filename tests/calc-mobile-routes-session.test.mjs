// Телефон: картки варіантів під картою й «Показати результат»; десктоп без змін; протухла сесія — «Увійдіть знову».
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };
const KP_CSS = '/apps/kontrol-plus/src/kp-site-rem.css';
const RESULT = { grossIncome: 184250, netIncome: 184250, marginalIncome: 70000, ebitda: 48000, netProfit: 28450, profitabilityPct: 15.4, breakevenFullPerTon: 612, marginPerTon: 0, ebitdaPerTon: 0, fuelAndAdblueTotal: 62000, extrasTotal: 0, taxesTotal: 9000, overheadTotal: 12000 };
const api = { statuses: [], auth: [] };

const fixture = createBrowserFixture();
before(() => fixture.warmUp());
after(() => fixture.close());

function serve(req, res) {
    if (handleFakeConfig(req, res)) return;
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/api/calculate') {
        api.auth.push(req.headers.authorization);
        const status = api.statuses.shift() || 200;
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(status === 200 ? RESULT : { error: 'Недійсний токен.', code: 'BAD_TOKEN' }));
        return;
    }
    const file = join(root, url.pathname);
    if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    const ext = extname(file);
    res.writeHead(200, { 'content-type': (TYPES[ext] || 'text/html') + '; charset=utf-8' });
    if (ext !== '.html') { res.end(readFileSync(file)); return; }
    let html = localizeHtml(readFileSync(file, 'utf8'));
    if (url.searchParams.get('kp')) {
        html = html.replace('<html lang="uk">', '<html lang="uk" data-app="kp">').replace('</head>', '<link rel="stylesheet" href="' + KP_CSS + '"></head>');
    }
    res.end(html);
}

async function withPage(t, { width = 390, kp = false }, fn) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server('site', serve);
    const page = await browser.newPage({ viewport: { width, height: 800 }, hasTouch: width < 900 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    try {
        await fixture.goto(page, origin + '/index.html?preview=1&theme=light' + (kp ? '&kp=1' : ''));
        await page.waitForSelector('#tc-calc-nav .tc-nav-item', { timeout: 20000 });
        await page.waitForTimeout(300);
        await fn(page);
        assert.deepEqual(errors, []);
    } finally {
        await page.close();
    }
}

// Усі обовʼязкові поля, крім тарифу.
const fillRequired = () => {
    const values = { dist: 844, volume: 20, 'norm-weight': 20, 'cars-count': 1, 'days-per-trip': 2, 'fuel-load': 32, 'fuel-empty': 26, 'fuel-price': 55, 'total-fleet': 1, 'to-period': 20000, 'tire-mileage': 100000 };
    Object.entries(values).forEach(([id, value]) => { document.getElementById(id).value = value; });
};

// Два варіанти Google без самого Google: далі працює справжня логіка вибору (selectRouteAlternative → applyMainRoute).
const twoRoutes = () => {
    document.body.classList.remove('demo-mode'); // повний доступ: у демо Google-варіантів немає
    const route = (km, min) => ({ legs: [{ distance: { value: km * 1000 }, duration: { value: min * 60 }, steps: [] }], overview_path: [] });
    window.__routes = { composed: true, routes: [route(844, 572), route(901, 630)] };
    window.eval('directionsRenderer = {}; lastDirectionsResponse = window.__routes');
    window.applyMainRoute(window.__routes, 0, '', 'Житомир', 'Одеса', document.getElementById('osm-status'));
};

const variantState = () => {
    const box = document.getElementById('map-route-alts');
    const frame = document.querySelector('.tc-map-frame');
    const buttons = [...box.querySelectorAll('.tc-map-alt')];
    return {
        inMap: frame.contains(box),
        shown: getComputedStyle(box).display !== 'none',
        mapBottom: frame.getBoundingClientRect().bottom,
        top: box.getBoundingClientRect().top,
        texts: buttons.map((b) => b.textContent.replace(/\s+/g, ' ')),
        pressed: buttons.map((b) => b.getAttribute('aria-pressed')),
        widths: buttons.map((b) => b.getBoundingClientRect().width),
        tops: buttons.map((b) => Math.round(b.getBoundingClientRect().top)),
        backgrounds: buttons.map((b) => getComputedStyle(b).backgroundColor),
        separator: buttons.length ? getComputedStyle(buttons[0].querySelector('.tc-alt-sep')).display : null,
        dist: document.getElementById('dist').value,
    };
};

for (const kp of [false, true]) {
    const app = kp ? ' (Контроль+)' : '';

    test('390px: картки варіантів під картою, тап перемикає варіант' + app, async (t) => {
        await withPage(t, { kp }, async (page) => {
            await page.evaluate(twoRoutes);
            const before = await page.evaluate(variantState);
            assert.equal(before.inMap, false, 'смужок над картою немає');
            assert.equal(before.shown, true);
            assert.ok(before.top >= before.mapBottom - 1, 'картки під картою');
            assert.match(before.texts[0], /^Варіант 1 · 844 км · 9 год 32 хв$/);
            assert.match(before.texts[1], /^Варіант 2 · 901 км · 10 год 30 хв$/);
            assert.deepEqual(before.pressed, ['true', 'false']);
            assert.equal(before.separator, 'none');
            assert.equal(before.tops[0], before.tops[1], 'в один рядок');
            assert.ok(before.widths.every((w) => w < 250), 'за розміром тексту');
            assert.notEqual(before.backgrounds[0], before.backgrounds[1], 'активний підсвічений');
            assert.equal(before.dist, '844');

            await page.locator('#map-route-alts .tc-map-alt').nth(1).click();
            const state = await page.evaluate(variantState);
            assert.deepEqual(state.pressed, ['false', 'true']);
            assert.equal(state.dist, '901');
            assert.equal(state.inMap, false);

            // «Детально»: так само картки під картою, а не смужки на ній.
            await page.evaluate(() => window.setCalcDetail(true));
            await page.waitForTimeout(150);
            const detail = await page.evaluate(variantState);
            assert.deepEqual([detail.inMap, detail.shown], [false, true]);
            assert.ok(detail.top >= detail.mapBottom - 1, 'картки під картою в «Детально»');
        });
    });

    test('390px: «Показати результат» неактивна без тарифу → заповнили → активна → скрол до результату' + app, async (t) => {
        await withPage(t, { kp }, async (page) => {
            await page.evaluate(fillRequired);
            await page.evaluate(async () => {
                window.eval('currentSessionToken = "token"');
                const rate = document.getElementById('rate');
                window.__rate = rate.value || '1500';
                rate.value = '';
                await window.calculate();
            });
            const btn = page.locator('#tc-show-result-btn');
            assert.equal(await btn.isVisible(), true);
            assert.equal(await btn.isDisabled(), true);
            assert.equal(await page.textContent('#tc-show-result-hint'), 'Заповніть: тариф');
            assert.ok((await btn.boundingBox()).width < 260, 'за розміром тексту');

            await page.evaluate(() => {
                const rate = document.getElementById('rate');
                rate.value = window.__rate;
                rate.dispatchEvent(new Event('input', { bubbles: true }));
            });
            await page.waitForFunction(() => !document.getElementById('tc-show-result-btn').disabled);
            assert.equal(await page.locator('#tc-show-result-hint').isVisible(), false);

            await btn.scrollIntoViewIfNeeded();
            const buttonBox = await btn.boundingBox();
            const actions = await page.locator('#tc-calc-nav .tc-nav-actions').boundingBox();
            assert.ok(buttonBox.y + buttonBox.height <= actions.y, 'кнопка не під нижньою панеллю');
            const scrolled = await page.evaluate(() => window.scrollY);
            await btn.click();
            await page.waitForFunction((y) => window.scrollY < y && document.activeElement.id === 'tc-kpi-bar', scrolled);
            await page.waitForFunction(() => {
                const r = document.getElementById('kb-profit').getBoundingClientRect();
                return r.top >= 0 && r.bottom <= window.innerHeight;
            });
            assert.notEqual(await page.textContent('#kb-profit'), '—');
        });
    });
}

for (const width of [1024, 1366, 1920]) {
    test(width + 'px: смужки варіантів на карті, кнопки «Показати результат» немає', async (t) => {
        await withPage(t, { width }, async (page) => {
            await page.evaluate(twoRoutes);
            assert.equal((await page.evaluate(variantState)).inMap, true);
            await page.evaluate(() => window.setCalcDetail(true));
            await page.waitForTimeout(150);
            const state = await page.evaluate(variantState);
            assert.deepEqual([state.inMap, state.shown], [true, true]);
            assert.equal(state.separator, 'inline');
            assert.equal(await page.locator('#tc-show-result-btn').isVisible(), false);
        });
    });
}

test('зміна ширини: перемикач повертається на карту й назад під неї', async (t) => {
    await withPage(t, {}, async (page) => {
        await page.evaluate(twoRoutes);
        await page.setViewportSize({ width: 1366, height: 800 });
        await page.waitForFunction(() => document.querySelector('.tc-map-frame').contains(document.getElementById('map-route-alts')));
        await page.setViewportSize({ width: 390, height: 800 });
        await page.waitForFunction(() => !document.querySelector('.tc-map-frame').contains(document.getElementById('map-route-alts')));
    });
});

// ---------- протухла сесія ----------

const fakeRefresh = () => {
    window.__refreshes = 0;
    window.eval('currentSessionToken = "old"; uiPreview = false; isDemo = false');
    const auth = window.eval('supabaseClient').auth;
    auth.getSession = async () => ({ data: { session: null } });
    auth.refreshSession = async () => { window.__refreshes += 1; return { data: { session: { access_token: 'new' } }, error: null }; };
    auth.signOut = async (options) => { sessionStorage.setItem('__signOut', JSON.stringify(options)); return { error: null }; };
};
const runCalc = async () => {
    document.getElementById('rate').value = '1500';
    await window.calculate();
};

for (const width of [390, 1366]) {
    test(width + 'px: 401 → refresh → повтор успішний, без повідомлення', async (t) => {
        await withPage(t, { width }, async (page) => {
            await page.evaluate(fakeRefresh);
            api.statuses = [401];
            api.auth = [];
            await page.evaluate(fillRequired);
            await page.evaluate(runCalc);
            assert.deepEqual(api.auth, ['Bearer old', 'Bearer new']);
            assert.equal(await page.locator('#tc-session-expired').isVisible(), false);
            assert.notEqual(await page.textContent('#kb-profit'), '—');
        });
    });

    test(width + 'px: 401 двічі → «Сесія закінчилась», без ретраїв; «Увійти» веде на екран входу', async (t) => {
        await withPage(t, { width }, async (page) => {
            const logged = [];
            await page.evaluate(fakeRefresh);
            page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) logged.push(m.text()); });
            api.statuses = [401, 401];
            api.auth = [];
            await page.evaluate(fillRequired);
            await page.evaluate(runCalc);
            await page.evaluate(runCalc);
            assert.equal(api.auth.length, 2);
            assert.equal(await page.evaluate(() => window.__refreshes), 1);
            assert.deepEqual(logged, []);
            assert.equal(await page.locator('#tc-session-expired').isVisible(), true);
            assert.equal(await page.textContent('#tc-session-expired-text'), 'Сесія закінчилась. Увійдіть знову');
            const button = await page.locator('#tc-session-login').boundingBox();
            assert.ok(button.width < 200, 'за розміром тексту');

            // Без ?preview=1 перезавантаження має відкрити саме вхід, а не лендинг.
            await page.evaluate(() => history.replaceState(null, '', '/index.html'));
            await Promise.all([page.waitForEvent('load'), page.click('#tc-session-login')]);
            assert.deepEqual(await page.evaluate(() => JSON.parse(sessionStorage.getItem('__signOut'))), { scope: 'local' });
            await page.waitForFunction(() => document.documentElement.getAttribute('data-entry') === 'app' && getComputedStyle(document.getElementById('auth-screen')).display !== 'none');
        });
    });
}
