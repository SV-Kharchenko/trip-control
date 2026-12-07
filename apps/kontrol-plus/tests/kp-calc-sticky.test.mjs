// Контроль+ «Розрахунок рейсу»: колонки (меню, панель, мапа) липнуть під KPI-смугою і не з'їжджають під неї на жодному кроці скролу.
// Регресія після #143 на сайті: контейнер не був вищим за колонки (--lm-room), sticky не було куди рухатись, ≈120px під KPI в кінці сторінки. У Контроль+ футера під колонками нема, тож там це захист від повторення.
// Збірка (dist) з preview=1, як у ui-scale-browser.test.mjs; без Chromium або збірки — пропуск.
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
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/json' };
const fixture = createBrowserFixture({ bundled: true });
after(() => fixture.close());

let built = false;
before(() => {
    const result = spawnSync('npm', ['run', 'build'], { cwd: APP, shell: true, encoding: 'utf8' });
    built = result.status === 0 && fs.existsSync(path.join(DIST, 'index.html'));
    if (!built) process.stderr.write('SKIPPED kp-calc-sticky: build failed\n' + String(result.stdout).slice(-400) + '\n');
});

test('браузер Контроль+: верх колонок (меню, панель, мапа) не під KPI-смугою на скролі 150, 300 і в кінці — 1024×768, 1366×768, 1920×1080', async (t) => {
    const browser = await fixture.browser();
    if (!browser || !built) { t.skip('no Chromium or no build'); return; }
    const origin = await fixture.server('dist-sticky', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        const url = new URL(req.url, 'http://x');
        const file = path.join(DIST, url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname));
        if (!file.startsWith(DIST) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('no'); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
        res.end(path.extname(file) === '.html' ? localizeHtml(fs.readFileSync(file, 'utf8')) : fs.readFileSync(file));
    });
    const geo = (page) => page.evaluate(() => {
        const b = (s) => { const r = document.querySelector(s).getBoundingClientRect(); return { top: Math.round(r.top * 10) / 10, bottom: Math.round(r.bottom * 10) / 10 }; };
        return { map: b('#studio-right > .tc-map-frame'), left: b('#studio-left'), nav: b('#tc-calc-nav'), kpi: b('#tc-kpi-bar').bottom, vh: innerHeight, y: Math.round(scrollY) };
    });
    for (const [w, h] of [[1366, 768], [1920, 1080], [1024, 768]]) {
        const page = await browser.newPage({ viewport: { width: w, height: h } });
        try {
            await fixture.goto(page, origin + '/?preview=1');
            await page.waitForSelector('#studio-right > .tc-map-frame', { timeout: 15000 });
            await page.waitForSelector('#tc-calc-nav .tc-nav-item', { timeout: 15000 });
            await page.waitForTimeout(700);
            for (const y of [150, 300, 99999]) {
                await page.evaluate((v) => window.scrollTo(0, v), y);
                await page.waitForTimeout(450);
                const g = await geo(page);
                const step = 'KP ' + w + 'x' + h + ' скрол ' + (y === 99999 ? 'в кінець (' + g.y + ')' : y);
                for (const col of ['map', 'left', 'nav']) {
                    assert.ok(g[col].top >= g.kpi - 1, step + ': верх «' + col + '» ' + g[col].top + ' не під KPI-смугою (низ ' + g.kpi + ') ' + JSON.stringify(g));
                    assert.ok(g[col].bottom <= g.vh + 1, step + ': низ «' + col + '» ' + g[col].bottom + ' у межах вікна ' + g.vh);
                }
            }
        } finally { await page.close(); }
    }
});
