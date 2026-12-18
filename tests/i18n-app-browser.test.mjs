// Браузер (режим ?preview=1): застосунок англійською на 390 / 1024 / 1366 / 1920 (light і dark), перемикач мови в меню користувача, мова профілю після входу,
// поле профілю «Мова інтерфейсу» замінено перемикачем. Без playwright-core / Chromium тести пропускаються.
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
const SIZES = [[390, 844], [1024, 768], [1366, 768], [1920, 1080]];
const CYR = /[А-Яа-яІіЇїЄє]/;
// Дозволене українське: демо-дані прев'ю, назви компаній, значення БД, плейсхолдери «—» і одиниці в прев'ю-даних.
const ALLOWED = /Агросвіт|^АГ$|Маршрут 1|Умань|Київ|Вінниця|Одеса|Ізмаїл|Львів|Захід Транс|Тягач|Вантажний|зерновоз|тент|^ТЗ$|грн|Доступ діє|Дохід|Витрати|Прибуток|Чистий|Запас|маржа|на 1 т|Тариф|Пальне|Екіпаж|ТО|Накладні|Податки|Супутні|Заявки|Усі |Без авто|Спочатку|За |Чернетка|На погодженні|Прийнята|Відхилена|Виконана|Скасована|Поріг|Зберегти|Автор|Факт|Внести|Фактич|Оплачений|Ставка|Супутні|штрафи|порожньо|Опис|У рейсі|Закрити|Дата|Назва|Клієнт|Статус|Дії|Маршрут/;
const ZONES = { shell: '#sticky-top', result: '#dispatcher-result', calcPanel: '#tc-op', nav: '#tc-calc-nav', map: '#tc-map-frame', help: '#tc-help-modal', del: '#tc-delete-modal' };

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
    const open = async (w, h, { lang = null, theme = 'light', url = '/?preview=1' } = {}) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, locale: 'uk-UA' });
        contexts.push(ctx);
        await ctx.addInitScript(([l, th]) => { try { if (l) localStorage.setItem('tc_lang', l); localStorage.setItem('tc_theme', th); } catch (e) { /* приватний режим */ } }, [lang, theme]);
        const p = await ctx.newPage();
        await fixture.goto(p, origin + url, { waitUntil: 'load' });
        await p.waitForFunction(() => typeof openUserMenu === 'function' && document.getElementById('tc-user-menu'));
        return p;
    };
    try { await fn(open); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}
const settled = (p, lang) => p.waitForFunction((l) => document.documentElement.lang === l && !document.documentElement.classList.contains('i18n-loading'), lang);
const leftovers = (p) => p.evaluate(([zones, cyr]) => {
    const re = new RegExp(cyr);
    const out = [];
    for (const [name, sel] of Object.entries(zones)) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = w.nextNode())) { const t = n.textContent.trim(); if (re.test(t) && !n.parentElement.closest('script,style,.tc-lang-list')) out.push(name + ': ' + t); }
    }
    return out;
}, [ZONES, CYR.source]);

test('браузер: застосунок англійською на 390 / 1024 / 1366 / 1920 (light і dark): lang=en, без горизонтального скролу, кнопки не на всю ширину', async (t) => {
    await withApp(t, async (open) => {
        for (const [w, h] of SIZES) {
            for (const theme of ['light', 'dark']) {
                const p = await open(w, h, { lang: 'en', theme });
                await settled(p, 'en');
                await p.waitForTimeout(300);
                const label = w + ' ' + theme;
                const m = await p.evaluate(() => ({
                    over: document.documentElement.scrollWidth - innerWidth,
                    title: (document.getElementById('studio-nav-calc') || {}).textContent,
                    wide: [...document.querySelectorAll('#sticky-top button, #tc-user-menu button, #dispatcher-result button')].filter((b) => b.offsetParent && b.getBoundingClientRect().width > innerWidth * 0.95).map((b) => b.id || b.className)
                }));
                assert.ok(m.over <= 0, 'без горизонтального скролу ' + label);
                assert.equal(m.title.trim(), 'Trip calculator', label);
                assert.deepEqual(m.wide, [], 'кнопки не на всю ширину ' + label);
                await p.context().close();
            }
        }
    });
});

