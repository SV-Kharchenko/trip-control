// Українська версія екранів фази 2c-1 (дашборд, автопарк, водії, GPS і карта, статистика, звіт) не змінилась після i18n
// (еталон знято з origin/main до фази). Оновити еталон свідомо: UPDATE_GOLDEN=1 node --test tests/i18n-kp-golden-2c1.test.mjs
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { kpOpen } from './helpers/kp-app.mjs';
import { snapshot2c1 } from './helpers/kp-2c1-screens.mjs';

const GOLDEN = new URL('./fixtures/i18n-kp-uk-golden-2c1.json', import.meta.url);
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

test('uk: DOM дашборда, автопарку, водіїв, GPS, статистики й звіту — як в еталоні', async (t) => {
    const page = await kpOpen(fixture, { timezone: 'Europe/Kyiv' });
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const now = await snapshot2c1(page);
        if (process.env.UPDATE_GOLDEN) fs.writeFileSync(GOLDEN, JSON.stringify(now, null, 1) + '\n');
        const want = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
        // Службові атрибути data-i18n* (розмітка перекладу) на екран не впливають: порівнюємо без них.
        const visible = (lines) => lines.map((l) => l.replace(/ data-i18n(-attr|-w)?="[^"]*"/g, ''));
        assert.deepEqual(Object.keys(now), Object.keys(want));
        for (const key of Object.keys(want)) assert.deepEqual(visible(now[key]), visible(want[key]), key);
        assert.deepEqual(page.errors, []);
    } finally { await page.close(); }
});
