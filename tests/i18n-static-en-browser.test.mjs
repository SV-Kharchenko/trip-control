// Браузер: статичні en/*.html — без мерехтіння й подвійного перекладу, перехід між мовними URL, перемикачі застосунку на місці,
// 390 / 1024 / 1366 / 1920 у світлій і темній темі. Сервер повторює rewrites з vercel.json.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/json', '.jpg': 'image/jpeg' };
const REWRITES = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')).rewrites;
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const SIZES = [[390, 844], [1024, 768], [1366, 768], [1920, 1080]];
const PAGES = [['/', '/en/'], ['/kontrol-plus', '/en/kontrol-plus'], ['/park-control', '/en/park-control']];
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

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
        res.writeHead(200, { 'content-type': (MIME[extname(f)] || 'application/octet-stream') + '; charset=utf-8' });
        res.end(f.endsWith('.html') ? localizeHtml(readFileSync(f, 'utf8')) : readFileSync(f));
    });
    const contexts = [];
    const open = async (url, { w = 1366, h = 768, theme = null, js = true } = {}) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, javaScriptEnabled: js });
        contexts.push(ctx);
        const p = await ctx.newPage();
        p.errors = [];
        p.on('pageerror', (e) => p.errors.push(e.message));
        if (theme) await p.addInitScript((v) => { try { localStorage.setItem('tc_theme', v); } catch (e) { /* приватний режим */ } }, theme);
        // Записуємо, чи хоч раз за життя сторінки з'явився клас, що ховає контент, або український заголовок.
        if (js) await p.addInitScript(() => {
            window.__seen = { hidden: false, h1: [] };
            new MutationObserver(() => {
                if (document.documentElement && document.documentElement.classList.contains('i18n-loading')) window.__seen.hidden = true;
                const h1 = document.querySelector('h1');
                if (h1 && h1.textContent && !window.__seen.h1.includes(h1.textContent)) window.__seen.h1.push(h1.textContent);
            }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
        });
        await fixture.goto(p, origin + url, { waitUntil: 'load' });
        return p;
    };
    try { await fn(open, origin); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}

const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const state = (p) => p.evaluate(() => ({ lang: document.documentElement.lang, path: location.pathname, stored: localStorage.getItem('tc_lang'), h1: document.querySelector('h1')?.textContent }));
async function choose(p, scope, code) {
    await p.locator(scope + ' .tc-lang-btn').click();
    await p.locator(scope + ' .tc-lang-opt[data-lang="' + code + '"]').click();
}
const headSwitch = (path) => (/kontrol|park/.test(path) ? '.kp-lang' : '.lp-lang-head');

test('статичні en: без JS уже англійські (lang, title, h1)', async (t) => {
    await withSite(t, async (open) => {
        for (const [, en] of PAGES) {
            const p = await open(en, { js: false });
            assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
            assert.ok(!CYR.test(await p.title()), en);
            assert.ok(!CYR.test(await p.textContent('h1')), en);
        }
    });
});

test('статичні en: контент не ховається, h1 один і той самий від першого кадру; без горизонтального скролу, кнопки не обрізані й не на всю ширину', async (t) => {
    await withSite(t, async (open) => {
        for (const [, en] of PAGES) {
            for (const [w, h] of SIZES) {
                for (const theme of ['light', 'dark']) {
                    const p = await open(en, { w, h, theme });
                    const label = en + ' ' + w + ' ' + theme;
                    const seen = await p.evaluate(() => window.__seen);
                    assert.equal(seen.hidden, false, 'i18n-loading не з’являвся ' + label);
                    assert.equal(seen.h1.length, 1, 'h1 не перемальовувався ' + label + ' ' + JSON.stringify(seen.h1));
                    assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
                    assert.ok((await overflow(p)) <= 0, 'без горизонтального скролу ' + label);
                    const bad = await p.evaluate(() => [...document.querySelectorAll('.lp-btn, .btn, .lp-site-nav a, .kp-nav a')].filter((b) => {
                        const r = b.getBoundingClientRect();
                        if (!r.width || !r.height) return false;
                        const clipped = b.scrollWidth > b.clientWidth + 1 && getComputedStyle(b).display !== 'inline';
                        return clipped || r.right > innerWidth + 1 || r.left < -1;
                    }).map((b) => b.textContent.trim()));
                    assert.deepEqual(bad, [], 'кнопки й меню не обрізані ' + label);
                    assert.deepEqual(p.errors, [], label);
                    await p.context().close();
                }
            }
        }
    });
});

