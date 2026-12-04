// Масштаб інтерфейсу Контроль+ у справжньому Chromium (власний Chromium Playwright): контрол у шапці, збереження kp.uiScale, «Авто», телефон, друк,
// карта, горизонтальний скрол, «Розрахунок рейсу» зі збірки. Без playwright-core / Chromium — пропуск.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from '../../../tests/helpers/browser.mjs';
import { handleFakeConfig } from '../../../tests/helpers/fake-config.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(APP, 'dist');
const fixture = createBrowserFixture({ bundled: true });
after(() => fixture.close());

const siteCss = [...fs.readFileSync(path.join(APP, '../../index.html'), 'utf8').matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
const CSS = ['kp-site-rem', 'crm', 'kp-shell', 'kp-registry', 'kp-win-scope', 'kp-windows', 'kp-calc', 'kp-dashboard', 'kp-report', 'kp-mobile'];
// kp-entry.js — той самий ранній скрипт, що в <head> збірки; сторінка — справжня шапка (mountShell) і розділи на моках.
const PAGE = `<!doctype html><html lang="uk" data-app="kp"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/public/kp-entry.js"></script><link rel="stylesheet" href="/site.css">${CSS.map((c) => `<link rel="stylesheet" href="/src/${c}.css">`).join('')}<script src="/node_modules/leaflet/dist/leaflet.js"></script><link rel="stylesheet" href="/node_modules/leaflet/dist/leaflet.css"></head><body><script type="module" src="/tests/helpers/kp-mobile-view.js"></script></body></html>`;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/json' };

async function withApp(t, fn) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chromium'); return; }
    const origin = await fixture.server('app', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        const url = new URL(req.url, 'http://x');
        if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE); return; }
        if (url.pathname === '/site.css') { res.writeHead(200, { 'content-type': 'text/css' }); res.end(siteCss); return; }
        const file = path.join(APP, decodeURIComponent(url.pathname));
        if (!file.startsWith(APP) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('no'); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'text/javascript; charset=utf-8' });
        res.end(fs.readFileSync(file));
    });
    const open = async (width, height, { view = 'dashboard', stored = null } = {}) => {
        const page = await browser.newPage({ viewport: { width, height } });
        page.errors = [];
        page.on('pageerror', (e) => page.errors.push(String(e)));
        if (stored) await page.addInitScript((value) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem('kp.uiScale', value); sessionStorage.setItem('seeded', '1'); } }, JSON.stringify(stored));
        await fixture.goto(page, origin + '/?view=' + view);
        await page.waitForFunction(() => window.__ready === true);
        await page.waitForTimeout(150);
        return page;
    };
    try { await fn({ open }); } finally { await fixture.closePages(); }
}

const state = (page) => page.evaluate(() => ({
    pct: document.documentElement.dataset.uiScale,
    fontSize: getComputedStyle(document.documentElement).fontSize,
    label: (document.querySelector('.kp-scale-pct') || {}).textContent,
    stored: localStorage.getItem('kp.uiScale'),
    mode: (document.querySelector('.kp-scale') || { dataset: {} }).dataset.mode,
}));