test('браузер: en — видимі тексти оболонки, результату, панелі розрахунку й модалок без кирилиці (крім дозволеного списку); меню користувача й футер-примітка', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768, { lang: 'en' });
        await settled(p, 'en');
        await p.waitForTimeout(500);
        const bad = (await leftovers(p)).filter((x) => !ALLOWED.test(x.replace(/^[a-zA-Z]+: /, '')));
        assert.deepEqual(bad, [], 'неперекладене в зонах 1b-1');
        await p.evaluate(() => openUserMenu());
        const menu = await p.evaluate(() => document.getElementById('tc-user-menu').innerText);
        assert.ok(/Log out/.test(menu) && /Help and support/.test(menu), menu);
        assert.ok(!CYR.test(menu.replace(/Агросвіт|АГ/g, '')), 'меню користувача без кирилиці: ' + menu.match(/.{0,15}[А-Яа-яІіЇїЄє]+.{0,15}/));
        assert.ok(await p.locator('#tc-user-menu .tc-lang-btn').isVisible(), 'перемикач у меню');
        assert.match(await p.evaluate(() => document.querySelector('#tc-user-menu .tc-legal-note').textContent), /^Legal documents are available in Ukrainian only\.$/);
        await p.evaluate(() => openHelpModal());
        assert.ok(!CYR.test(await p.evaluate(() => document.getElementById('tc-help-modal').innerText)), 'help');
        await p.evaluate(() => { closeHelpModal(); openDeleteAccountDialog(); });
        assert.ok(!CYR.test(await p.evaluate(() => document.getElementById('tc-delete-modal').innerText)), 'delete');
    });
});

test('браузер: uk → en → uk повертає рівно початковий innerText оболонки й панелі розрахунку', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        await p.waitForTimeout(400);
        const snap = () => p.evaluate(() => ['#sticky-top', '#dispatcher-result', '#tc-user-menu'].map((s) => document.querySelector(s).innerText).join('\n---\n'));
        const before = await snap();
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        await p.waitForTimeout(300);
        assert.notEqual(await snap(), before);
        await p.evaluate(() => TcI18n.setLang('uk', { explicit: true, noUrl: true }));
        await settled(p, 'uk');
        await p.waitForTimeout(300);
        assert.equal(await snap(), before);
    });
});

test('браузер: перемикач у меню користувача: tc_lang=en, updateUser({data:{lang:"en"}}), URL не змінився; список не обрізається меню', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        await p.evaluate(() => { window.__updates = []; supabaseClient.auth.updateUser = (arg) => { window.__updates.push(arg); return Promise.resolve({ data: {}, error: null }); }; });
        const url = await p.evaluate(() => location.href);
        await p.evaluate(() => openUserMenu());
        await p.locator('#tc-user-menu .tc-lang-btn').click();
        const opt = p.locator('#tc-user-menu .tc-lang-list .tc-lang-opt[data-lang="en"]');
        assert.ok(await opt.isVisible(), 'список видно');
        const box = await opt.boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= 1366 && box.y + box.height <= 768, 'список у межах вікна: ' + JSON.stringify(box));
        await opt.click();
        await settled(p, 'en');
        assert.equal(await p.evaluate(() => localStorage.getItem('tc_lang')), 'en');
        assert.deepEqual(await p.evaluate(() => window.__updates), [{ data: { lang: 'en' } }]);
        assert.equal(await p.evaluate(() => location.href), url, 'усередині застосунку URL не змінюється');
        assert.equal(await p.evaluate(() => document.getElementById('tc-user-menu').hidden), false, 'меню не закрилось');
    });
});

