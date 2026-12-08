// Видалення акаунта (вимога Google Play): публічна сторінка /account-deletion, пункт «Видалити акаунт» у меню профілю,
// посилання у футері, оновлена політика конфіденційності. Нічого не видаляється з коду: лише лист на support@trip-control.com.
import { stripAllI18n } from './helpers/i18n-strip.mjs';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const read = (path) => readFileSync(join(ROOT, path), 'utf8').replace(/\r\n/g, '\n');
const page = read('legal/account-deletion.html');
const privacy = read('legal/privacy.html');
const index = stripAllI18n(read('index.html'));
const ROLES = ['owner', 'director', 'logist', 'repair_manager', 'requester'];

test('vercel.json (сайт і app): /account-deletion → legal/account-deletion.html, /delete-account → 301 на /account-deletion', () => {
    for (const cfg of ['vercel.json', 'apps/kontrol-plus/vercel.json']) {
        const config = JSON.parse(read(cfg));
        assert.deepEqual(config.rewrites.find((r) => r.source === '/account-deletion'), { source: '/account-deletion', destination: '/legal/account-deletion.html' }, cfg);
        assert.deepEqual(config.redirects.find((r) => r.source === '/delete-account'), { source: '/delete-account', destination: '/account-deletion', statusCode: 301 }, cfg);
    }
    // На app сторінка отримує те саме (м'якше) CSP, що й інші юридичні сторінки, інакше inline-стилі блокуються.
    const app = JSON.parse(read('apps/kontrol-plus/vercel.json'));
    assert.ok(app.headers.some((h) => h.source.includes('account-deletion') && !h.source.includes('?!')));
    assert.ok(app.headers.some((h) => h.source.includes('?!') && h.source.includes('account-deletion$')));
    assert.match(read('sitemap.xml'), /<loc>https:\/\/trip-control\.com\/account-deletion<\/loc>/);
});