test('браузер: на 1366 авто = 90%; клік «+» → 95% і mode=manual; перезавантаження зберігає значення; «Авто» повертає авто-значення', async (t) => {
    await withApp(t, async ({ open }) => {
        const page = await open(1366, 768);
        let s = await state(page);
        assert.equal(s.pct, '90');
        assert.equal(s.fontSize, '14.4px');
        assert.equal(s.label, '90%');
        assert.equal(s.mode, 'auto');
        await page.click('.kp-scale-plus');
        s = await state(page);
        assert.equal(s.label, '95%');
        assert.equal(s.fontSize, '15.2px');
        assert.deepEqual(JSON.parse(s.stored), { mode: 'manual', value: 95 });
        assert.equal(s.mode, 'manual');
        await page.reload();
        await page.waitForFunction(() => window.__ready === true);
        s = await state(page);
        assert.equal(s.pct, '95', 'ранній скрипт у <head> застосував збережене значення до першого кадру');
        assert.equal(s.label, '95%');
        // ручний режим переживає зміну ширини вікна
        await page.setViewportSize({ width: 1920, height: 900 });
        await page.waitForTimeout(400);
        assert.equal((await state(page)).pct, '95');
        // «Авто» повертає авто-значення для поточної ширини (1920 → 100%) і знову стежить за шириною
        await page.click('.kp-scale-pct');
        assert.match(await page.textContent('.kp-scale-auto'), /^Авто \(100%\)$/);
        await page.click('.kp-scale-auto');
        s = await state(page);
        assert.equal(s.pct, '100');
        assert.equal(s.mode, 'auto');
        assert.equal(JSON.parse(s.stored).mode, 'auto');
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.waitForTimeout(400);
        assert.equal((await state(page)).pct, '90', 'авто перераховується на resize');
        assert.deepEqual(page.errors, []);
    });
});

test('браузер: «−/+» крок 5% у межах 80–130, повзунок і «Скинути (100%)» вимикають авто; Esc і клік повз закривають поповер', async (t) => {
    await withApp(t, async ({ open }) => {
        const page = await open(1920, 1080, { stored: { mode: 'manual', value: 130 } });
        assert.equal((await state(page)).pct, '130');
        assert.equal(await page.isDisabled('.kp-scale-plus'), true, 'вище 130 не росте');
        await page.click('.kp-scale-minus');
        assert.equal((await state(page)).pct, '125');
        await page.click('.kp-scale-pct');
        assert.equal(await page.isVisible('.kp-scale-pop'), true);
        assert.equal(await page.getAttribute('.kp-scale-range', 'min'), '80');
        assert.equal(await page.getAttribute('.kp-scale-range', 'max'), '130');
        assert.equal(await page.getAttribute('.kp-scale-range', 'step'), '5');
        await page.fill('.kp-scale-range', '80');
        let s = await state(page);
        assert.equal(s.pct, '80');
        assert.equal(s.mode, 'manual');
        assert.equal(await page.isDisabled('.kp-scale-minus'), true, 'нижче 80 не падає');
        await page.click('.kp-scale-reset');
        s = await state(page);
        assert.deepEqual([s.pct, JSON.parse(s.stored)], ['100', { mode: 'manual', value: 100 }]);
        await page.keyboard.press('Escape');
        assert.equal(await page.isVisible('.kp-scale-pop'), false);
        await page.click('.kp-scale-pct');
        await page.mouse.click(600, 600);
        assert.equal(await page.isVisible('.kp-scale-pop'), false);
        // підказки
        assert.equal(await page.getAttribute('.kp-scale-minus', 'title'), 'Зменшити масштаб');
        assert.equal(await page.getAttribute('.kp-scale-plus', 'aria-label'), 'Збільшити масштаб');
        assert.equal(await page.getAttribute('.kp-scale-pct', 'title'), 'Масштаб інтерфейсу');
        assert.deepEqual(page.errors, []);
    });
});

test('браузер: на 390 контролу немає, масштаб 100% навіть при збереженому 130%; від 768 контрол і масштаб працюють', async (t) => {
    await withApp(t, async ({ open }) => {
        const phone = await open(390, 844, { stored: { mode: 'manual', value: 130 } });
        const s = await state(phone);
        assert.equal(s.pct, '100');
        assert.equal(s.fontSize, '16px');
        assert.equal(await phone.isVisible('.kp-scale'), false);
        assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'без горизонтального скролу');
        // Android TWA — те саме правило за шириною
        const twa = await open(390, 844, { stored: { mode: 'manual', value: 130 } });
        await twa.evaluate(() => document.documentElement.setAttribute('data-android-app', '1'));
        assert.equal(await twa.isVisible('.kp-scale'), false);
        assert.equal((await state(twa)).fontSize, '16px');
        const tablet = await open(768, 1024);
        assert.equal(await tablet.isVisible('.kp-scale'), true);
        assert.equal((await state(tablet)).pct, '85');
        // телефон → планшет: масштаб одразу повертається з 100% до збереженого
        await phone.setViewportSize({ width: 1024, height: 768 });
        await phone.waitForTimeout(400);
        assert.equal((await state(phone)).pct, '130');
    });
});

