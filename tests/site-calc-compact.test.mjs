// Компактний «Розрахунок рейсу» на сайті (без isKP()) і перейменування «калькулятор» → «Розрахунок рейсу» у видимих текстах.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const html = stripAllI18n(read('index.html'));
const block = html.slice(html.indexOf('/*TC-COMPACT-START*/'), html.indexOf('/*TC-COMPACT-END*/'));

test('компактний CSS є в index.html і не залежить від isKP() / kp-shell-on', () => {
    assert.ok(block.length > 3000, 'блок TC-COMPACT на місці');
    assert.equal(/kp-shell|isKP|data-app/.test(block), false);
    assert.match(block, /body\.layout-studio\[data-theme\]\[data-studio-view="calc"\] \{[^}]*--tc-h: 30px/);
    assert.match(block, /--kpc-off: var\(--cc-off, var\(--tc-sticky-h, 0px\)\)/);
    assert.match(block, /--kpc-kpi-h: var\(--tc-strip-h, 49px\)/);
    assert.match(block, /clamp\(380px, 34vw, 480px\) minmax\(0, 1fr\)/);
    assert.match(block, /min-height: 360px !important/);
    assert.match(block, /height: 45vh !important/);
    assert.match(block, /@media \(min-width: 901px\) and \(max-width: 1200px\)/);
});

test('висота карти не використовує --tc-map-h; нових зашитих кольорів у блоці немає', () => {
    assert.equal(/height:[^;]*--tc-map-h/.test(block), false);
    assert.match(block, /height: min\(calc\(100vh - var\(--kpc-off\)[^;]*var\(--cc-room, 100vh\)\)[^;]*!important/);
    assert.equal(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/.test(block.replace(/\/\*[\s\S]*?\*\//g, '').replace(/#(tc-|route-|swap-|studio-|podacha-|vehicle-|demo)[\w-]*/g, '')), false, 'лише змінні тем');
});

test('розмітка розрахунку рейсу і id полів на сайті ті самі', () => {
    for (const id of ['route-name', 'dist', 'podacha-dist', 'volume', 'rate', 'swap-ab-btn', 'route-calc-btn', 'waypoints-list', 'osm-base-wrap', 'tc-kpi-bar']) {
        assert.ok(html.includes('id="' + id + '"') || html.includes("'" + id + "'") || html.includes('"' + id + '"'), id);
    }
    assert.ok(html.includes('<body class="layout-studio" data-theme="light">'));
});

test('сайт: ResizeObserver на мапу шле window resize; у Контроль+ це робить kp-calc.js', () => {
    assert.match(html, /document\.documentElement\.getAttribute\('data-app'\) === 'kp'\) return;/);
    assert.match(html, /querySelector\('#studio-right > \.tc-map-frame'\)/);
});

// Видимі рядки: без коментарів (/* */, <!-- -->, // у кінці рядка).
function visible(text) {
    return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' '))
        .split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
}
function walk(dir, out = []) {
    for (const name of readdirSync(new URL('../' + dir, import.meta.url))) {
        if (name === 'node_modules' || name === 'dist' || name === 'tests') continue;
        const rel = dir + '/' + name;
        if (statSync(new URL('../' + rel, import.meta.url)).isDirectory()) walk(rel, out);
        else if (/\.(js|mjs|html|css)$/.test(name)) out.push(rel);
    }
    return out;
}

test('у видимих текстах немає слова «калькулятор»: сайт, лендинг, листи, KP', () => {
    const files = ['index.html', 'landing/kontrol-plus.html', 'lib/weekly-report.js', 'api/calculate.js', 'site.webmanifest', 'scripts/gen-og-image.mjs',
        ...walk('apps/kontrol-plus/src')];
    const bad = [];
    for (const f of files) {
        visible(read(f)).split('\n').forEach((l, i) => { if (/калькулятор/i.test(l)) bad.push(f + ':' + (i + 1)); });
    }
    assert.deepEqual(bad, []);
    assert.match(html, /id="studio-nav-calc"[^>]*>Розрахунок рейсу<\/button>/);
    assert.match(html, /<title>TRIP-CONTROL · розрахунок рейсу/);
    assert.match(html, /tc-panel-eyebrow">Розрахунок рейсу</);
    assert.match(read('apps/kontrol-plus/src/views/request-window.js'), /'Відкрити в розрахунку рейсу'/);
});

// ---- Браузерні перевірки сайту: демо-режим на localhost (?preview=1), власний Chromium Playwright (не Chrome); без нього пропуск ----
import { after, before } from 'node:test';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleFakeConfig } from './helpers/fake-config.mjs';
import { stripAllI18n } from './helpers/i18n-strip.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/json', '.jpg': 'image/jpeg' };

