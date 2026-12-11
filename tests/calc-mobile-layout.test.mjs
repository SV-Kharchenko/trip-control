// Мобільний калькулятор на 390px: сайт і той самий сайт зі стилями Контроль+ (TWA = app.trip-control.com з kp-site-rem.css поверх).
// Перевіряє дублі підписів, нижню фіксовану панель, горизонтальний скрол, KPI-смугу й місце карти.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };
const KP_CSS = '/apps/kontrol-plus/src/kp-site-rem.css';

const fixture = createBrowserFixture();
before(() => fixture.warmUp());
after(() => fixture.close());

function serve(req, res) {
    if (handleFakeConfig(req, res)) return;
    const url = new URL(req.url, 'http://x');
    const file = join(root, url.pathname);
    if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404); res.end(); return; }
    const ext = extname(file);
    res.writeHead(200, { 'content-type': (TYPES[ext] || 'text/html') + '; charset=utf-8' });
    if (ext !== '.html') { res.end(readFileSync(file)); return; }
    let html = localizeHtml(readFileSync(file, 'utf8'));
    if (url.searchParams.get('kp')) {
        html = html.replace('<html lang="uk">', '<html lang="uk" data-app="kp">').replace('</head>', '<link rel="stylesheet" href="' + KP_CSS + '"></head>');
    }
    res.end(html);
}

async function withPage(t, { width = 390, height = 800, kp = false }, fn) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server('site', serve);
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 900 });
    try {
        await fixture.goto(page, origin + '/index.html?preview=1&theme=light' + (kp ? '&kp=1' : ''));
        await page.waitForSelector('#tc-calc-nav .tc-nav-item', { timeout: 20000 });
        await page.evaluate(async () => {
            const dist = document.getElementById('dist');
            dist.value = '1753';
            dist.dispatchEvent(new Event('input', { bubbles: true }));
            await window.calculate();
        });
        await page.waitForTimeout(200);
        await fn(page);
    } finally {
        await page.close();
    }
}

const SHORT = ['Маршрут', 'Пальне', 'Параметри', 'Витрати', 'Останні', 'ТЗ'];
const FULL = ['Маршрут', 'Пальне', 'Додаткові параметри', 'Витрати', 'Останні маршрути', 'ТЗ'];

const tabState = () => [...document.querySelectorAll('#tc-calc-nav .tc-nav-item')].map((b) => {
    const name = b.querySelector('.tc-nav-name');
    return {
        label: name.textContent, text: b.textContent, size: parseFloat(getComputedStyle(name).fontSize),
        before: getComputedStyle(name, '::before').content, tip: getComputedStyle(b.querySelector('.tc-nav-tip')).display,
        cut: b.getBoundingClientRect().left < 0 || b.getBoundingClientRect().right > window.innerWidth,
    };
});

