// Браузер (?preview=1): перемикач мови в шапці застосунку (перед кнопкою теми): спільний стан із меню й профілем, збереження, клавіатура, адаптив, Контроль+ без перемикача.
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
const SIZES = [[360, 740], [390, 844], [1024, 768], [1366, 768], [1920, 1080]];
const BTN = '.tc-head-end .tc-head-lang .tc-lang-btn';

async function withApp(t, fn, { kp = false } = {}) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server(kp ? 'head-kp' : 'head', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        let p = new URL(req.url, 'http://x').pathname;
        if (p === '/') p = '/index.html';
        const f = join(ROOT, decodeURIComponent(p));
        if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
        res.end(f.endsWith('index.html') ? localizeHtml(readFileSync(f, 'utf8')).replace('<html lang="uk">', kp ? '<html lang="uk" data-app="kp">' : '<html lang="uk">') : readFileSync(f));
    });
    const contexts = [];
    const open = async (w, h, { lang = null, theme = 'light' } = {}) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, locale: 'uk-UA' });
        contexts.push(ctx);
        await ctx.addInitScript(([l, th]) => { try { if (l) localStorage.setItem('tc_lang', l); localStorage.setItem('tc_theme', th); } catch (e) { /* приватний режим */ } }, [lang, theme]);
        const p = await ctx.newPage();
        p.__calc = 0;
        p.on('request', (r) => { if (/\/api\/calculate/.test(r.url())) p.__calc += 1; });
        await fixture.goto(p, origin + '/?preview=1', { waitUntil: 'load' });
        await p.waitForFunction(() => typeof openUserMenu === 'function' && document.getElementById('tc-user-menu'));
        return p;
    };
    try { await fn(open); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}
const settled = (p, lang) => p.waitForFunction((l) => document.documentElement.lang === l && !document.documentElement.classList.contains('i18n-loading'), lang);
const labels = (p) => p.evaluate(() => [...document.querySelectorAll('[data-lang-switch] .tc-lang-btn')].map((b) => b.textContent.replace('▾', '').trim()));

test('шапка: перемикач перед кнопкою теми; EN у шапці → lang=en, tc_lang=en, підписи в меню й профілі «EN», updateUser один раз, URL і запити не змінюються; UA у меню → шапка «UA»', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        await p.evaluate(() => { window.__updates = []; supabaseClient.auth.updateUser = (arg) => { window.__updates.push(arg); return Promise.resolve({ data: {}, error: null }); }; });
        assert.ok(await p.locator(BTN).isVisible());
        const order = await p.evaluate(() => {
            const end = document.querySelector('.tc-head-end');
            const kids = [...end.children].map((c) => (c.classList.contains('tc-head-lang') ? 'lang' : c.classList.contains('tc-icon-btn') && !c.classList.contains('tc-burger') ? 'theme' : c.id || c.className));
            return kids.slice(0, 2);
        });
        assert.deepEqual(order, ['lang', 'theme']);
        assert.equal(await p.locator(BTN).getAttribute('aria-label'), 'Мова інтерфейсу: Українська');
        assert.equal(await p.locator(BTN).getAttribute('aria-haspopup'), 'listbox');
        const url = await p.evaluate(() => location.href);
        const calc0 = p.__calc;
        await p.locator(BTN).click();
        await p.locator('.tc-head-lang .tc-lang-opt[data-lang="en"]').click();
        await settled(p, 'en');
        assert.equal(await p.evaluate(() => localStorage.getItem('tc_lang')), 'en');
        assert.deepEqual(await p.evaluate(() => window.__updates), [{ data: { lang: 'en' } }]);
        assert.equal(await p.locator(BTN).getAttribute('aria-label'), 'Interface language: English');
        assert.deepEqual((await labels(p)).filter((x) => x), Array((await labels(p)).filter((x) => x).length).fill('EN'));
        assert.ok((await labels(p)).filter((x) => x === 'EN').length >= 2, 'шапка + меню');
        await p.evaluate(() => openUserMenu());
        await p.locator('#tc-user-menu .tc-lang-btn').click();
        await p.locator('#tc-user-menu .tc-lang-opt[data-lang="uk"]').click();
        await settled(p, 'uk');
        assert.equal((await p.locator(BTN).innerText()).replace('▾', '').trim(), 'UA');
        assert.equal(await p.evaluate(() => location.href), url);
        assert.equal(p.__calc, calc0, 'жодного запиту /api/calculate');
        assert.equal((await p.evaluate(() => window.__updates)).length, 2, 'по одному updateUser на явну зміну');
    });
});