const fixture = createBrowserFixture({ bundled: true });   // як і було: власний Chromium Playwright, не Chrome
before(() => fixture.warmUp());
after(() => fixture.close());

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
    const open = async (w, h, theme = 'light') => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900 });
        const page = await ctx.newPage();
        await page.addInitScript((th) => { try { localStorage.setItem('tc_theme', th); } catch { /* приватний режим */ } }, theme);
        await fixture.goto(page, origin + '/?preview=1', { waitUntil: 'load' });
        await page.waitForFunction(() => document.body.dataset.studioView === 'calc' && document.querySelector('#tc-op .tc-in'));
        await page.waitForTimeout(700);
        return page;
    };
    const contexts = [];
    const track = async (...args) => { const page = await open(...args); contexts.push(page.context()); return page; };
    try { await fn(track); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}
// Стан «після оплати / без першого запуску»: без демо-блоків і банера першого рейсу (у демо кнопка «Розрахувати відстань» прихована).
const realState = (page) => page.evaluate(() => { document.body.classList.remove('demo-mode'); const b = document.getElementById('onboard-banner'); if (b) b.remove(); });

test('браузер 1366×768: «Розрахувати відстань» і крок 1 видно без скролу; поля 30px / 13px, підписи 12px, «Розрахувати відстань» 36px, «Очистити» 38px (light і dark)', async (t) => {
    await withSite(t, async (open) => {
        for (const theme of ['light', 'dark']) {
            const page = await open(1366, 768, theme);
            await realState(page);
            await page.waitForTimeout(300);
            const m = await page.evaluate(() => {
                const r = (s) => document.querySelector(s).getBoundingClientRect();
                const cs = (s) => getComputedStyle(document.querySelector(s));
                return {
                    btn: r('#route-calc-btn'), btnVisible: r('#route-calc-btn').height > 0, panel: r('#studio-left'), scroll: window.scrollY, vh: innerHeight,
                    field: Math.round(r('#tc-op .tc-in').height), fieldFs: cs('#tc-op .tc-in > input').fontSize, label: cs('#tc-op .form-row > label').fontSize,
                    btnH: Math.round(r('#route-calc-btn').height), clearH: Math.round(r('#tc-clear').height), kpi: Math.round(r('.tc-kpi-bar').height),
                    cols: cs('#tc-op .tc-sec-body:has(.tc-f-podacha)').gridTemplateColumns.split(' ').length, over: document.documentElement.scrollWidth - innerWidth,
                };
            });
            assert.equal(m.scroll, 0);
            assert.ok(m.btnVisible && m.btn.top >= 0 && m.btn.bottom <= m.vh, theme + ': кнопка в межах екрана ' + JSON.stringify(m.btn));
            // Панель — окрема колонка зі своїм скролом (#studio-left, висота = --lm-room): вона в межах вікна, а кнопка — всередині неї.
            assert.ok(m.panel.bottom <= m.vh && m.btn.bottom <= m.panel.bottom, theme + ': панель у вікні, кнопка в панелі: ' + JSON.stringify({ panel: m.panel, btn: m.btn }));
            // Після редизайну «ліве меню» (#143/#144): «Розрахувати відстань» у панелі — 36px, «Очистити» (#tc-clear у меню) — 38px; поля й підписи — як були.
            assert.deepEqual([m.field, m.fieldFs, m.label, m.btnH, m.clearH], [30, '13px', '12px', 36, 38], theme);
            assert.ok(m.kpi <= 64, 'KPI — тонка смужка: ' + m.kpi);
            assert.equal(m.cols, 2, 'короткі поля парами');
            assert.ok(m.over <= 0);
            await page.close();
        }
    });
});