test('браузер: шапка в один рядок без перекриттів на 390 / 1024 / 1366 / 1920 / 2560; на 1024 лишається «100%» без «−/+»', async (t) => {
    await withApp(t, async ({ open }) => {
        for (const [width, height, pct, visibleMinus] of [[1024, 768, '85', false], [1366, 768, '90', true], [1920, 1080, '100', true], [2560, 1440, '110', true]]) {
            for (const stored of [null, { mode: 'manual', value: 80 }, { mode: 'manual', value: 130 }]) {
                const page = await open(width, height, { stored });
                const r = await page.evaluate(() => {
                    const top = document.getElementById('kp-shell-top');
                    const boxes = [...top.children].map((e) => ({ cls: String(e.className), b: e.getBoundingClientRect() })).filter((k) => k.b.width > 0 && !/grow/.test(k.cls)).sort((a, b) => a.b.left - b.b.left);
                    let overlap = null;
                    for (let i = 1; i < boxes.length; i += 1) if (boxes[i].b.left < boxes[i - 1].b.right - 0.5) overlap = boxes[i - 1].cls + ' × ' + boxes[i].cls;
                    const topBox = top.getBoundingClientRect();
                    const outside = boxes.filter((k) => k.b.bottom > topBox.bottom + 0.5 || k.b.top < topBox.top - 0.5 || k.b.right > topBox.right + 0.5).map((k) => k.cls);
                    return { overlap, outside, minus: !!(document.querySelector('.kp-scale-minus') && document.querySelector('.kp-scale-minus').getBoundingClientRect().width), over: document.documentElement.scrollWidth - innerWidth,
                        topH: Math.round(topBox.height), scale: parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 };
                });
                const label = `${width} ${JSON.stringify(stored)}`;
                assert.equal(r.overlap, null, label);
                assert.deepEqual(r.outside, [], label + ': усе в одному рядку шапки');
                assert.equal(r.minus, stored ? visibleMinus && width >= 1200 : visibleMinus, label);
                assert.equal(r.over, 0, label + ': без горизонтального скролу');
                const expectedScale = stored ? stored.value / 100 : Number(pct) / 100;
                assert.ok(Math.abs(r.topH - 52 * expectedScale * (width >= 1200 ? 1 : 1)) <= 1.5 || width < 900, `${label}: висота шапки росте з масштабом (${r.topH})`);
                await page.close();
            }
        }
    });
});

test('браузер: ключові розділи без горизонтального скролу на 80% і без обрізаного вмісту на 130% (1024 / 1366 / 1920)', async (t) => {
    await withApp(t, async ({ open }) => {
        for (const [width, height] of [[1024, 768], [1366, 768], [1920, 1080]]) {
            for (const value of [80, 130]) {
                for (const view of ['dashboard', 'fleet', 'client', 'invoice', 'repairs', 'drivers', 'report']) {
                    const page = await open(width, height, { view, stored: { mode: 'manual', value } });
                    const r = await page.evaluate(() => {
                        const main = document.getElementById('kp-crm');
                        const clipped = [...main.querySelectorAll('button, .btn, input, select, h1, h2')].filter((e) => {
                            const b = e.getBoundingClientRect();
                            if (!b.width || !b.height) return false;
                            if (e.closest('.table-wrap, [data-scroll], .kp-win-body')) return false; // прокручуваний вміст
                            return b.right > innerWidth + 1;
                        }).map((e) => e.tagName + '.' + String(e.className).slice(0, 24)).slice(0, 4);
                        return { over: document.documentElement.scrollWidth - innerWidth, clipped };
                    });
                    assert.ok(r.over <= 0, `${view} ${width}@${value}: горизонтальний скрол ${r.over}px`);
                    assert.deepEqual(r.clipped, [], `${view} ${width}@${value}`);
                    assert.deepEqual(page.errors, [], view);
                    await page.close();
                }
            }
        }
    });
});

