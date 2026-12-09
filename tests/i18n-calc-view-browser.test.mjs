// Браузер (?preview=1), PR 1d: текст результату з result.view на 390 / 1024 / 1366 / 1920 (light і dark) для uk і en: без скролу вбік, обрізаних кнопок,
// кирилиці в en (крім підписів авто); зміна мови перемальовує блоки без нового запиту; Контроль+ — українською; чужі підписи авто лишаються текстом.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
const calc = await import('../api/calculate.js');
const { SCENARIOS, runScenario } = await import('./helpers/calc-view-scenarios.mjs');

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());
const SIZES = [[390, 844], [1024, 768], [1366, 768], [1920, 1080]];
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const golden = JSON.parse(readFileSync(new URL('./fixtures/i18n-calc-view-uk-golden.json', import.meta.url), 'utf8'));
const BLOCKS = ['#trip-volume-info', '#rt-info', '#podacha-info', '#fuel-summary-box', '#cost-breakdown', '#cost-warnings', '#vehicle-breakdown'];

async function withApp(t, fn, { kp = false } = {}) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server(kp ? 'site-kp' : 'site', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        let p = new URL(req.url, 'http://x').pathname;
        if (p === '/') p = '/index.html';
        const f = join(ROOT, decodeURIComponent(p));
        if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
        const body = f.endsWith('index.html') ? localizeHtml(readFileSync(f, 'utf8')).replace('<html lang="uk">', kp ? '<html lang="uk" data-app="kp">' : '<html lang="uk">') : readFileSync(f);
        res.end(body);
    });
    const contexts = [];
    const open = async (w, h, { lang = null, theme = 'light' } = {}) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, locale: 'uk-UA' });
        contexts.push(ctx);
        await ctx.addInitScript(([l, th]) => { try { if (l) localStorage.setItem('tc_lang', l); localStorage.setItem('tc_theme', th); } catch (e) { /* приватний режим */ } }, [lang, theme]);
        const p = await ctx.newPage();
        p.__fetches = 0;
        p.on('request', (r) => { if (/\/api\/calculate/.test(r.url())) p.__fetches += 1; });
        await fixture.goto(p, origin + '/?preview=1', { waitUntil: 'load' });
        await p.waitForFunction(() => typeof applyCalcResult === 'function' && document.getElementById('cost-breakdown'));
        return p;
    };
    try { await fn(open); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}
const settled = (p, lang) => p.waitForFunction((l) => document.documentElement.lang === l && !document.documentElement.classList.contains('i18n-loading'), lang);
const result = async (name) => JSON.parse(JSON.stringify(await runScenario(calc, SCENARIOS[name])));
const show = (p, res, payload) => p.evaluate(([r, pl]) => {
    isKP = () => false;
    lastExport = { result: r, payload: pl, routeName: 'X', preview: false };
    applyCalcResult(r, pl, 'X', null, true);
}, [res, payload]);
const texts = (p) => p.evaluate((sels) => Object.fromEntries(sels.map((s) => [s, (document.querySelector(s) || { innerText: '' }).innerText])), BLOCKS);

test('браузер: результат (uk) = серверні тексти з main; en — без кирилиці; зміна мови перемальовує без нового запиту; XSS у підписі авто — текст', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 900, { lang: 'uk' });
        await settled(p, 'uk');
        for (const name of ['golden_0', 'round_trip_warning', 'vehicles_round_trip_warning', 'vehicles_html_label', 'extras', 'empty_costs', 'vat']) {
            const res = await result(name);
            const old = golden[name].result;
            await show(p, res, SCENARIOS[name].body);
            const tx = await texts(p);
            assert.equal(tx['#trip-volume-info'], old.tripVolumeText, name);
            assert.equal(tx['#rt-info'], old.rtInfoText, name);
            assert.equal(tx['#podacha-info'], old.podachaText, name);
            assert.equal(tx['#fuel-summary-box'], old.fuelSummaryText, name);
            const names = await p.evaluate(() => [...document.querySelectorAll('#cost-breakdown tr td:first-child')].map((td) => td.textContent.replace(/ПДВ, довідково[\s\S]*$/, '').trim()));
            const expected = old.detailedRows.map((r) => r.name);
            names.forEach((n, i) => assert.ok(n.startsWith(expected[i]), name + ': «' + n + '» ≠ «' + expected[i] + '»'));
        }
        // перемикання мови при показаному результаті: без нового запиту, стан (вибраний результат) лишається
        const res = await result('vehicles_round_trip_warning');
        await show(p, res, SCENARIOS.vehicles_round_trip_warning.body);
        const before = p.__fetches;
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        let en = await texts(p);
        assert.match(en['#trip-volume-info'], /^By vehicle: AA0001KA 30 t · AA0002KA 30 t \| total 60 t \| 🔄 Round trip: 84 t$/);
        assert.match(en['#rt-info'], /^AA0001KA: Return runs: 2 of 2 available, 42 t \|/);
        for (const [sel, text] of Object.entries(en)) assert.equal(CYR.test(text.replace(/AA000\dKA/g, '')), false, sel + ': ' + text.slice(0, 80));
        assert.equal(await p.evaluate(() => document.getElementById('rt-info').classList.contains('is-warning')), true);
        await p.evaluate(() => TcI18n.setLang('uk', { explicit: true, noUrl: true }));
        await settled(p, 'uk');
        assert.equal((await texts(p))['#trip-volume-info'], golden.vehicles_round_trip_warning.result.tripVolumeText);
        assert.equal(p.__fetches, before, 'жодного нового запиту /api/calculate');
        // XSS: підпис авто з тегами — текст
        const evil = await result('vehicles_html_label');
        await show(p, evil, SCENARIOS.vehicles_html_label.body);
        const dom = await p.evaluate(() => ({ imgs: document.querySelectorAll('#vehicle-breakdown img, #trip-volume-info img, #cost-breakdown img').length, pwned: window.__pwned === 1, text: document.getElementById('vehicle-breakdown').innerText }));
        assert.equal(dom.imgs, 0);
        assert.equal(dom.pwned, false);
        assert.ok(dom.text.includes('<b>AA1</b>'), 'підпис показано як текст');
        assert.deepEqual(p.__fetches, before);
    });
});

