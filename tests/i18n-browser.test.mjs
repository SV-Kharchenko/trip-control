// Браузер: публічний сайт у uk й en на 390 / 1024 / 1366 / 1920: без горизонтального скролу, перемикач мови видно й клікабельний,
// після перемикання h1 англійською і <html lang="en">, після повернення на uk текст рівно початковий.
// Сервер повторює rewrites з vercel.json (в тому числі /en/*). Без playwright-core / Chromium тести пропускаються.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/json', '.jpg': 'image/jpeg' };
const REWRITES = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')).rewrites;
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());
const SIZES = [[390, 844], [1024, 768], [1200, 800], [1366, 768], [1920, 1080]]; // 1200: ширина, на якій меню розділів лендингу вже видно в шапці
const PAGES = [
    { name: 'index', uk: '/', en: '/en/', h1: /^Know if a trip pays/ },
    { name: 'kontrol-plus', uk: '/kontrol-plus', en: '/en/kontrol-plus', h1: null },
    { name: 'park-control', uk: '/park-control', en: '/en/park-control', h1: null }
];

async function withSite(t, fn) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server('site', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        let p = new URL(req.url, 'http://x').pathname;
        const rewrite = REWRITES.find((r) => r.source === p);
        if (rewrite) p = rewrite.destination;
        if (p === '/') p = '/index.html';
        const f = join(ROOT, decodeURIComponent(p));
        if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
        res.end(f.endsWith('.html') && !f.includes('/legal/') ? localizeHtml(readFileSync(f, 'utf8')) : readFileSync(f));
    });
    const contexts = [];
    const open = async (url, w, h, { locale = 'uk-UA', lang = null } = {}) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, locale });
        contexts.push(ctx);
        const p = await ctx.newPage();
        if (lang) await p.addInitScript((l) => { try { localStorage.setItem('tc_lang', l); } catch (e) { /* приватний режим */ } }, lang); // явний вибір мови; мова браузера (locale) на вибір не впливає
        await fixture.goto(p, origin + url, { waitUntil: 'load' });
        return p;
    };
    try { await fn(open, origin); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}

const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const settled = (p, lang) => p.waitForFunction((l) => document.documentElement.lang === l && !document.documentElement.classList.contains('i18n-loading'), lang);

// Видимий перемикач сторінки: у шапці на широких екранах, у бургер-меню на вузьких (landing) або в шапці/навігації сторінки продукту.
async function visibleSwitcher(p) {
    const burger = await p.$('#lp-burger');
    if (burger && await burger.isVisible()) {
        if ((await burger.getAttribute('aria-expanded')) !== 'true') await burger.click();
        return p.locator('#lp-mnav .tc-lang-btn');
    }
    return p.locator('.tc-lang-btn:visible').first();
}
async function chooseLang(p, code) {
    const btn = await visibleSwitcher(p);
    await btn.waitFor({ state: 'visible' });
    await btn.click();
    await p.locator('.tc-lang-list:visible .tc-lang-opt[data-lang="' + code + '"]').click();
    await settled(p, code);
    await p.waitForLoadState('load'); // на публічній сторінці інша мова — це перехід на іншу URL
}

test('браузер: сторінки без горизонтального скролу в uk та en на 390 / 1024 / 1366 / 1920; перемикач видно й клікабельний', async (t) => {
    await withSite(t, async (open) => {
        for (const page of PAGES) {
            for (const [w, h] of SIZES) {
                for (const [lang, url, locale] of [['uk', page.uk, 'uk-UA'], ['en', page.en, 'en-US']]) {
                    const p = await open(url, w, h, { locale });
                    await settled(p, lang);
                    const label = page.name + ' ' + w + ' ' + lang;
                    assert.ok((await overflow(p)) <= 0, 'без горизонтального скролу ' + label);
                    const btn = await visibleSwitcher(p);
                    assert.ok(await btn.isVisible(), 'перемикач видно ' + label);
                    const box = await btn.boundingBox();
                    assert.ok(box && box.x >= 0 && box.x + box.width <= w && box.width < w * 0.4, 'перемикач у межах екрана й за розміром вмісту ' + label + ' ' + JSON.stringify(box));
                    await p.context().close();
                }
            }
        }
    });
});