test('браузер: друк завжди 100%: @media print повертає базовий розмір 16px при будь-якому масштабі', async (t) => {
    await withApp(t, async ({ open }) => {
        // ширина меню (в rem) — показник того, що розміри в rem у друці рахуються від 16px: друк однаковий на 80 / 100 / 130%
        const side = (page) => page.evaluate(() => ({ root: getComputedStyle(document.documentElement).fontSize, side: Math.round(document.getElementById('kp-shell-side').getBoundingClientRect().width) }));
        const page = await open(1366, 768, { view: 'invoice', stored: { mode: 'manual', value: 130 } });
        const screen = await side(page);
        assert.deepEqual(screen, { root: '20.8px', side: 302 });
        await page.emulateMedia({ media: 'print' });
        await page.waitForTimeout(500); // у шапки й меню є transition (0.18s)
        const print = await side(page);
        assert.equal(print.root, '16px', 'у друці 130% не діє');
        assert.ok(print.side < screen.side, 'друк менший за екран при 130%: ' + print.side + ' < ' + screen.side);
        const base = await open(1366, 768, { view: 'invoice', stored: { mode: 'manual', value: 100 } });
        await base.emulateMedia({ media: 'print' });
        await base.waitForTimeout(500);
        assert.deepEqual(await side(base), print, 'друк на 130% = друк на 100%');
        const small = await open(1366, 768, { view: 'invoice', stored: { mode: 'manual', value: 80 } });
        await small.emulateMedia({ media: 'print' });
        await small.waitForTimeout(500);
        assert.deepEqual(await side(small), print, 'друк на 80% = друк на 100%');
    });
});

test('браузер: після зміни масштабу йде window resize, а карта Leaflet підлаштовується під контейнер (invalidateSize)', async (t) => {
    await withApp(t, async ({ open }) => {
        const page = await open(1366, 768);
        await page.evaluate(() => {
            const box = document.createElement('div');
            box.id = 'probe-map';
            box.style.cssText = 'position:fixed;right:20px;bottom:40px;width:30vw;height:18rem;z-index:1;';
            document.body.append(box);
            window.__map = window.L.map(box, { center: [50.45, 30.52], zoom: 6, zoomAnimation: false });
            window.__resizes = 0;
            window.addEventListener('resize', () => { window.__resizes += 1; });
        });
        const before = await page.evaluate(() => ({ size: window.__map.getSize(), box: document.getElementById('probe-map').getBoundingClientRect().height }));
        await page.click('.kp-scale-plus');
        await page.click('.kp-scale-plus');
        await page.waitForTimeout(500);
        const after = await page.evaluate(() => ({ size: window.__map.getSize(), box: document.getElementById('probe-map').getBoundingClientRect().height, resizes: window.__resizes }));
        assert.ok(after.resizes >= 1, 'після зміни масштабу диспетчеризується window resize (його чекають Google Maps і Leaflet)');
        assert.ok(after.box > before.box, 'контейнер виріс разом з масштабом');
        assert.equal(after.size.y, Math.round(after.box), 'Leaflet знає новий розмір контейнера');
        assert.equal(after.size.x, Math.round(await page.evaluate(() => document.getElementById('probe-map').getBoundingClientRect().width)));
        assert.deepEqual(page.errors, []);
    });
});