test('браузер: результат на 390 / 1024 / 1366 / 1920 (light і dark) для uk і en: без скролу вбік, кнопка попередження за розміром вмісту, блоки не вилазять', async (t) => {
    await withApp(t, async (open) => {
        for (const [w, h] of SIZES) {
            for (const theme of ['light', 'dark']) {
                for (const lang of ['uk', 'en']) {
                    const p = await open(w, h, { lang, theme });
                    await settled(p, lang);
                    const label = w + ' ' + theme + ' ' + lang;
                    for (const name of ['vehicles_round_trip_warning', 'empty_costs', 'round_trip_warning', 'refrigerator']) {
                        await show(p, await result(name), SCENARIOS[name].body);
                        await p.waitForTimeout(80);
                        const m = await p.evaluate((sels) => {
                            const bad = [];
                            for (const s of sels) {
                                const el = document.querySelector(s);
                                if (!el || !el.offsetParent) continue;
                                if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX === 'visible') bad.push(s + ' ' + el.scrollWidth + '>' + el.clientWidth);
                            }
                            document.querySelectorAll('#cost-warnings button, #vehicle-breakdown button').forEach((b) => {
                                if (!b.offsetParent) return;
                                const r = b.getBoundingClientRect();
                                if (r.right > innerWidth + 1 || r.left < -1) bad.push('кнопка поза екраном: ' + b.textContent.slice(0, 30));
                                if (b.scrollWidth > b.clientWidth + 2) bad.push('кнопка обрізана: ' + b.textContent.slice(0, 30));
                                if (innerWidth > 500 && b.getBoundingClientRect().width > innerWidth * 0.9) bad.push('кнопка розтягнута: ' + b.textContent.slice(0, 30));
                            });
                            return { over: document.documentElement.scrollWidth - innerWidth, bad };
                        }, BLOCKS);
                        assert.ok(m.over <= 0, 'без горизонтального скролу ' + label + ' ' + name + ' (' + m.over + ')');
                        assert.deepEqual(m.bad, [], label + ' ' + name);
                    }
                    if (lang === 'en') {
                        const tx = await texts(p);
                        for (const [sel, text] of Object.entries(tx)) assert.equal(CYR.test(text.replace(/AA000\dKA/g, '')), false, label + ' ' + sel);
                    }
                    await p.context().close();
                }
            }
        }
    });
});

test('Контроль+ (html[data-app="kp"]) з tc_lang=en: текст результату українською, ті самі рядки, що серверні', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 900, { lang: 'en' });
        const res = await result('vehicles_round_trip_warning');
        await p.evaluate(([r, pl]) => { lastExport = { result: r, payload: pl, routeName: 'X', preview: false }; applyCalcResult(r, pl, 'X', null, true); }, [res, SCENARIOS.vehicles_round_trip_warning.body]);
        const tx = await texts(p);
        assert.equal(await p.evaluate(() => document.documentElement.getAttribute('data-app')), 'kp');
        assert.equal(await p.evaluate(() => TcI18n.isActive()), false);
        assert.equal(tx['#trip-volume-info'], golden.vehicles_round_trip_warning.result.tripVolumeText);
        assert.equal(tx['#rt-info'], golden.vehicles_round_trip_warning.result.rtInfoText);
        assert.equal(tx['#fuel-summary-box'], golden.vehicles_round_trip_warning.result.fuelSummaryText);
    }, { kp: true });
});

test('сумісність у браузері: відповідь без view показує старі текстові поля як раніше', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 900, { lang: 'en' });
        await settled(p, 'en');
        const res = await result('golden_0');
        delete res.view;
        await show(p, res, SCENARIOS.golden_0.body);
        const tx = await texts(p);
        assert.equal(tx['#trip-volume-info'], golden.golden_0.result.tripVolumeText);
    });
});