test('браузер: меню, панель і мапа однієї висоти (--lm-room), низи на одній лінії; у кінці сторінки під мапою немає порожнечі відносно колонки (1366 і 1920)', async (t) => {
    await withSite(t, async (open) => {
        for (const [w, h] of [[1366, 768], [1920, 1080]]) {
            const page = await open(w, h);
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
            await page.waitForTimeout(400);
            const m = await page.evaluate(() => {
                const r = (s) => document.querySelector(s).getBoundingClientRect();
                const room = parseFloat(document.documentElement.style.getPropertyValue('--lm-room'));
                return { map: [Math.round(r('.tc-map-frame').top), Math.round(r('.tc-map-frame').bottom)], left: [Math.round(r('#studio-left').top), Math.round(r('#studio-left').bottom)],
                    nav: [Math.round(r('#tc-calc-nav').top), Math.round(r('#tc-calc-nav').bottom)], mapH: Math.round(r('.tc-map-frame').height), room };
            });
            assert.ok(Math.abs(m.map[1] - m.left[1]) <= 1 && Math.abs(m.nav[1] - m.left[1]) <= 1, w + ': низи мапи, панелі й меню на одній лінії: ' + JSON.stringify(m));
            assert.ok(Math.abs(m.map[0] - m.left[0]) <= 1 && Math.abs(m.nav[0] - m.left[0]) <= 1, w + ': верхи на одній лінії: ' + JSON.stringify(m));
            assert.ok(Math.abs(m.mapH - m.room) <= 1 && m.mapH >= 360, w + ': висота мапи = --lm-room: ' + JSON.stringify(m));
            // На початку сторінки колонки в межах вікна: низ мапи не нижче вікна.
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.waitForTimeout(300);
            const top = await page.evaluate(() => { const b = document.querySelector('.tc-map-frame').getBoundingClientRect(); return [Math.round(b.bottom), innerHeight]; });
            assert.ok(top[0] <= top[1], w + ': мапа в межах вікна на початку сторінки');
            await page.close();
        }
    });
});

test('браузер 390: без горизонтального скролу; поля 40px і 16px (iOS не зумить), одна колонка, мапа 320px; те саме на 1024 і 1920', async (t) => {
    await withSite(t, async (open) => {
        for (const theme of ['light', 'dark']) {
            const page = await open(390, 844, theme);
            const m = await page.evaluate(() => {
                const i = document.querySelector('#tc-op .tc-in > input');
                return {
                    over: document.documentElement.scrollWidth - innerWidth, fs: getComputedStyle(i).fontSize, h: Math.round(document.querySelector('#tc-op .tc-in').getBoundingClientRect().height),
                    cols: getComputedStyle(document.querySelector('#tc-op .tc-sec-body:has(.tc-f-podacha)')).gridTemplateColumns.split(' ').length,
                    map: Math.round(document.querySelector('.tc-map-frame').getBoundingClientRect().height), vh: innerHeight,
                };
            });
            assert.ok(m.over <= 0, theme + ': горизонтальний скрол ' + m.over);
            assert.deepEqual([m.fs, m.h, m.cols], ['16px', 40, 1], theme);
            assert.equal(m.map, 320, theme + ': на ≤900px мапа 320px (а не 40vh) — index.html, медіа-запит max-width: 900px');
            await page.close();
        }
        for (const [w, h] of [[1024, 768], [1920, 1080]]) {
            const page = await open(w, h);
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, w + ': без горизонтального скролу');
            await page.close();
        }
    });
});

test('браузер: перемикач «покроково / усе одразу» і каскад прибутку на місці й працюють', async (t) => {
    await withSite(t, async (open) => {
        const page = await open(1366, 768);
        const ids = await page.evaluate(() => ({ stepper: !!document.querySelector('#tc-acc, .tc-acc'), cascade: !!document.getElementById('tc-cascade'), kpi: !!document.querySelector('.tc-kpi-bar'), detail: !!document.querySelector('.tc-kb-detail') }));
        assert.deepEqual(ids, { stepper: true, cascade: true, kpi: true, detail: true });
        await page.click('.tc-kb-detail');
        await page.waitForTimeout(400);
        assert.equal(await page.evaluate(() => document.body.dataset.calcDetail), '1', '«Детально» відкриває каскад');
        assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('tc-cascade')).display !== 'none'), true);
    });
});