test('шапка: клавіатура — Enter відкриває, ↓/↑/Home/End, Escape закриває й повертає фокус, Tab закриває; aria-expanded', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 768);
        await settled(p, 'uk');
        const list = p.locator('.tc-head-lang .tc-lang-list');
        await p.locator(BTN).focus();
        await p.keyboard.press('Enter');
        assert.equal(await p.locator(BTN).getAttribute('aria-expanded'), 'true');
        assert.ok(await list.isVisible());
        await p.keyboard.press('ArrowDown');
        assert.equal(await p.evaluate(() => document.activeElement.getAttribute('data-lang')), 'en');
        await p.keyboard.press('Home');
        assert.equal(await p.evaluate(() => document.activeElement.getAttribute('data-lang')), 'uk');
        await p.keyboard.press('End');
        assert.equal(await p.evaluate(() => document.activeElement.getAttribute('data-lang')), 'ru', 'End — остання мова списку');
        await p.keyboard.press('ArrowUp');
        assert.equal(await p.evaluate(() => document.activeElement.getAttribute('data-lang')), 'en', 'ArrowUp з ru → en');
        await p.keyboard.press('ArrowDown');
        assert.equal(await p.evaluate(() => document.activeElement.getAttribute('data-lang')), 'ru', 'ArrowDown з en → ru');
        await p.keyboard.press('End');
        assert.equal(await p.evaluate(() => document.activeElement.getAttribute('data-lang')), 'ru');
        await p.keyboard.press('Escape');
        assert.equal(await p.locator(BTN).getAttribute('aria-expanded'), 'false');
        assert.ok(await p.evaluate((s) => document.activeElement === document.querySelector(s), BTN), 'фокус повернуто на кнопку');
        await p.keyboard.press('ArrowDown');
        assert.ok(await list.isVisible());
        await p.keyboard.press('Tab');
        assert.equal(await p.locator(BTN).getAttribute('aria-expanded'), 'false');
    });
});

test('шапка: 390 / 1024 / 1366 / 1920, light і dark, uk і en: без скролу вбік, в одному рядку з темою, не обрізана, за розміром вмісту, список у межах екрана', async (t) => {
    await withApp(t, async (open) => {
        for (const [w, h] of SIZES) for (const theme of ['light', 'dark']) for (const lang of ['uk', 'en']) {
            const p = await open(w, h, { lang, theme });
            await settled(p, lang);
            const label = [w, theme, lang].join(' ');
            const m = await p.evaluate(([btnSel]) => {
                const b = document.querySelector(btnSel).getBoundingClientRect();
                const theme = document.querySelector('.tc-head-end > .tc-icon-btn:not(.tc-burger)').getBoundingClientRect();
                const burger = document.getElementById('tc-burger-btn').getBoundingClientRect();
                const avatar = document.getElementById('tc-avatar-btn').getBoundingClientRect();
                const bar = document.querySelector('.tc-topbar').getBoundingClientRect();
                return { b, theme, burger, avatar, bar, over: document.documentElement.scrollWidth - innerWidth, vw: innerWidth, burgerShown: getComputedStyle(document.getElementById('tc-burger-btn')).display !== 'none' };
            }, [BTN]);
            assert.ok(m.over <= 0, label + ': горизонтальний скрол ' + m.over);
            assert.ok(m.b.width > 0 && m.b.height >= 36, label + ': розмір цілі дотику ' + m.b.height);
            assert.ok(Math.abs((m.b.top + m.b.height / 2) - (m.theme.top + m.theme.height / 2)) < 3, label + ': в одному рядку з темою');
            assert.ok(m.b.right <= m.theme.left + 1, label + ': перед кнопкою теми');
            assert.ok(m.b.left >= 0 && m.b.right <= m.vw, label + ': не обрізана');
            assert.ok(m.b.width <= m.vw * 0.5 && m.b.width < 120, label + ': за розміром вмісту ' + m.b.width);
            assert.ok(m.avatar.right <= m.vw + 1 && (!m.burgerShown || m.burger.right <= m.vw + 1), label + ': аватар і бургер не обрізані');
            // 390 і 1366+: шапка в один ряд; 1024: таби за задумом переносяться (103px і на main без перемикача) — не вища за наявну
            assert.ok(m.bar.height < (w === 1024 ? 106 : 80), label + ': висота шапки ' + m.bar.height);
            await p.locator(BTN).click();
            const opt = await p.locator('.tc-head-lang .tc-lang-opt').first().boundingBox();
            const lr = await p.locator('.tc-head-lang .tc-lang-list').boundingBox();
            assert.ok(lr && lr.x >= 0 && lr.x + lr.width <= w && lr.y + lr.height <= h, label + ': список у межах екрана ' + JSON.stringify(lr));
            assert.ok(opt);
            await p.context().close();
        }
    });
});

test('Контроль+ (data-app="kp"): той самий перемикач у шапці, без горизонтального виходу за край', async (t) => {
    await withApp(t, async (open) => {
        for (const [w, h] of [[390, 844], [1366, 768]]) {
            const p = await open(w, h, { lang: 'en' });
            const r = await p.evaluate(() => {
                const c = document.querySelector('.tc-head-lang');
                return { kp: document.documentElement.getAttribute('data-app'), btns: document.querySelectorAll('.tc-head-lang .tc-lang-btn').length, display: c && getComputedStyle(c).display, over: document.documentElement.scrollWidth - innerWidth };
            });
            assert.equal(r.kp, 'kp');
            assert.equal(r.btns, 1);
            assert.notEqual(r.display, 'none');
            assert.ok(r.over <= 0);
            const ok = await p.evaluate(() => { placeViewSwitch(); return !!document.getElementById('tc-view-switch'); });
            assert.ok(ok);
            await p.context().close();
        }
    }, { kp: true });
});
