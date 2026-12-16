// Еталон uk-DOM калькулятора (усі секції меню, «Детально», результат; текст і атрибути placeholder / aria-label / title…).
// Знятий ДО правок «вузли, створені JS, перемальовуються при зміні мови» (fix/i18n-site-calc-en) і НЕ перегенеровується:
// будь-яка правка має лишити українську розмітку калькулятора байт-у-байт. Файл фікстури створюється лише вручну (WRITE_CALC_GOLDEN=1, коли його ще немає).
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';
import { goldenWithChanges, seedResult, snapshotStates } from './helpers/calc-dom.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const GOLDEN = join(ROOT, 'tests/fixtures/calc-dom-uk-golden.json');
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

test('uk-DOM калькулятора збігається з еталоном (усі секції, «Детально», результат)', async (t) => {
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
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'uk-UA' });
    try {
        await ctx.addInitScript(() => { try { localStorage.setItem('tc_theme', 'light'); } catch (e) { /* приватний режим */ } });
        const p = await ctx.newPage();
        await fixture.goto(p, origin + '/?preview=1', { waitUntil: 'load' });
        await p.waitForFunction(() => typeof openUserMenu === 'function' && document.getElementById('tc-calc-nav') && document.getElementById('tc-kpi-bar'));
        await p.waitForFunction(() => document.documentElement.lang === 'uk' && !document.documentElement.classList.contains('i18n-loading'));
        await p.waitForTimeout(500);
        await seedResult(p);
        const states = await snapshotStates(p);
        if (!existsSync(GOLDEN) && process.env.WRITE_CALC_GOLDEN === '1') writeFileSync(GOLDEN, JSON.stringify(states, null, 1) + '\n');
        const golden = goldenWithChanges(JSON.parse(readFileSync(GOLDEN, 'utf8')));
        assert.deepEqual(Object.keys(states), Object.keys(golden));
        for (const key of Object.keys(golden)) assert.deepEqual(states[key], golden[key], 'стан ' + key);
    } finally { await ctx.close(); }
});