test('браузер: ДЕМО-стан (банер першого запуску + демо-блоки) 1366×768 light/dark — «Підставити демо-рейс» і панель без скролу сторінки; банер — компактна картка в панелі; 390 без h-скролу', async (t) => {
    await withSite(t, async (open) => {
        for (const theme of ['light', 'dark']) {
            const page = await open(1366, 768, theme);
            const m = await page.evaluate(() => {
                const r = (s) => document.querySelector(s).getBoundingClientRect();
                const list = document.getElementById('setup-checks');
                return {
                    demo: document.body.classList.contains('demo-mode'), bannerVisible: r('#onboard-banner').height > 0, banner: Math.round(r('#onboard-banner').height), bannerInPanel: !!document.querySelector('#studio-left #onboard-banner'),
                    action: r('#onboard-banner .btn'), close: r('#onboard-banner .hint-close'), truck: r('#tc-op .tc-f-truck'), scroll: window.scrollY, vh: innerHeight,
                    chipsFit: [...list.children].every((c) => c.getBoundingClientRect().right <= list.getBoundingClientRect().right + 1),
                    note: getComputedStyle(document.getElementById('tc-demo-fields-note')).display !== 'none', over: document.documentElement.scrollWidth - innerWidth,
                };
            });
            assert.equal(m.demo, true);
            assert.ok(m.bannerVisible && m.banner <= 96 && m.bannerInPanel, theme + ': банер — компактна картка всередині панелі (≈80px): ' + m.banner);
            assert.ok(m.action.top >= 0 && m.action.bottom <= m.vh && m.action.height >= 24, theme + ': «Підставити демо-рейс» видно ' + JSON.stringify(m.action));
            assert.ok(m.close.bottom <= m.vh, theme + ': хрестик на місці');
            assert.ok(m.truck.bottom <= m.vh, theme + ': останнє поле кроку 1 без скролу: ' + m.truck.bottom);
            assert.equal(m.scroll, 0);
            assert.equal(m.chipsFit, true, theme + ': статуси налаштувань не обрізані');
            assert.equal(m.note, true, 'демо-підказка на місці (зміст не прибрано)');
            assert.ok(m.over <= 0);
            await page.close();
        }
        for (const theme of ['light', 'dark']) {
            const page = await open(390, 844, theme);
            assert.ok(await page.evaluate(() => document.body.classList.contains('demo-mode')));
            assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, theme + ': демо на 390 без горизонтального скролу');
            await page.close();
        }
    });
});

test('браузер: меню, панель і мапа завжди однієї висоти й у межах вікна (room() перераховується на scroll); на початку — до низу вікна, у кінці — низ мапи = низ колонки', async (t) => {
    await withSite(t, async (open) => {
        const geo = (page) => page.evaluate(() => {
            const b = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; };
            return { map: b('.tc-map-frame'), left: b('#studio-left'), nav: b('#tc-calc-nav'), kpi: b('#tc-kpi-bar').bottom, vh: innerHeight };
        });
        const scrollTo = async (page, y) => { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(450); };
        const aligned = (g, at) => {
            for (const part of ['top', 'bottom']) {
                assert.ok(Math.abs(g.map[part] - g.left[part]) <= 1 && Math.abs(g.nav[part] - g.left[part]) <= 1, at + ': ' + part + ' мапи, панелі й меню на одній лінії ' + JSON.stringify(g));
            }
            assert.ok(g.map.bottom <= g.vh, at + ': низ мапи ' + g.map.bottom + ' у межах вікна ' + g.vh);
        };
        for (const [w, h] of [[1366, 768], [1280, 600], [1920, 1080]]) {
            for (const theme of ['light', 'dark']) {
                const page = await open(w, h, theme);
                const at = w + 'x' + h + ' ' + theme;
                // Початок: колонки під KPI-смугою й доходять до низу вікна (мінус відступ 16px).
                await scrollTo(page, 0);
                const g0 = await geo(page);
                aligned(g0, at + ' scroll 0');
                assert.ok(g0.map.top >= g0.kpi, at + ': верх мапи ' + g0.map.top + ' не під KPI-смугою ' + g0.kpi);
                assert.ok(g0.map.bottom >= g0.vh - 18, at + ': мапа доходить до низу вікна: ' + g0.map.bottom + ' ≥ ' + (g0.vh - 18));
                // Посередині й у кінці: висоти не розходяться (мапа = панель = меню), нічого не виходить нижче вікна.
                await scrollTo(page, 200);
                aligned(await geo(page), at + ' scroll 200');
                await scrollTo(page, 99999);
                aligned(await geo(page), at + ' кінець');
                assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, at + ': без горизонтального скролу');
                await page.close();
            }
        }
        // Телефон: мапа 320px і після прокрутки.
        const phone = await open(390, 844);
        await scrollTo(phone, 300);
        const mh = await phone.evaluate(() => Math.round(document.querySelector('.tc-map-frame').getBoundingClientRect().height));
        assert.equal(mh, 320, '390: мапа 320px');
    });
});

