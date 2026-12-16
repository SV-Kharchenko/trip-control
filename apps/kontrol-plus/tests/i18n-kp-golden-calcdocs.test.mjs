// Еталон uk модалки «Документи заявки» і кнопок у рядку історії, знятий ДО її перекладу (fix/i18n-site-calc-en, зауваження рев'ю). НЕ перегенеровується:
// після правок uk має збігатися байт-у-байт. Фікстура створюється лише вручну (WRITE_CALC_DOCS_GOLDEN=1, коли файлу ще немає).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { closeDocs, docButtons, modalSnapshot, openCalcPage, openDocs, SCENARIOS } from './helpers/calc-docs.mjs';

const GOLDEN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/calc-docs-uk-golden.json');
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

test('uk: модалка «Документи заявки» і кнопки рядка історії збігаються з еталоном', async (t) => {
    const page = await openCalcPage(fixture, null);
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const out = { buttons: await docButtons(page) };
        for (const name of Object.keys(SCENARIOS)) {
            const { toasts } = await openDocs(page, name);
            out[name] = { toasts, modal: await modalSnapshot(page) };
            await closeDocs(page);
        }
        if (!fs.existsSync(GOLDEN) && process.env.WRITE_CALC_DOCS_GOLDEN === '1') fs.writeFileSync(GOLDEN, JSON.stringify(out, null, 1) + '\n');
        assert.deepEqual(out, JSON.parse(fs.readFileSync(GOLDEN, 'utf8')));
    } finally { await page.close(); }
});