test('legal/account-deletion.html: mailto на support@trip-control.com із темою й шаблоном, «Контроль+», строки з політики, без форм і скриптів', () => {
    assert.match(page, /^<!DOCTYPE html>\n<html lang="uk"/);
    assert.match(page, /<link rel="canonical" href="https:\/\/trip-control\.com\/account-deletion">/);
    assert.match(page, /<title>Видалення акаунта Контроль\+/);
    assert.match(page, /<h1 id="top">Видалення акаунта Контроль\+<\/h1>/);
    const btn = page.match(/<a class="legal-btn" id="delete-request" href="([^"]+)">Надіслати запит на видалення<\/a>/);
    assert.ok(btn, 'кнопка «Надіслати запит на видалення»');
    assert.ok(btn[1].startsWith('mailto:support@trip-control.com?'));
    const params = new URL(btn[1]).searchParams;
    assert.equal(params.get('subject'), 'Видалення акаунта Контроль+');
    assert.match(params.get('body'), /Email акаунта:/);
    assert.match(params.get('body'), /Назва компанії:/);
    assert.match(params.get('body'), /видалити/);
    assert.match(page, /<span class="legal-mail">support@trip-control\.com<\/span>/);
    for (const word of ['акаунт', 'дані компанії', 'рейси', 'заявки', 'документи', 'автопарк', 'водії', 'клієнти', 'GPS-треки', 'підпис', 'печат']) {
        assert.ok(page.toLowerCase().includes(word.toLowerCase()), word);
    }
    // Строки — ті самі, що в політиці (§ 6, § 7).
    assert.match(page, /1095 днів з дати подання звітності \(п\. 44\.3 Податкового кодексу України\)/);
    assert.match(page, /Технічні журнали<\/strong> — до 90 днів/);
    assert.match(page, /протягом 30 днів/);
    assert.match(privacy, /<td>1095 днів з дати подання звітності \(п\. 44\.3 Податкового кодексу України\)/);
    assert.match(privacy, /<td>до 90 днів<\/td>/);
    assert.match(page, /директор — власник акаунта компанії/);
    // Статична сторінка: без форм, полів, API і зовнішніх скриптів (крім аналітики Vercel).
    assert.doesNotMatch(page, /<form|<input|<textarea|fetch\(|XMLHttpRequest|supabase|googletagmanager/i);
    assert.deepEqual([...page.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)].map((m) => m[1]).filter((src) => !src.startsWith('/assets/i18n/i18n.js?v=')), ['/_vercel/insights/script.js']); // + рантайм i18n
    assert.doesNotMatch(page, /\.legal-btn[^}]*[\s;{]width:\s*100%/);
    assert.match(page, /\[data-theme="dark"\] \{[\s\S]*--bg: #0E1117;/);
});

test('privacy.html: id у всіх заголовків розділів, посилання на /account-deletion і на пункт «Видалити акаунт»', () => {
    const headings = [...privacy.matchAll(/<h2( id="([a-z-]+)")?>/g)];
    assert.equal(headings.length, 12);
    assert.ok(headings.every((m) => m[2]), 'усі <h2> мають id');
    for (const id of ['owner', 'data', 'purposes', 'processors', 'transfer', 'retention', 'rights', 'cookies', 'security', 'children', 'changes', 'contacts']) {
        assert.equal((privacy.match(new RegExp('id="' + id + '"', 'g')) || []).length, 1, id);
    }
    assert.match(privacy, /<p id="deletion">/);
    assert.match(privacy, /href="https:\/\/trip-control\.com\/account-deletion"/);
    assert.match(privacy, /пункт «Видалити акаунт»/);
    // Редакція й дата чинності не змінені (механізм LEGAL_VERSION і міграція не чіпаються).
    assert.match(privacy, /<strong>Редакція від 03\.12\.2026\. Набирає чинності: 13\.12\.2026\.<\/strong>/);
    // Нове в § 2 / § 4 / § 6 / § 8.
    assert.match(privacy, /<td>Водії<\/td>[\s\S]*?РНОКПП \(ІПН\)/);
    assert.match(privacy, /<td>Підпис і печатка<\/td>/);
    assert.match(privacy, /<td>GPS-дані автомобілів \(Wialon\)<\/td>/);
    assert.match(privacy, /<td>Wialon \(Gurtam/);
    assert.match(privacy, /<td>GPS-точки автомобілів \(Wialon\)<\/td>\s*<td>збираються лише якщо директор підключив Wialon;[^<]*видаляються при видаленні акаунта чи інтеграції/);
    assert.ok(!/GPS-точки автомобілів \(Wialon\)<\/td>\s*<td>14 днів/.test(privacy), 'no invented 14-day retention');
    assert.match(privacy, /Google Tag Manager \(контейнер GTM-TCNFWFRZ\)/);
    assert.match(privacy, /sign_up/);
    assert.doesNotMatch(privacy, /Ми не використовуємо рекламних чи аналітичних cookies/);
    assert.doesNotMatch(privacy, /Аналітичні cookies не встановлюються/);
});

test('GTM у index.html лишився як був: контейнер і подія sign_up без персональних даних', () => {
    assert.match(index, /googletagmanager\.com\/gtm\.js\?id=GTM-TCNFWFRZ/);
    assert.match(index, /const payload = \{ method: 'email' \};/);
});

test('посилання «Видалити акаунт» у кожному футері поруч із «Політикою конфіденційності»', () => {
    for (const file of ['index.html', '404.html', 'legal/offer.html', 'legal/privacy.html', 'legal/payment-refund.html', 'legal/support.html', 'legal/account-deletion.html']) {
        const src = read(file);
        const links = (src.match(/<a href="\/privacy"[^>]*>Політика конфіденційності<\/a>\n\s*<a href="\/account-deletion"[^>]*>Видалити акаунт<\/a>/g) || []).length;
        const footers = (src.match(/<footer class="tc-legal-footer">/g) || []).length;
        assert.ok(footers >= 1, file);
        assert.equal(links, footers, file + ': кожен футер');
    }
    assert.equal((index.match(/<footer class="tc-legal-footer">/g) || []).length, 5);
});

test('index.html: пункт меню «Видалити акаунт» для всіх ролей, діалог з mailto і «Детальніше», без видалення й без змін оплати', () => {
    assert.match(index, /<button type="button" role="menuitem" class="tc-menu-item" id="tc-menu-delete-account" onclick="menuGo\('delete-account'\)">Видалити акаунт<\/button>/);
    const item = index.match(/<button[^>]*id="tc-menu-delete-account"[^>]*>/)[0];
    assert.doesNotMatch(item, /hidden|data-role|style=/);
    const modal = index.slice(index.indexOf('<div id="tc-delete-modal"'), index.indexOf('<div id="tc-billing-modal"'));
    assert.match(modal, /id="tc-delete-send"[^>]*>Надіслати запит<\/a>/);
    assert.match(modal, /id="tc-delete-more" href="https:\/\/trip-control\.com\/account-deletion" target="_blank" rel="noopener">Детальніше<\/a>/);
    assert.match(modal, />Скасувати<\/button>/);
    assert.match(modal, /30 днів/);
    // Лише лист: жодних запитів на видалення в самому діалозі.
    const fn = index.slice(index.indexOf('function deleteAccountMailto('), index.indexOf('let helpReturnFocus'));
    assert.doesNotMatch(fn, /fetch\(|supabase|\.rpc\(|\.delete\(|auth\.admin|isAndroidApp|contractBilling/);
    // Роль у діалозі не використовується: однаково для owner / director / logist / repair_manager / requester.
    assert.doesNotMatch(fn, /currentOrgRole|kpRole/);
});

// ---------- Браузер: сторінка, діалог, футер — 390 / 1024 / 1366 / 1920, світла й темна теми ----------
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/json', '.jpg': 'image/jpeg' };
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());
const SIZES = [[390, 844], [1024, 768], [1366, 768], [1920, 1080]];

async function withSite(t, fn) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server('site', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        let p = new URL(req.url, 'http://x').pathname;
        if (p === '/') p = '/index.html';
        if (p === '/account-deletion') p = '/legal/account-deletion.html';
        const f = join(ROOT, decodeURIComponent(p));
        if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
        res.end(f.endsWith('index.html') ? localizeHtml(readFileSync(f, 'utf8')) : readFileSync(f));
    });
    const contexts = [];
    const open = async (url, w, h, theme, extra) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900 });
        contexts.push(ctx);
        const p = await ctx.newPage();
        await p.addInitScript(([th, android]) => {
            try { localStorage.setItem('tc_theme', th); } catch { /* приватний режим */ }
            if (android) document.documentElement.setAttribute('data-android-app', '1');
        }, [theme, Boolean(extra && extra.android)]);
        await fixture.goto(p, origin + url, { waitUntil: 'load' });
        return p;
    };
    try { await fn(open); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}