for (const kp of [false, true]) {
    const app = kp ? ' (Контроль+)' : '';

    test('390px: every tab has exactly one label, all tabs fit' + app, async (t) => {
        await withPage(t, { kp }, async (page) => {
            const tabs = await page.evaluate(tabState);
            assert.deepEqual(tabs.map((x) => x.label), SHORT);
            for (const tab of tabs) {
                assert.equal(tab.text.split(tab.label).length, 2, 'duplicated label: ' + tab.text);
                assert.ok(tab.size >= 11, 'label is really visible: ' + tab.label);
                assert.equal(tab.before, 'none', 'no second label from CSS: ' + tab.label);
                assert.equal(tab.tip, 'none');
                assert.equal(tab.cut, false, 'tab is cut: ' + tab.label);
            }
        });
    });

    test('390px: export and Telegram buttons keep one readable label' + app, async (t) => {
        await withPage(t, { kp }, async (page) => {
            const buttons = await page.evaluate(() => {
                window.setCalcDetail(true);
                document.body.classList.remove('demo-mode'); // повний доступ: кнопки експорту видимі
                return [...document.querySelectorAll('#tc-result-actions .btn')].filter((b) => b.offsetParent).map((b) => {
                    const r = b.getBoundingClientRect();
                    return { text: b.textContent.trim(), over: b.scrollWidth - b.clientWidth, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
                });
            });
            assert.ok(buttons.some((b) => b.text.includes('Експорт у Excel')) && buttons.some((b) => b.text.includes('Надіслати в Telegram')));
            for (const b of buttons) {
                assert.doesNotMatch(b.text, /(.{4,}?)\s*\1/, 'duplicated phrase');
                assert.ok(b.over <= 1 && b.left >= 0 && b.right <= 390, 'clipped: ' + b.text);
            }
            for (let i = 0; i < buttons.length; i++) {
                for (const other of buttons.slice(i + 1)) {
                    const a = buttons[i];
                    const overlap = a.left < other.right - 1 && other.left < a.right - 1 && a.top < other.bottom - 1 && other.top < a.bottom - 1;
                    assert.equal(overlap, false, 'overlap: ' + a.text + ' / ' + other.text);
                }
            }
        });
    });

    test('390px: nothing in the form is covered by the bottom bar, no horizontal scroll' + app, async (t) => {
        await withPage(t, { kp }, async (page) => {
            for (const key of ['route', 'fuel', 'extras', 'costs', 'recent', 'vehicle']) {
                const result = await page.evaluate((section) => {
                    document.querySelector('.tc-nav-item[data-key="' + section + '"]').click();
                    const bar = document.querySelector('#tc-calc-nav .tc-nav-actions');
                    const covered = [];
                    let checked = 0;
                    const targets = document.querySelectorAll('#tc-op :is(input, select, textarea, button, a[href]), .tc-op-pill');
                    for (const el of targets) {
                        if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
                        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                        const r = el.getBoundingClientRect();
                        if (r.width < 2 || r.height < 2) continue;
                        checked += 1;
                        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                        if ((hit && bar.contains(hit)) || r.bottom > bar.getBoundingClientRect().top + 1) covered.push(el.id || el.className || el.tagName);
                    }
                    // Докручено донизу: кінець калькулятора вище панелі (відступ сторінки, а не лише scroll-padding).
                    window.scrollTo(0, document.documentElement.scrollHeight);
                    const end = document.getElementById('studio-columns').getBoundingClientRect().bottom;
                    return {
                        covered, checked, end: end - bar.getBoundingClientRect().top,
                        wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
                    };
                }, key);
                assert.ok(result.checked > 0 || key === 'recent', key + ': nothing checked');
                assert.deepEqual(result.covered, [], key);
                assert.ok(result.end <= 0, key + ': end of the form is under the bar by ' + result.end);
                assert.ok(result.wide <= 0, key + ': horizontal scroll ' + result.wide);
            }
        });
    });

    test('390px: map sits under the route fields and fits, KPI card is not sticky, buttons are content-sized' + app, async (t) => {
        await withPage(t, { kp }, async (page) => {
            const g = await page.evaluate(() => {
                const map = document.querySelector('.tc-map-frame');
                const bar = document.querySelector('#tc-calc-nav .tc-nav-actions');
                const width = (id) => document.getElementById(id).getBoundingClientRect().width;
                return {
                    after: map.previousElementSibling && map.previousElementSibling.id,
                    height: map.getBoundingClientRect().height,
                    room: bar.getBoundingClientRect().top,
                    pills: [...document.querySelectorAll('.tc-op-pill')].every((p) => map.contains(p)),
                    pillCount: document.querySelectorAll('.tc-op-pill').length,
                    kpi: getComputedStyle(document.getElementById('tc-kpi-bar')).position,
                    detail: width('kb-detail'), calc: width('route-calc-btn'), clear: width('tc-clear'),
                };
            });
            assert.equal(g.after, 'route-fields-slot');
            assert.ok(g.height >= 200 && g.height <= g.room, 'map height ' + g.height + ' of ' + g.room);
            assert.ok(g.pillCount > 0 && g.pills);
            assert.notEqual(g.kpi, 'sticky');
            assert.ok(g.detail < 200 && g.calc + g.clear < 340, JSON.stringify(g));
        });
    });
}

test('1280px: the map stays in the right column and tabs keep full names', async (t) => {
    await withPage(t, { width: 1280 }, async (page) => {
        const g = await page.evaluate(() => ({
            parent: document.querySelector('.tc-map-frame').parentElement.id,
            names: [...document.querySelectorAll('.tc-nav-name')].map((n) => n.textContent),
        }));
        assert.equal(g.parent, 'studio-right');
        assert.deepEqual(g.names, FULL);
    });
});