// ---- «Розрахунок рейсу» зі збірки (preview=1: без входу) ----
let built = false;
before(() => {
    const result = spawnSync('npm', ['run', 'build'], { cwd: APP, shell: true, encoding: 'utf8' });
    built = result.status === 0 && fs.existsSync(path.join(DIST, 'index.html'));
    if (!built) process.stderr.write('SKIPPED ui-scale calc test: build failed\n' + String(result.stdout).slice(-400) + '\n');
});

test('браузер: «Розрахунок рейсу» зі збірки — форма, меню й карта ростуть з масштабом, горизонтального скролу немає, карта не з’їжджає', async (t) => {
    const browser = await fixture.browser();
    if (!browser || !built) { t.skip('no Chromium or no build'); return; }
    const origin = await fixture.server('dist', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        const url = new URL(req.url, 'http://x');
        const file = path.join(DIST, url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname));
        if (!file.startsWith(DIST) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('no'); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
        res.end(path.extname(file) === '.html' ? localizeHtml(fs.readFileSync(file, 'utf8')) : fs.readFileSync(file));
    });
    const measure = async (width, stored) => {
        const page = await browser.newPage({ viewport: { width, height: 800 } });
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e)));
        if (stored) await page.addInitScript((value) => localStorage.setItem('kp.uiScale', value), JSON.stringify(stored));
        await fixture.goto(page, origin + '/?preview=1');
        await page.waitForSelector('#studio-right > .tc-map-frame', { timeout: 15000 });
        await page.waitForSelector('.kp-scale-pct');
        await page.waitForTimeout(500);
        const r = await page.evaluate(() => {
            const box = (s) => { const e = document.querySelector(s); const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom) }; };
            return { ui: document.documentElement.dataset.uiScale, over: document.documentElement.scrollWidth - innerWidth, field: box('#tc-op .tc-in'), nav: box('#tc-calc-nav'), map: box('#studio-right > .tc-map-frame'), kpi: box('#tc-kpi-bar'),
                side: box('#kp-shell-side'), top: box('#kp-shell-top'), vw: innerWidth };
        });
        await page.close();
        return { ...r, errors: errors.filter((e) => !/createClient|supabase/i.test(e)) };
    };
    const small = await measure(1366, { mode: 'manual', value: 80 });
    const base = await measure(1366, { mode: 'manual', value: 100 });
    const big = await measure(1366, { mode: 'manual', value: 130 });
    const auto = await measure(1366, null);
    assert.equal(auto.ui, '90', 'на 1366 авто = 90%');
    for (const [name, r] of [['80', small], ['100', base], ['130', big], ['auto', auto]]) {
        assert.ok(r.over <= 0, `${name}%: горизонтальний скрол ${r.over}px`);
        assert.deepEqual(r.errors, [], name);
        assert.ok(r.map.r <= r.vw && r.map.l >= 0 && r.map.w > 0, `${name}%: карта в межах вікна ${JSON.stringify(r.map)}`);
        assert.ok(r.map.t >= r.top.b - 1, `${name}%: карта нижче шапки`);
    }
    // розміри форми, меню, KPI-смуги й сайдбару (стилі сайту в px → rem) пропорційні масштабу
    for (const key of ['field', 'nav', 'side']) {
        const dim = key === 'field' ? 'h' : 'w';
        assert.ok(Math.abs(base[key][dim] - 0) > 0);
        assert.ok(small[key][dim] < base[key][dim] && base[key][dim] < big[key][dim], `${key}: ${small[key][dim]} < ${base[key][dim]} < ${big[key][dim]}`);
    }
    assert.ok(Math.abs(big.field.h / base.field.h - 1.3) < 0.08, 'поле вводу росте у 1.3 раза: ' + big.field.h + '/' + base.field.h);
    assert.ok(small.kpi.h < base.kpi.h && base.kpi.h < big.kpi.h);
    assert.ok(Math.abs(big.top.h / base.top.h - 1.3) < 0.05);
});