test('браузер: сторінка /account-deletion на 390 / 1024 / 1366 / 1920 (light і dark): без горизонтального скролу, кнопка за шириною тексту', async (t) => {
    await withSite(t, async (open) => {
        for (const [w, h] of SIZES) {
            for (const theme of ['light', 'dark']) {
                const p = await open('/account-deletion', w, h, theme);
                const m = await p.evaluate(() => {
                    const btn = document.querySelector('#delete-request').getBoundingClientRect();
                    const doc = document.querySelector('.legal-doc').getBoundingClientRect();
                    const footer = document.querySelector('.tc-legal-footer a[href="/account-deletion"]');
                    return { over: document.documentElement.scrollWidth - innerWidth, btnW: Math.round(btn.width), docW: Math.round(doc.width), theme: document.documentElement.dataset.theme, footer: Boolean(footer && footer.getBoundingClientRect().width > 0), right: Math.round(btn.right) };
                });
                const label = w + ' ' + theme + ' ' + JSON.stringify(m);
                assert.equal(m.theme, theme, label);
                assert.ok(m.over <= 0, 'без горизонтального скролу ' + label);
                assert.ok(m.right <= w, 'кнопка в межах екрана ' + label);
                if (w >= 1024) assert.ok(m.btnW < m.docW * 0.6, 'кнопка за шириною контенту, не на всю ширину ' + label);
                assert.ok(m.footer, 'у футері видно «Видалити акаунт» ' + label);
                await p.context().close();
            }
        }
    });
});