test('браузер: мова профілю після входу: metadata en без tc_lang → en і tc_lang записано; tc_lang=uk сильніший; ru застосовується; pl ігнорується', async (t) => {
    await withApp(t, async (open) => {
        const cases = [
            [{ lang: null, meta: 'en' }, 'en', 'en'],
            [{ lang: 'uk', meta: 'en' }, 'uk', 'uk'],
            [{ lang: null, meta: 'ru' }, 'ru', 'ru'],
            [{ lang: null, meta: 'pl' }, 'uk', null],
            [{ lang: null, meta: undefined }, 'uk', null]
        ];
        for (const [{ lang, meta }, expectLang, expectStored] of cases) {
            const p = await open(1366, 768, { lang });
            await p.evaluate((m) => applyProfileLang({ user_metadata: m === undefined ? {} : { lang: m } }), meta);
            await settled(p, expectLang);
            assert.equal(await p.evaluate(() => localStorage.getItem('tc_lang')), expectStored, JSON.stringify([lang, meta]));
            await p.context().close();
        }
    });
});

test('браузер: профіль у кабінеті: поля «Мова інтерфейсу» (select) немає, є перемикач; збереження не надсилає lang', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        const r = await p.evaluate(() => {
            currentOrgRole = 'owner';
            isKP = () => false;
            resetCabinet();
            openCabinet();
            return {
                select: !!document.getElementById('cab-coLang'),
                switcher: !!document.querySelector('#cabinet-screen .cab-lang .tc-lang-btn'),
                fields: COMPANY_PROFILE_FIELDS.map((f) => f.key)
            };
        });
        assert.equal(r.select, false);
        assert.equal(r.switcher, true);
        assert.equal(r.fields.includes('coLang'), false);
    });
});

test('браузер: результат розрахунку й підказки перемальовуються при зміні мови без запиту на сервер і без зміни лічильника демо', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        await p.evaluate(() => {
            window.__fetches = 0;
            const original = window.fetch;
            window.fetch = function () { window.__fetches++; return original.apply(this, arguments); };
            const result = { grossIncome: 184250, netIncome: 184250, marginalIncome: 70000, ebitda: 48000, netProfit: 28450, profitabilityPct: 15.4, breakevenFullPerTon: 612, breakevenMarginPerTon: 500, breakevenEbitdaPerTon: 550, breakevenGapPerTon: 30, marginPerTon: 100, ebitdaPerTon: 80, fuelAndAdblueTotal: 62000, driverTotal: 1000, toTotal: 1000, extrasTotal: 0, taxesTotal: 9000, overheadTotal: 12000, assignedTonnage: 20, detailedRows: [] };
            const payload = { volume: 20, rate: 1000, calcType: 'готівковий' };
            lastExport = { payload, result, routeName: 'Тест' };
            applyCalcResult(result, payload, 'Тест', calcRequestId);
            demoHintT('app.calc.params_changed_press', 'Параметри змінено. Натисніть «Розрахувати», щоб оновити результат.');
            document.getElementById('demo-used').innerText = '3';
        });
        const snap = () => p.evaluate(() => ({ ton: document.getElementById('res-margin-ton').innerText, gap: document.getElementById('res-breakeven-gap').innerText, hint: document.getElementById('demo-hint').innerText, used: document.getElementById('demo-used').innerText, fetches: window.__fetches, keep: !!lastExport }));
        const ukSnap = await snap();
        assert.match(ukSnap.ton, /^на 1 т:/);
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        await p.waitForTimeout(300);
        const enSnap = await snap();
        assert.match(enSnap.ton, /^per 1 t:/, enSnap.ton);
        assert.match(enSnap.gap, /^Headroom/, enSnap.gap);
        assert.match(enSnap.hint, /^Parameters changed/, enSnap.hint);
        assert.equal(enSnap.fetches, 0, 'запиту на сервер немає');
        assert.equal(enSnap.used, '3', 'лічильник демо не змінився');
        assert.equal(enSnap.keep, true);
        await p.evaluate(() => TcI18n.setLang('uk', { explicit: true, noUrl: true }));
        await settled(p, 'uk');
        await p.waitForTimeout(300);
        assert.deepEqual(await snap(), ukSnap);
    });
});

