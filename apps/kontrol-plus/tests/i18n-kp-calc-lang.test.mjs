// Контроль+: калькулятор рейсу (той самий index.html сайту) після зміни мови БЕЗ перезавантаження — і uk → en, і en → uk.
// Українське в en дозволене лише для даних (див. DATA_ALLOWED у tests/helpers/calc-dom.mjs); список ALLOWED з i18n-app-browser тут не використовується.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { cyrillicLeftovers, seedResult, snapshotStates, withoutDrift } from '../../../tests/helpers/calc-dom.mjs';
import { kpServer } from './helpers/kp-app.mjs';

const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

async function openCalc(lang) {
    const browser = await fixture.browser();
    const origin = browser && await kpServer(fixture);
    if (!browser || !origin) return null;
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, locale: 'uk-UA' });
    await page.addInitScript((value) => { try { if (value) localStorage.setItem('tc_lang', value); localStorage.setItem('tc_theme', 'light'); } catch (e) { /* приватний режим */ } }, lang);
    await fixture.goto(page, origin + '/?preview=1');
    await page.waitForSelector('#tc-calc-nav .tc-nav-item', { timeout: 20000 });
    await page.waitForFunction((l) => document.documentElement.lang === l && !document.documentElement.classList.contains('i18n-loading'), lang || 'uk');
    await page.waitForTimeout(600);
    await seedResult(page);
    return page;
}
const setLang = async (page, lang) => {
    await page.evaluate((l) => TcI18n.setLang(l, { explicit: true, noUrl: true }), lang);
    await page.waitForFunction((l) => document.documentElement.lang === l, lang);
    await page.waitForTimeout(500);
};

test('Контроль+: калькулятор відкрито українською → en: жодної секції, «Детально» й результату з українськими службовими підписами; en → uk повертає той самий DOM', async (t) => {
    const page = await openCalc(null);
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const before = await snapshotStates(page);
        await setLang(page, 'en');
        assert.deepEqual(cyrillicLeftovers(await snapshotStates(page)), []);
        await setLang(page, 'uk');
        const after = await snapshotStates(page);
        for (const key of Object.keys(before)) assert.deepEqual(withoutDrift(after[key]), withoutDrift(before[key]), 'стан ' + key);
    } finally { await page.close(); }
});

test('Контроль+: калькулятор відкрито англійською → uk: DOM збігається з калькулятором, відкритим українською (англійських залишків немає)', async (t) => {
    const ukPage = await openCalc(null);
    const enPage = ukPage && await openCalc('en');
    if (!ukPage || !enPage) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const reference = await snapshotStates(ukPage);
        await setLang(enPage, 'uk');
        const states = await snapshotStates(enPage);
        for (const key of Object.keys(reference)) assert.deepEqual(withoutDrift(states[key]), withoutDrift(reference[key]), 'стан ' + key);
    } finally { await ukPage.close(); if (enPage) await enPage.close(); }
});