test('браузер: клік на публічному перемикачі веде на мовну URL: lang, /en/…, h1, tc_lang; повернення на uk дає початковий текст', async (t) => {
    await withSite(t, async (open) => {
        for (const page of PAGES) {
            const p = await open(page.uk, 1366, 768);
            await settled(p, 'uk');
            const before = await p.evaluate(() => ({ h1: document.querySelector('h1').textContent, title: document.title, body: document.body.innerText }));
            await chooseLang(p, 'en');
            const en = await p.evaluate(() => ({ lang: document.documentElement.lang, h1: document.querySelector('h1').textContent, path: location.pathname, title: document.title, stored: localStorage.getItem('tc_lang'), canonical: document.querySelector('link[rel=canonical]').href, ogLocale: document.querySelector('meta[property="og:locale"]').content }));
            assert.equal(en.lang, 'en', page.name);
            assert.equal(en.path, page.en, page.name + ' URL');
            assert.equal(en.stored, 'en');
            assert.notEqual(en.h1, before.h1, page.name + ' h1 змінився');
            if (page.h1) assert.match(en.h1, page.h1);
            assert.ok(!/[А-Яа-яІіЇїЄє]/.test(en.h1), 'h1 без кирилиці: ' + en.h1);
            assert.ok(en.title.length <= 60, 'title ≤ 60: ' + en.title);
            assert.equal(en.canonical, 'https://trip-control.com' + page.en);
            assert.equal(en.ogLocale, 'en_US');
            await chooseLang(p, 'uk');
            const back = await p.evaluate(() => ({ lang: document.documentElement.lang, h1: document.querySelector('h1').textContent, path: location.pathname, title: document.title, body: document.body.innerText, canonical: document.querySelector('link[rel=canonical]').href }));
            assert.equal(back.lang, 'uk');
            assert.equal(back.path, page.uk);
            assert.equal(back.h1, before.h1);
            assert.equal(back.title, before.title);
            assert.equal(back.body, before.body, page.name + ': текст після повернення на uk рівно початковий');
            await p.context().close();
        }
    });
});

test('браузер: «Спробувати розрахунок» і екран входу в en: без горизонтального скролу, без кирилиці в основних підписах; повернення на uk', async (t) => {
    await withSite(t, async (open) => {
        for (const [w, h] of SIZES) {
            const p = await open('/en/', w, h, { locale: 'en-US' });
            await settled(p, 'en');
            // панель «Спробувати розрахунок»
            await p.evaluate(() => document.querySelector('[data-try]').click());
            await p.waitForSelector('#try-panel:not([hidden])');
            for (let step = 1; step <= 5; step++) {
                await p.evaluate((n) => document.getElementById('t-tab-' + n).click(), step);
                assert.ok((await overflow(p)) <= 0, 'панель, крок ' + step + ' на ' + w);
                const cyr = await p.evaluate((n) => [...document.querySelectorAll('#t-panel-' + n + ' label, #t-step-title, #t-step-kicker, .lp-t-tab b')].map((e) => e.textContent).filter((x) => /[А-Яа-яІіЇїЄє]/.test(x)), step);
                assert.deepEqual(cyr, [], 'крок ' + step + ' ' + w + ': без кирилиці');
            }
            assert.equal(await p.textContent('#t-step-kicker'), 'Step 5 of 5');
            await p.evaluate(() => document.querySelector('[data-try-close]').click());
            // екран входу
            await p.evaluate(() => openAuthFromLanding('signup'));
            await p.waitForSelector('#auth-screen', { state: 'visible' });
            assert.ok((await overflow(p)) <= 0, 'вхід на ' + w);
            const lang = p.locator('#auth-screen .tc-lang-btn');
            assert.ok(await lang.isVisible(), 'перемикач на екрані входу ' + w);
            const authText = await p.evaluate(() => document.querySelector('#auth-screen .auth-card').innerText);
            assert.ok(!/[А-Яа-яІіЇїЄє]/.test(authText), 'вхід без кирилиці: ' + authText.match(/.{0,20}[А-Яа-яІіЇїЄє]+.{0,20}/));
            assert.equal(await p.textContent('#auth-login-btn'), 'Create account');
            await p.context().close();
        }
    });
});

test('браузер: /en/ з сесією застосунку й auth-потік на /en/: URL повертається на «/», мова лишається', async (t) => {
    await withSite(t, async (open) => {
        const p = await open('/en/?type=recovery', 1366, 768, { locale: 'en-US' });
        await p.waitForFunction(() => document.documentElement.getAttribute('data-entry') === 'app');
        assert.equal(await p.evaluate(() => location.pathname), '/');
        assert.equal(await p.evaluate(() => location.search), '?type=recovery');
        await settled(p, 'en');
    });
});

