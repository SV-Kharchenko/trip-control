// «Команда» і «Статистика» — окремі сторінки (ліве меню Контроль+, меню користувача сайту), а не вкладки «Налаштувань».
// Браузер: демо-режим сайту (?preview=1), 390 / 1024 / 1366 / 1920. Без playwright-core / Chromium тест пропускається.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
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
        const f = join(ROOT, decodeURIComponent(p));
        if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
        res.end(f.endsWith('index.html') ? localizeHtml(readFileSync(f, 'utf8')) : readFileSync(f));
    });
    const contexts = [];
    const open = async (w, h) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900 });
        contexts.push(ctx);
        const p = await ctx.newPage();
        await fixture.goto(p, origin + '/?preview=1', { waitUntil: 'load' });
        await p.waitForFunction(() => typeof openCabinetTab === 'function' && typeof buildCabinet === 'function');
        return p;
    };
    try { await fn(open); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}

// Готує кабінет у демо-сторінці: kp — Контроль+ (html[data-app="kp"]), mode — режим роботи, role — роль. Виконується в браузері.
const SETUP = `(cfg) => {
    if (cfg.kp) document.documentElement.dataset.app = 'kp'; else delete document.documentElement.dataset.app;
    currentOrgRole = cfg.role; currentWorkMode = cfg.mode;
    resetCabinet();
    loadTeamState = async () => { throw new Error('offline'); };
}`;
const prepare = (page, cfg) => page.evaluate(`(${SETUP})(${JSON.stringify(cfg)})`);
const state = (page) => page.evaluate(() => {
    const cab = document.getElementById('cabinet-screen');
    const vis = (el) => !!el && el.getClientRects().length > 0;
    return {
        tabs: [...cab.querySelectorAll('.cab-tab')].map((b) => b.dataset.tab),
        panels: [...cab.querySelectorAll('.cab-panel')].map((b) => b.dataset.panel),
        active: (cab.querySelector('.cab-panel.active') || {}).dataset && cab.querySelector('.cab-panel.active').dataset.panel,
        stripVisible: vis(cab.querySelector('.cab-tabs')),
        standalone: cab.classList.contains('cab-standalone'),
        heading: (cab.querySelector('.cab-panel.active h3') || {}).textContent || '',
        closeVisible: vis(cab.querySelector('.cab-close')),
        over: document.documentElement.scrollWidth - innerWidth,
        cabOver: cab.scrollWidth - cab.clientWidth,
        closeRight: Math.round(cab.querySelector('.cab-close').getBoundingClientRect().right),
    };
});

test('браузер: смуга вкладок без «Команди» і «Статистики» (owner team / solo, Контроль+ і сайт); панелі на місці й відкриваються з меню', async (t) => {
    await withSite(t, async (open) => {
        const p = await open(1366, 768);
        const cases = [
            { kp: true, mode: 'team', panels: ['team', 'stats'] },
            { kp: true, mode: 'solo', panels: ['stats'] },
            { kp: false, mode: 'team', panels: ['team'] },
            { kp: false, mode: 'solo', panels: [] },
        ];
        for (const cfg of cases) {
            const label = JSON.stringify(cfg);
            await prepare(p, { ...cfg, role: 'owner' });
            await p.evaluate(() => openCabinet());
            let st = await state(p);
            assert.equal(st.tabs.includes('team') || st.tabs.includes('stats'), false, 'у смузі немає team / stats ' + label);
            for (const id of cfg.panels) assert.ok(st.panels.includes(id), 'панель ' + id + ' є ' + label);
            assert.equal(st.active, 'company', 'Налаштування відкриваються на Профілі ' + label);
            assert.ok(st.stripVisible && !st.standalone, 'смуга видима на Профілі ' + label);
            for (const id of cfg.panels) {
                await p.evaluate((tab) => openCabinetTab(tab), id);
                st = await state(p);
                assert.equal(st.active, id, label);
                assert.ok(st.standalone && !st.stripVisible, 'смуга схована на ' + id + ' ' + label);
                assert.ok(st.heading.length > 0, 'є заголовок панелі ' + id + ' ' + label);
                assert.ok(st.closeVisible, 'є кнопка закриття ' + label);
            }
            // Повернення в «Налаштування» після team / stats: знову Профіль і смуга.
            await p.evaluate(() => { closeCabinet(); openCabinet(); });
            st = await state(p);
            assert.equal(st.active, 'company', 'після team / stats Налаштування — Профіль ' + label);
            assert.ok(st.stripVisible && !st.standalone, label);
        }
    });
});

test('браузер: #/cabinet/team і #/cabinet/stats відкривають свої панелі; не-owner і режим solo — «Профіль»; адреса переписується на фактичну панель', async (t) => {
    await withSite(t, async (open) => {
        const p = await open(1366, 768);
        const run = async (cfg, hash) => {
            await prepare(p, cfg);
            return p.evaluate((h) => {
                currentUserId = currentUserId || 'u1';
                closeCabinet();
                history.replaceState(null, '', '/#' + h.slice(1));
                const handled = openCabinetFromLocation();
                return { handled, tab: document.getElementById('cabinet-screen').dataset.cabTab, hash: location.hash };
            }, hash);
        };
        let r = await run({ kp: true, mode: 'team', role: 'owner' }, '#/cabinet/team');
        assert.deepEqual(r, { handled: true, tab: 'team', hash: '#/cabinet/team' });
        r = await run({ kp: true, mode: 'team', role: 'owner' }, '#/cabinet/stats');
        assert.deepEqual(r, { handled: true, tab: 'stats', hash: '#/cabinet/stats' });
        r = await run({ kp: true, mode: 'team', role: 'owner' }, '#/team');
        assert.equal(r.tab, 'team');
        r = await run({ kp: false, mode: 'team', role: 'owner' }, '#/stats');
        assert.equal(r.tab, 'company', 'на сайті «Статистика» веде на «Профіль»');
        r = await run({ kp: true, mode: 'solo', role: 'owner' }, '#/cabinet/team');
        assert.equal(r.tab, 'company', 'без режиму team панелі «Команда» немає');
        r = await run({ kp: true, mode: 'team', role: 'logist' }, '#/cabinet/team');
        assert.equal(r.tab, 'company', 'логіст: панелі немає → Профіль');
        r = await run({ kp: true, mode: 'team', role: 'logist' }, '#/cabinet/stats');
        assert.equal(r.tab, 'company');
    });
});

test('браузер: шапка кабінету (закриття, смуга, заголовок панелі) без горизонтального скролу на 390 / 1024 / 1366 / 1920 у Контроль+', async (t) => {
    await withSite(t, async (open) => {
        for (const [w, h] of SIZES) {
            const p = await open(w, h);
            await prepare(p, { kp: true, mode: 'team', role: 'owner' });
            for (const tab of ['company', 'costs', 'team', 'stats']) {
                await p.evaluate((id) => openCabinetTab(id), tab);
                const st = await state(p);
                const label = w + ' ' + tab + ' ' + JSON.stringify(st);
                assert.ok(st.over <= 0 && st.cabOver <= 0, 'без горизонтального скролу ' + label);
                assert.ok(st.closeVisible && st.closeRight <= w, 'кнопка закриття в межах екрана ' + label);
                assert.equal(st.stripVisible, !['team', 'stats'].includes(tab), label);
            }
        }
    });
});
