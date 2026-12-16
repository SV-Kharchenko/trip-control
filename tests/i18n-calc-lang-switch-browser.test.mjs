// Калькулятор рейсу після зміни мови БЕЗ перезавантаження: uk→en (кирилиці немає) і en→uk (DOM рівно як початковий uk).
// Вузли створює JS один раз, тому перевіряємо кожну секцію меню, «Детально» і порахований результат.
// Українське дозволене лише для даних (див. DATA_ALLOWED у helpers/calc-dom.mjs), без списку ALLOWED із i18n-app-browser.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';
import { collectDom, cyrillicLeftovers, DATA_ALLOWED, seedResult, seedServerResult, snapshotStates, withoutDrift } from './helpers/calc-dom.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

async function withApp(t, fn) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server('site', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        let p = new URL(req.url, 'http://x').pathname;
        if (p === '/') p = '/index.html';
        const f = join(ROOT, decodeURIComponent(p));
        if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
        res.end(f.endsWith('index.html') ? localizeHtml(readFileSync(f, 'utf8')) : readFileSync(f));
    });
    const contexts = [];
    const open = async (w, h, { lang = null, theme = 'light' } = {}) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, locale: 'uk-UA' });
        contexts.push(ctx);
        await ctx.addInitScript(([l, th]) => { try { if (l) localStorage.setItem('tc_lang', l); localStorage.setItem('tc_theme', th); } catch (e) { /* приватний режим */ } }, [lang, theme]);
        const p = await ctx.newPage();
        await fixture.goto(p, origin + '/?preview=1', { waitUntil: 'load' });
        await p.waitForFunction(() => typeof openUserMenu === 'function' && document.getElementById('tc-calc-nav') && document.getElementById('tc-kpi-bar'));
        return p;
    };
    try { await fn(open); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}
const settled = (p, lang) => p.waitForFunction((l) => document.documentElement.lang === l && !document.documentElement.classList.contains('i18n-loading'), lang);
const setLang = async (p, lang) => { await p.evaluate((l) => TcI18n.setLang(l, { explicit: true, noUrl: true }), lang); await settled(p, lang); await p.waitForTimeout(400); };

test('калькулятор: uk → en на сторінці — у жодній секції, у «Детально» і в результаті немає українських службових підписів', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        await p.waitForTimeout(400);
        await seedResult(p);
        await setLang(p, 'en');
        const states = await snapshotStates(p);
        assert.deepEqual(cyrillicLeftovers(states), []);
    });
});

test('калькулятор: uk → en → uk повертає DOM рівно до початкового uk; введені дані, секція, «Детально» і результат не губляться', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        await p.waitForTimeout(400);
        await seedResult(p);
        await p.evaluate(() => { document.getElementById('route-name').value = 'Мій рейс'; updateOnePage(); });
        await p.waitForTimeout(200);
        const before = await snapshotStates(p);
        await p.click('#tc-calc-nav .tc-nav-item[data-key="fuel"]');
        await setLang(p, 'en');
        const kept = await p.evaluate(() => ({
            name: document.getElementById('route-name').value,
            current: document.querySelector('#tc-calc-nav [aria-current="page"]').getAttribute('data-key'),
            title: document.getElementById('tc-sec-title').textContent, sub: document.getElementById('tc-sec-sub').textContent,
            profit: document.getElementById('kb-profit').textContent,
        }));
        assert.deepEqual([kept.name, kept.current], ['Мій рейс', 'fuel'], 'дані користувача й секція збережені');
        assert.equal(/[А-Яа-яІіЇїЄє]/.test(kept.title + kept.sub), false, 'шапка секції англійською: ' + kept.title + ' / ' + kept.sub);
        assert.notEqual(kept.profit, '—', 'результат на місці');
        await setLang(p, 'uk');
        const after = await snapshotStates(p);
        assert.deepEqual(Object.keys(after), Object.keys(before));
        for (const key of Object.keys(before)) assert.deepEqual(withoutDrift(after[key]), withoutDrift(before[key]), 'стан ' + key + ' після uk → en → uk');
    });
});