test('перемикач: UA→EN веде на /en/…, EN→UA на uk-URL повним завантаженням; tc_lang записується', async (t) => {
    await withSite(t, async (open, origin) => {
        for (const [uk, en] of PAGES) {
            const p = await open(uk);
            await p.evaluate(() => { window.__sameDocument = true; });
            await choose(p, headSwitch(uk), 'en');
            await p.waitForURL(origin + en, { waitUntil: 'load' });
            assert.equal(await p.evaluate(() => window.__sameDocument), undefined, 'нове завантаження');
            let s = await state(p);
            assert.deepEqual([s.lang, s.stored], ['en', 'en'], uk);
            assert.ok(!CYR.test(s.h1));
            await choose(p, headSwitch(uk), 'uk');
            await p.waitForURL(origin + uk, { waitUntil: 'load' });
            s = await state(p);
            assert.deepEqual([s.lang, s.stored], ['uk', 'uk'], en);
            assert.ok(CYR.test(s.h1));
        }
    });
});

test('екран входу на /en/: перехід на «/» відкриває той самий екран входу; email відновлюється, пароль не зберігається', async (t) => {
    await withSite(t, async (open, origin) => {
        const p = await open('/en/');
        await p.evaluate(() => openAuthFromLanding('signup'));
        await p.fill('#auth-email', 'driver@example.com');
        await p.fill('#auth-password', 'Secret123');
        // Що саме потрапляє в сховище перед переходом
        await p.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'tc_lang_auth') set.call(localStorage, '__probe', v); return set.call(this, k, v); }; });
        await choose(p, '.auth-lang', 'uk');
        await p.waitForURL(origin + '/', { waitUntil: 'load' });
        await p.waitForSelector('#auth-screen', { state: 'visible' });
        assert.equal(await p.getAttribute('#auth-tab-signup', 'aria-selected'), 'true');
        assert.ok(CYR.test(await p.textContent('#auth-login-btn')));
        await p.waitForFunction(() => document.getElementById('auth-email').value === 'driver@example.com');
        const kept = await p.evaluate(() => ({ probe: localStorage.getItem('__probe'), left: sessionStorage.getItem('tc_lang_auth'), password: document.getElementById('auth-password').value }));
        assert.deepEqual([kept.left, kept.password], [null, '']);
        assert.ok(kept.probe.includes('driver@example.com') && !kept.probe.includes('Secret123'), kept.probe);
    });
});

// Застосунок на статичній en-сторінці (гість увійшов із /en/ без перезавантаження): перемикачі з data-lang-nourl міняють мову на місці.
test('перемикач застосунку на статичній en-сторінці: UA і назад EN на місці, URL без змін, українські оригінали з uk-сторінки', async (t) => {
    await withSite(t, async (open) => {
        const p = await open('/en/');
        const before = await p.evaluate(() => {
            window.__sameDocument = true;
            document.querySelector('#landing-screen').hidden = true;
            document.documentElement.removeAttribute('data-screen');
            document.querySelector('#main-app').style.display = 'block';
            return location.href;
        });
        const sample = () => p.evaluate(() => ({
            lang: document.documentElement.lang, href: location.href, same: window.__sameDocument, stored: localStorage.getItem('tc_lang'), title: document.title,
            update: document.querySelector('.tc-update-go').textContent,
            close: document.querySelector('.tc-update-close').getAttribute('aria-label'),
            h1: document.querySelector('h1').textContent,
            cyr: [...document.querySelectorAll('[data-i18n]')].filter((e) => /[А-Яа-яІіЇїЄє]/.test(e.textContent)).length,
            total: document.querySelectorAll('[data-i18n]').length
        }));
        await choose(p, '.tc-head-lang', 'uk');
        await p.waitForFunction(() => document.documentElement.lang === 'uk' && document.querySelector('.tc-update-go').textContent === 'Оновити');
        const uk = await sample();
        assert.deepEqual([uk.href, uk.same, uk.stored, uk.close], [before, true, 'uk', 'Закрити']);
        assert.ok(CYR.test(uk.h1) && CYR.test(uk.title));
        assert.ok(uk.cyr > uk.total * 0.9, 'українські оригінали відновлені: ' + uk.cyr + ' з ' + uk.total);
        await choose(p, '.tc-head-lang', 'en');
        await p.waitForFunction(() => document.documentElement.lang === 'en');
        const en = await sample();
        assert.deepEqual([en.href, en.same, en.stored, en.update, en.cyr], [before, true, 'en', 'Update', 0]);
        assert.deepEqual(p.errors, []);
    });
});

