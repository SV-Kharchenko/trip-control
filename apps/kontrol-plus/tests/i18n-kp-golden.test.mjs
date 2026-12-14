// Українська версія оболонки й вхідних екранів Контроль+ не змінилась після i18n (еталон знято з origin/main до фази 2a).
// Оновити еталон свідомо: UPDATE_GOLDEN=1 node --test tests/i18n-kp-golden.test.mjs
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { kpOpen, snapshotScreens } from './helpers/kp-app.mjs';

const GOLDEN = new URL('./fixtures/i18n-kp-uk-golden.json', import.meta.url);
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

test('uk: DOM каркаса, входу, реєстрації, пейволу й тексти помилок — як в еталоні', async (t) => {
    const page = await kpOpen(fixture);
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const now = await snapshotScreens(page);
        if (process.env.UPDATE_GOLDEN) fs.writeFileSync(GOLDEN, JSON.stringify(now, null, 1) + '\n');
        const want = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
        for (const key of Object.keys(want)) assert.deepEqual(now[key], want[key], key);
        assert.deepEqual(page.errors, []);
    } finally { await page.close(); }
});
