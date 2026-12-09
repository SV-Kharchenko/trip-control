// Контроль+ (html[data-app="kp"]): рантайм i18n неактивний, перемикача мови немає, кабінет українською навіть із tc_lang=en.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

test('Контроль+: з tc_lang=en кабінет лишається українським, перемикача мови немає, TcI18n.t повертає український дефолт', async (t) => {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server('site', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        let p = new URL(req.url, 'http://x').pathname;
        if (p === '/') p = '/index.html';
        const f = join(ROOT, decodeURIComponent(p));
        if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
        res.end(f.endsWith('index.html') ? localizeHtml(readFileSync(f, 'utf8')).replace('<html lang="uk">', '<html lang="uk" data-app="kp">') : readFileSync(f));
    });
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'en-US' });
    try {
        await ctx.addInitScript(() => { try { localStorage.setItem('tc_lang', 'en'); } catch (e) { /* приватний режим */ } });
        const p = await ctx.newPage();
        await fixture.goto(p, origin + '/?preview=1', { waitUntil: 'load' });
        await p.waitForFunction(() => typeof buildCabinet === 'function' && document.getElementById('cabinet-fields'));
        const r = await p.evaluate(() => {
            currentOrgRole = 'owner';
            resetCabinet();
            buildCabinet();
            const text = document.getElementById('cabinet-screen').innerText;
            return {
                kp: isKP(), active: TcI18n.isActive(), lang: document.documentElement.lang,
                t: TcI18n.t('app.cabinet.company_settings', 'Налаштування компанії'),
                switcher: document.querySelectorAll('.tc-lang-btn, [data-lang-switch] .tc-lang-btn, .cab-lang .tc-lang-btn').length,
                company: /Налаштування компанії/.test(document.getElementById('cabinet-fields').innerHTML),
                text
            };
        });
        assert.equal(r.kp, true);
        assert.equal(r.active, false);
        assert.equal(r.lang, 'uk');
        assert.equal(r.t, 'Налаштування компанії');
        assert.equal(r.switcher, 0);
        assert.equal(r.company, true);
        assert.ok(!/Company settings|Account/.test(r.text), r.text.slice(0, 200));
    } finally { await ctx.close().catch(() => {}); }
});

// 1b-3: історія, реєстр заявок, огляд і вікно погодження в Контроль+ лишаються українськими (ті самі тексти), навіть із tc_lang=en; перемикача немає.
test('Контроль+: з tc_lang=en історія, реєстр, огляд і вікно погодження показують ті самі українські тексти', async (t) => {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server('site', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        let p = new URL(req.url, 'http://x').pathname;
        if (p === '/') p = '/index.html';
        const f = join(ROOT, decodeURIComponent(p));
        if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
        res.end(f.endsWith('index.html') ? localizeHtml(readFileSync(f, 'utf8')).replace('<html lang="uk">', '<html lang="uk" data-app="kp">') : readFileSync(f));
    });
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, locale: 'en-US' });
    try {
        await ctx.addInitScript(() => { try { localStorage.setItem('tc_lang', 'en'); } catch (e) { /* приватний режим */ } });
        const p = await ctx.newPage();
        await fixture.goto(p, origin + '/?preview=1', { waitUntil: 'load' });
        await p.waitForFunction(() => typeof setStudioView === 'function' && typeof renderSavedTable === 'function' && document.getElementById('saved-section'));
        const r = await p.evaluate(async () => {
            const out = { kp: isKP(), active: TcI18n.isActive(), lang: document.documentElement.lang };
            currentOrgRole = 'owner';
            currentWorkMode = 'team';
            currentUserId = 'u1';
            savedCalculations = [
                { id: 'a1', userId: 'u1', status: 'pending', createdAt: '2026-11-03T08:00:00.000Z', tripDate: '2026-11-03', routeName: 'Заявка', grossIncome: 90000, netProfit: 10000, inputs: { carsCount: '2', volume: '44', dist: '540', rate: '700', contractCurrency: 'UAH', vehicles: [] } },
                { id: 'a2', userId: 'u1', status: 'accepted', createdAt: '2026-11-04T08:00:00.000Z', tripDate: '2026-11-04', routeName: 'Рейс', registryNo: '7', grossIncome: 91000, netProfit: 9000, inputs: { origin: 'Київ', destination: 'Львів', carsCount: '1', dist: '540', rate: '700', contractCurrency: 'UAH' } },
                { id: 'a3', userId: 'u1', status: 'cancelled', cancelReason: '', createdAt: '2026-11-05T08:00:00.000Z', tripDate: '2026-11-05', routeName: 'Маршрут 1', grossIncome: 1000, netProfit: -100, inputs: {} }
            ];
            setStudioView('history'); setHistoryOpen(true); renderSavedTable();
            out.history = document.getElementById('saved-section').innerText;
            out.placeholder = document.getElementById('history-search').placeholder;
            out.statusOptions = [...document.querySelectorAll('#history-status option')].map((o) => o.textContent);
            setStudioView('overview'); renderStudioOverview();
            out.overview = document.getElementById('studio-overview').innerText;
            setStudioView('registry');
            for (let i = 0; i < 60 && !document.querySelector('#registry-thead th'); i++) await new Promise((resolve) => setTimeout(resolve, 150));
            out.registry = document.getElementById('registry-section').innerText;
            out.thead = [...document.querySelectorAll('#registry-thead th')].map((th) => th.textContent);
            out.exportCsv = document.querySelector('.tc-history-export')?.innerText || '';
            openApprovalReview('a1');
            out.review = document.getElementById('tc-review').innerText;
            closeApprovalReview();
            return out;
        });
        assert.equal(r.kp, true);
        assert.equal(r.active, false);
        assert.equal(r.lang, 'uk');
        assert.equal(r.placeholder, 'Пошук: маршрут, клієнт, місто');
        for (const word of ['Заявки', 'Заявка', 'Маршрут 1', 'Київ → Львів', 'На погодженні', 'Скасована', 'Назва / маршрут', 'Дії']) assert.ok(r.history.includes(word) || r.statusOptions.includes(word), 'історія: ' + word);
        assert.ok(r.statusOptions.includes('Усі статуси') && r.statusOptions.includes('Чернетка') && r.statusOptions.includes('Відхилена'), 'варіанти статусу: ' + r.statusOptions.join('|'));
        for (const word of ['Огляд компанії', 'Тиждень', 'Місяць', 'Квартал']) assert.ok(r.overview.includes(word), 'огляд: ' + word);
        for (const word of ['Реєстр заявок', 'Усі статуси']) assert.ok(r.registry.includes(word), 'реєстр: ' + word);
        assert.ok(r.thead.includes('№ реєстру') && r.thead.includes('Маршрут') && r.thead.includes('Прибуток план'), r.thead.join('|'));
        assert.ok(r.review.includes('Погодити') && r.review.includes('Відхилити'), r.review);
        const text = [r.history, r.overview, r.registry, r.review].join('\n');
        assert.ok(!/Request registry|Requests|Overview|Approve|Reject|Dispatcher|Trip date|Name \/ route/.test(text), 'без англійських підписів: ' + text.slice(0, 300));
    } finally { await ctx.close().catch(() => {}); }
});