async function enterApp(p) {
    await p.evaluate(() => {
        window.__sameDocument = true;
        document.querySelector('#landing-screen').hidden = true;
        document.documentElement.removeAttribute('data-screen');
        document.querySelector('#main-app').style.display = 'block';
    });
}

test('uk-оригінали: паралельні виклики — один запит; html проходить санітизацію й лишає виділення в h1', async (t) => {
    await withSite(t, async (open) => {
        const p = await open('/en/');
        let requests = 0;
        p.on('request', (r) => { if (r.resourceType() === 'fetch' && new URL(r.url()).pathname === '/') requests += 1; });
        await enterApp(p);
        await p.evaluate(() => { TcI18n.setLang('uk', { store: true }); TcI18n.setLang('uk', { store: true }); TcI18n.setLang('uk', { store: true }); });
        await p.waitForFunction(() => document.documentElement.lang === 'uk');
        assert.equal(requests, 1);
        assert.ok(CYR.test(await p.textContent('h1 i')), 'виділена частина h1');
    });
});

test('uk-оригінали: пізній результат не перебиває новіший вибір EN', async (t) => {
    await withSite(t, async (open) => {
        const p = await open('/en/');
        await enterApp(p);
        await p.evaluate(() => { TcI18n.setLang('uk', { store: true }); TcI18n.setLang('en', { store: true }); });
        await p.waitForLoadState('networkidle');
        assert.equal(await p.evaluate(() => document.documentElement.lang), 'en');
        assert.equal(await p.textContent('.tc-update-go'), 'Update');
    });
});

test('без мережі в застосунку: лишається англійська, без перезавантаження; після відновлення мережі UA спрацьовує', async (t) => {
    await withSite(t, async (open) => {
        const p = await open('/en/');
        await enterApp(p);
        await p.context().setOffline(true);
        const failed = p.waitForEvent('requestfailed');
        await choose(p, '.tc-head-lang', 'uk');
        await failed;
        await p.waitForTimeout(300);
        assert.deepEqual(await p.evaluate(() => [window.__sameDocument, document.documentElement.lang, TcI18n.getLang(), document.querySelector('.tc-update-go').textContent]), [true, 'en', 'en', 'Update']);
        await p.context().setOffline(false);
        await choose(p, '.tc-head-lang', 'uk');
        await p.waitForFunction(() => document.documentElement.lang === 'uk');
        assert.equal(await p.evaluate(() => window.__sameDocument), true);
    });
});

test('гість на /en/: у видимому тексті немає кирилиці (лендинг, калькулятор, вхід)', async (t) => {
    await withSite(t, async (open) => {
        const p = await open('/en/');
        const visible = () => p.evaluate(() => document.body.innerText.split('\n').filter((line) => /[А-Яа-яІіЇїЄєҐґ]/.test(line)));
        assert.deepEqual(await visible(), []);
        await p.evaluate(() => document.querySelector('[data-try]').click());
        await p.waitForSelector('#try-panel:not([hidden])');
        assert.deepEqual(await visible(), []);
        await p.evaluate(() => { document.querySelector('[data-try-close]').click(); openAuthFromLanding('login'); });
        assert.deepEqual(await visible(), []);
    });
});

test('«/» з tc_lang=en лишається клієнтським перекладом без редиректу; вибір UA там міняє на місці', async (t) => {
    await withSite(t, async (open, origin) => {
        const p = await open('/');
        await p.evaluate(() => localStorage.setItem('tc_lang', 'en'));
        await p.reload({ waitUntil: 'load' });
        await p.waitForFunction(() => document.documentElement.lang === 'en');
        assert.equal(p.url(), origin + '/');
        await p.evaluate(() => { window.__sameDocument = true; });
        await choose(p, '.lp-lang-head', 'uk');
        await p.waitForFunction(() => document.documentElement.lang === 'uk');
        assert.deepEqual([p.url(), await p.evaluate(() => window.__sameDocument)], [origin + '/', true]);
    });
});