test('браузер: банер незаповнених полів перекладається при зміні мови, порожній результат не перемальовується', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768, { lang: 'en' });
        await settled(p, 'en');
        await p.evaluate(() => {
            const mh = document.getElementById('missing-hint');
            mh.innerHTML = missingBannerHtml([['dist'], ['rt-return-dist']]);
            mh.dataset.shownIds = 'dist,rt-return-dist';
            mh.style.display = '';
            clearCalcVisuals();
            appRerender();
        });
        const text = await p.evaluate(() => document.getElementById('missing-hint').innerText);
        assert.match(text, /The highlighted fields are required to calculate/);
        assert.match(text, /Distance, Leg D→A/);
        assert.ok(!CYR.test(text), text);
        assert.equal(await p.evaluate(() => lastExport), null, 'порожній результат не відновлюється');
        assert.match(await p.evaluate(() => document.getElementById('res-breakeven-op').textContent), /^margin — · EBITDA —$/);
    });
});

test('браузер: назва «Заявка» не залежить від мови: підпис однаковий, показ перекладається, експорти й дані лишаються українськими', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        const probe = () => p.evaluate(() => {
            document.getElementById('route-name').value = '';
            return { sig: formCalcSignature(), show: displayRouteName('Заявка'), showEn: displayRouteName('Request'), custom: displayRouteName('Умань — Ізмаїл'), canon: canonRouteName('Request') };
        });
        const uk = await probe();
        assert.equal(uk.show, 'Заявка');
        assert.equal(uk.custom, 'Умань — Ізмаїл');
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        const en = await probe();
        assert.equal(en.show, 'Request');
        assert.equal(en.showEn, 'Request');
        assert.equal(en.custom, 'Умань — Ізмаїл');
        assert.equal(en.canon, 'Заявка');
        assert.equal(en.sig, uk.sig, 'підпис не залежить від мови');
        // відкрита збережена заявка: у полі показаний переклад, підпис рахується від збереженого значення
        await p.evaluate(() => { applyTripInputs({}, 'Заявка'); });
        assert.equal(await p.evaluate(() => document.getElementById('route-name').value), 'Request');
        assert.equal(await p.evaluate(() => formCalcSignature()), uk.sig);
        // перемальовування не запускає анімацію KPI
        await p.evaluate(() => {
            const result = { grossIncome: 1, netIncome: 1, marginalIncome: 1, ebitda: 1, netProfit: 1, profitabilityPct: 1, breakevenFullPerTon: 1, marginPerTon: 1, ebitdaPerTon: 1, assignedTonnage: 1, detailedRows: [] };
            lastExport = { payload: { volume: 1, rate: 1 }, result, routeName: 'preview' };
            document.querySelectorAll('.tc-flash').forEach((e) => e.classList.remove('tc-flash'));
            appRerender();
        });
        assert.equal(await p.evaluate(() => document.querySelectorAll('.tc-flash').length), 0);
    });
});

test('браузер: маркер прев’ю — lastExport.preview, а не назва маршруту: маршрут «preview» від користувача перемальовується, фікстура прев’ю — ні', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        const draw = (flags) => p.evaluate((extraFlags) => {
            const result = { grossIncome: 1, netIncome: 1, marginalIncome: 70000, ebitda: 1, netProfit: 1, profitabilityPct: 1, breakevenFullPerTon: 1, marginPerTon: 100, ebitdaPerTon: 1, assignedTonnage: 1, detailedRows: [] };
            const payload = { volume: 1, rate: 1 };
            lastExport = Object.assign({ payload, result, routeName: 'preview' }, extraFlags);
            applyCalcResult(result, payload, 'preview', calcRequestId, true);
            return document.getElementById('res-margin-ton').innerText;
        }, flags);
        assert.match(await draw({}), /^на 1 т:/);
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        await p.waitForTimeout(200);
        assert.match(await p.evaluate(() => document.getElementById('res-margin-ton').innerText), /^per 1 t:/, 'назва «preview» від користувача не блокує перемальовування');
        await p.evaluate(() => TcI18n.setLang('uk', { explicit: true, noUrl: true }));
        await settled(p, 'uk');
        assert.match(await draw({ preview: true }), /^на 1 т:/);
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        await p.waitForTimeout(200);
        assert.match(await p.evaluate(() => document.getElementById('res-margin-ton').innerText), /^на 1 т:/, 'фікстура прев’ю (preview: true) не перемальовується');
    });
});