// Регресія після #143: колонки (меню, панель, мапа) з'їжджали під KPI-смугу (≈120px у кінці сторінки), бо контейнер не був вищим за них і sticky нікуди рухатись.
// Верх кожної колонки на будь-якому кроці скролу — не вище за низ KPI-смуги (допуск 1px); колонки не виходять нижче вікна; на телефоні нічого не липне.
test('браузер: верх колонок (меню, панель, мапа) не під KPI-смугою на скролі 150, 300 і в кінці сторінки — 1024×768, 1366×768, 1920×1080 (light і dark)', async (t) => {
    await withSite(t, async (open) => {
        const geo = (page) => page.evaluate(() => {
            const b = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: Math.round(r.top * 10) / 10, bottom: Math.round(r.bottom * 10) / 10 }; };
            return { map: b('.tc-map-frame'), left: b('#studio-left'), nav: b('#tc-calc-nav'), kpi: b('#tc-kpi-bar').bottom, vh: innerHeight, y: Math.round(scrollY), max: document.documentElement.scrollHeight - innerHeight };
        });
        const scrollTo = async (page, y) => { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(450); };
        for (const [w, h] of [[1366, 768], [1920, 1080], [1024, 768]]) {
            for (const theme of ['light', 'dark']) {
                const page = await open(w, h, theme);
                const at = w + 'x' + h + ' ' + theme;
                for (const y of [150, 300, 99999]) {
                    await scrollTo(page, y);
                    const g = await geo(page);
                    const step = at + ' скрол ' + (y === 99999 ? 'в кінець (' + g.y + ')' : y);
                    for (const col of ['map', 'left', 'nav']) {
                        assert.ok(g[col].top >= g.kpi - 1, step + ': верх «' + col + '» ' + g[col].top + ' не під KPI-смугою (низ ' + g.kpi + ') ' + JSON.stringify(g));
                        assert.ok(g[col].bottom <= g.vh + 1, step + ': низ «' + col + '» ' + g[col].bottom + ' у межах вікна ' + g.vh);
                    }
                    // Меню, панель і мапа по-прежньому однієї висоти й на одній лінії.
                    assert.ok(Math.abs(g.map.top - g.left.top) <= 1 && Math.abs(g.nav.top - g.left.top) <= 1 && Math.abs(g.map.bottom - g.left.bottom) <= 1 && Math.abs(g.nav.bottom - g.left.bottom) <= 1, step + ': колонки на одній лінії ' + JSON.stringify(g));
                }
                await page.close();
            }
        }
        // Телефон (≤900): sticky вимкнений, як і було — колонки йдуть звичайним потоком, --lm-room/--lm-cols не виставляються.
        const phone = await open(390, 844);
        for (const y of [150, 99999]) await scrollTo(phone, y);
        const p = await phone.evaluate(() => ({
            room: document.documentElement.style.getPropertyValue('--lm-room'), cols: document.documentElement.style.getPropertyValue('--lm-cols'),
            mapPos: getComputedStyle(document.querySelector('.tc-map-frame')).position, over: document.documentElement.scrollWidth - innerWidth,
            colsMin: getComputedStyle(document.getElementById('studio-columns')).minHeight,
        }));
        assert.deepEqual([p.room, p.cols, p.mapPos, p.colsMin], ['', '', 'relative', 'auto'], '390: sticky вимкнений, висоту контейнера не задано');
        assert.ok(p.over <= 0, '390: без горизонтального скролу');
    });
});