test('браузер: меню профілю → «Видалити акаунт» → діалог для всіх 5 ролей; mailto містить email і компанію; «Детальніше» → /account-deletion; Android-режим теж; діалог у межах екрана', async (t) => {
    await withSite(t, async (open) => {
        for (const role of ROLES) {
            const p = await open('/?preview=1', 1366, 768, 'light', { android: role === 'requester' });
            await p.waitForFunction(() => typeof openUserMenu === 'function' && document.getElementById('tc-user-menu'));
            if (role === 'requester') await p.evaluate(() => document.documentElement.setAttribute('data-android-app', '1'));
            const r = await p.evaluate(async (roleKey) => {
                currentOrgRole = roleKey;
                currentUserEmail = roleKey + '@example.com';
                companyName = 'ТОВ «Тест ' + roleKey + '»';
                try { syncHeaderChrome(); } catch (e) { /* шапка в preview може бути неповною */ }
                const item = document.getElementById('tc-menu-delete-account');
                const menu = document.getElementById('tc-user-menu');
                menu.hidden = false;
                const listed = menuItems().some((el) => el.id === 'tc-menu-delete-account');
                const visible = item.hidden === false && item.offsetParent !== null && getComputedStyle(item).display !== 'none';
                item.click();
                const modal = document.getElementById('tc-delete-modal');
                const send = document.getElementById('tc-delete-send');
                const more = document.getElementById('tc-delete-more');
                const box = modal.querySelector('.tc-modal-card').getBoundingClientRect();
                return {
                    listed, visible, menuClosed: menu.hidden, open: modal.hidden === false, sendHref: send.getAttribute('href'), moreHref: more.getAttribute('href'),
                    moreTarget: more.getAttribute('target'), android: document.documentElement.getAttribute('data-android-app'), boxRight: box.right, boxBottom: box.bottom,
                    sendW: Math.round(send.getBoundingClientRect().width), cardW: Math.round(box.width),
                };
            }, role);
            const label = role + ' ' + JSON.stringify(r);
            assert.ok(r.listed && r.visible, 'пункт видно: ' + label);
            assert.ok(r.menuClosed && r.open, 'діалог відкрито, меню закрито: ' + label);
            const url = new URL(r.sendHref);
            assert.equal(url.protocol, 'mailto:');
            assert.equal(url.pathname, 'support@trip-control.com');
            assert.equal(url.searchParams.get('subject'), 'Видалення акаунта Контроль+');
            assert.ok(url.searchParams.get('body').includes(role + '@example.com'), 'email у листі: ' + label);
            assert.ok(url.searchParams.get('body').includes('ТОВ «Тест ' + role + '»'), 'компанія в листі: ' + label);
            assert.equal(r.moreHref, 'https://trip-control.com/account-deletion');
            assert.equal(r.moreTarget, '_blank');
            assert.ok(r.sendW < r.cardW * 0.8, 'кнопка не на всю ширину: ' + label);
            if (role === 'requester') assert.equal(r.android, '1', 'Android-режим: ' + label);
            await p.keyboard.press('Escape');
            assert.equal(await p.evaluate(() => document.getElementById('tc-delete-modal').hidden), true, 'Esc закриває діалог');
            await p.context().close();
        }
    });
});

test('браузер: діалог «Видалити акаунт» не виходить за екран на 390 / 1024 / 1366 / 1920 (light і dark); «Скасувати» закриває', async (t) => {
    await withSite(t, async (open) => {
        for (const [w, h] of SIZES) {
            for (const theme of ['light', 'dark']) {
                const p = await open('/?preview=1', w, h, theme);
                await p.waitForFunction(() => typeof openDeleteAccountDialog === 'function');
                await p.evaluate(() => { currentUserEmail = 'user@example.com'; companyName = 'Компанія'; openDeleteAccountDialog(); });
                const m = await p.evaluate(() => {
                    const card = document.querySelector('#tc-delete-modal .tc-modal-card').getBoundingClientRect();
                    const btns = ['#tc-delete-send', '#tc-delete-more', '#tc-delete-cancel'].map((s) => document.querySelector(s).getBoundingClientRect());
                    return { l: card.left, r: card.right, t: card.top, b: card.bottom, over: document.documentElement.scrollWidth - innerWidth, btnRight: Math.max(...btns.map((b) => b.right)), btnLeft: Math.min(...btns.map((b) => b.left)), bg: getComputedStyle(document.querySelector('#tc-delete-modal .tc-modal-card')).backgroundColor };
                });
                const label = w + ' ' + theme + ' ' + JSON.stringify(m);
                assert.ok(m.l >= 0 && m.r <= w && m.t >= 0 && m.b <= h, 'діалог у межах екрана ' + label);
                assert.ok(m.btnLeft >= 0 && m.btnRight <= w, 'кнопки в межах екрана ' + label);
                assert.ok(m.over <= 0, label);
                await p.click('#tc-delete-cancel');
                assert.equal(await p.evaluate(() => document.getElementById('tc-delete-modal').hidden), true, 'Скасувати закриває ' + label);
                await p.context().close();
            }
        }
    });
});