test('калькулятор: Контроль+/сайт відкрито англійською → uk: DOM збігається з еталоном uk (англійських залишків немає)', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768, { lang: 'en' });
        await settled(p, 'en');
        await p.waitForTimeout(400);
        await seedResult(p);
        await setLang(p, 'uk');
        const states = await snapshotStates(p);
        const golden = JSON.parse(readFileSync(join(ROOT, 'tests/fixtures/calc-dom-uk-golden.json'), 'utf8'));
        for (const key of Object.keys(golden)) assert.deepEqual(withoutDrift(states[key]), withoutDrift(golden[key]), 'стан ' + key + ' після en → uk');
    });
});

test('калькулятор: «Детально» відкрито під час зміни мови — режим лишається, підписи перекладені в обидва боки', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        await p.waitForTimeout(400);
        await seedResult(p);
        await p.evaluate(() => setCalcDetail(true));
        const read = () => p.evaluate(() => ({ detail: document.body.getAttribute('data-calc-detail'), back: document.getElementById('tc-det-back').textContent, kpi: document.getElementById('kb-detail').textContent }));
        const ukView = await read();
        await setLang(p, 'en');
        const enView = await read();
        assert.equal(enView.detail, '1');
        assert.equal(/[А-Яа-яІіЇїЄє]/.test(enView.back + enView.kpi), false, JSON.stringify(enView));
        await setLang(p, 'uk');
        assert.deepEqual(await read(), ukView);
    });
});

test('калькулятор: поля адрес («напр. …») і конвертер курсів перекладаються при зміні мови; значення option не міняються', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        await p.waitForTimeout(400);
        await p.evaluate(() => {
            const host = document.createElement('div');
            host.id = 'zz-host';
            host.innerHTML = '<div id="zz-wrap"></div><input type="hidden" id="zz-hidden">';
            document.body.appendChild(host);
            createOsmAddressField('zz-wrap', 'zz-hidden', TcI18n.ref('app.cabinet.e_g_zhytomyr', 'напр. Житомир'));
        });
        const ph = () => p.evaluate(() => ({ input: document.getElementById('zz-hidden-osm').placeholder, conv: document.getElementById('conv-res').textContent, ret: Array.from(document.querySelectorAll('#return-mode option')).map((o) => o.value) }));
        const uk = await ph();
        assert.equal(uk.input, 'напр. Житомир');
        assert.equal(uk.conv, '0 грн');
        await setLang(p, 'en');
        const en = await ph();
        assert.match(en.input, /^e\.g\./);
        assert.equal(en.conv, '0 UAH');
        assert.deepEqual(en.ret, uk.ret, 'значення option не змінюються');
        await setLang(p, 'uk');
        assert.deepEqual(await ph(), uk);
    });
});

test('калькулятор: справжній результат сервера (зворотний вантаж, кілька авто, USD) перемальовується в обидва боки без кирилиці й без нового запиту', async (t) => {
    process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://example.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-service-role-key';
    const calc = await import('../api/calculate.js');
    const { SCENARIOS, runScenario } = await import('./helpers/calc-view-scenarios.mjs');
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        await p.waitForTimeout(400);
        await p.evaluate(() => { window.__fetches = 0; const f = window.fetch; window.fetch = function () { window.__fetches++; return f.apply(this, arguments); }; });
        for (const name of ['round_trip_warning', 'vehicles_round_trip', 'vehicles_usd', 'fact_extra']) {
            const scenario = SCENARIOS[name];
            const result = JSON.parse(JSON.stringify(await runScenario(calc, scenario)));
            await seedServerResult(p, result, scenario.body);
            await p.evaluate(() => setCalcDetail(true));
            await p.waitForTimeout(100);
            const ukDom = await collectDom(p);
            await setLang(p, 'en');
            const enDom = await collectDom(p);
            const plates = /AA\d{4}KA|Тест/g;
            const bad = Object.entries(enDom).filter(([, text]) => /[А-Яа-яІіЇїЄє]/.test(text.replace(plates, '').replace(DATA_ALLOWED, ''))).map(([k, v]) => name + ' ' + k.slice(-80) + ' = ' + v);
            assert.deepEqual(bad, [], name);
            await setLang(p, 'uk');
            assert.deepEqual(withoutDrift(await collectDom(p)), withoutDrift(ukDom), name + ': uk → en → uk');
            await p.evaluate(() => setCalcDetail(false));
        }
        assert.equal(await p.evaluate(() => window.__fetches), 0, 'перемальовування не робить запитів на сервер');
    });
});