test('браузер: 404 і offline в en без горизонтального скролу й кирилиці, перемикач у футері / на сторінці; legal: примітка й перемикач, <html lang> лишається uk', async (t) => {
    await withSite(t, async (open) => {
        for (const [w, h] of SIZES) {
            for (const url of ['/404.html', '/offline.html']) {
                const p = await open(url, w, h, { lang: 'en' });
                await settled(p, 'en');
                const label = url + ' ' + w;
                assert.ok((await overflow(p)) <= 0, 'без горизонтального скролу ' + label);
                const btn = p.locator('.tc-lang-btn:visible').first();
                assert.ok(await btn.isVisible(), 'перемикач видно ' + label);
                const text = await p.evaluate(() => document.querySelector('main').innerText + '\n' + document.title);
                assert.ok(!/[А-Яа-яІіЇїЄє]/.test(text), label + ' без кирилиці: ' + text.match(/.{0,15}[А-Яа-яІіЇїЄє]+.{0,15}/));
                await p.context().close();
            }
            const legal = await open('/legal/offer.html', w, h, { lang: 'en' });
            await legal.waitForSelector('.tc-legal-note');
            await legal.waitForFunction(() => !document.querySelector('.tc-legal-note').hidden);
            assert.equal(await legal.textContent('.tc-legal-note'), 'Legal documents are available in Ukrainian only.');
            assert.equal(await legal.evaluate(() => document.documentElement.lang), 'uk', 'юридичний текст українською: lang="uk"');
            assert.ok((await overflow(legal)) <= 0, 'legal без горизонтального скролу ' + w);
            assert.ok(await legal.locator('.tc-legal-footer .tc-lang-btn').isVisible(), 'перемикач у футері legal ' + w);
            // повернення на uk ховає примітку
            await legal.locator('.tc-legal-footer .tc-lang-btn').click();
            await legal.locator('.tc-lang-list:visible .tc-lang-opt[data-lang="uk"]').click();
            await legal.waitForFunction(() => document.querySelector('.tc-legal-note').hidden);
            await legal.context().close();
        }
    });
});

test('браузер: мова браузера en не міняє «/»: canonical, og:url, og:locale, h1 і lang лишаються українськими; без tc_lang', async (t) => {
    await withSite(t, async (open) => {
        for (const page of PAGES) {
            const p = await open(page.uk, 1366, 768, { locale: 'en-US' });
            await settled(p, 'uk');
            const m = await p.evaluate(() => ({ lang: document.documentElement.lang, canonical: document.querySelector('link[rel=canonical]').href, ogUrl: document.querySelector('meta[property="og:url"]').content, ogLocale: document.querySelector('meta[property="og:locale"]').content, stored: localStorage.getItem('tc_lang'), path: location.pathname, cyr: /[А-Яа-яІіЇїЄє]/.test(document.querySelector('h1').textContent) }));
            assert.equal(m.lang, 'uk', page.name);
            assert.equal(m.canonical, 'https://trip-control.com' + page.uk);
            assert.equal(m.ogUrl, 'https://trip-control.com' + page.uk);
            assert.equal(m.ogLocale, 'uk_UA');
            assert.equal(m.stored, null);
            assert.equal(m.path, page.uk);
            assert.ok(m.cyr, 'h1 українською');
            await p.context().close();
        }
    });
});

test('браузер: з /en/ внутрішні посилання ведуть на /en/…; повернення на uk відновлює початкові href', async (t) => {
    await withSite(t, async (open) => {
        const p = await open('/en/', 1366, 768);
        const hrefs = () => p.evaluate(() => [...document.querySelectorAll('#landing-screen a[href^="/kontrol-plus"], #landing-screen a[href^="/en/kontrol-plus"], #landing-screen a[href^="/park-control"], #landing-screen a[href^="/en/park-control"]')].map((a) => a.getAttribute('href')));
        await settled(p, 'en');
        const en = await hrefs();
        assert.ok(en.length >= 2 && en.every((h) => h.startsWith('/en/')), JSON.stringify(en));
        assert.ok(en.includes('/en/kontrol-plus'));
        await chooseLang(p, 'uk');
        const uk = await hrefs();
        assert.ok(uk.length === en.length && uk.every((h) => !h.startsWith('/en/')), JSON.stringify(uk));
        assert.ok(uk.includes('/kontrol-plus'));
        const kp = await open('/en/kontrol-plus', 1366, 768);
        await settled(kp, 'en');
        assert.equal(await kp.evaluate(() => document.querySelector('.kp-nav a[href$="park-control"]').getAttribute('href')), '/en/park-control');
        assert.equal(await kp.evaluate(() => document.querySelector('.kp-brand').getAttribute('href')), '/en/');
    });
});
