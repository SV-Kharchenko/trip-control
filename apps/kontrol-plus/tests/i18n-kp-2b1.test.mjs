// Фаза 2b-1 англійською: екрани (tc_lang=en), формати, перевірки, експорти (лишаються українськими), множина,
// відповіді підписання договору і форма реквізитів при зміні мови.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { kpOpen } from './helpers/kp-app.mjs';
import { snapshot2b1 } from './helpers/kp-screens.mjs';
import { buildXlsx, safeSheetName } from '../src/lib/xlsx.js';
import { unzipSync, strFromU8 } from 'fflate';

const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

const CYR = /[А-Яа-яЄєІіЇїҐґ]/;
// Видимий текст і підписи без службових атрибутів (ключі, обробники).
const visible = (lines) => lines.join('\n').split('\n').map((l) => l.replace(/ (data-i18n[a-z-]*|onclick|onchange|oninput)="[^"]*"/g, '').trim()).filter((l) => CYR.test(l));

test('en: клієнти, картка, форма, реквізити, договори, реєстр і вікно заявки — без української, крім модулів 2b-2', async (t) => {
    const page = await kpOpen(fixture, { lang: 'en' });
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const out = await snapshot2b1(page);
        const messages = out.messages;
        delete out.messages;
        // «Анулювати…» — спільна кнопка з views/docs-other.js (модуль фази 2b-2).
        for (const [name, lines] of Object.entries(out)) assert.deepEqual(visible(lines).filter((l) => l !== '"Анулювати…"'), [], name);

        const text = (name) => out[name].join('\n');
        for (const word of ['Clients', '+ Add client', 'EDRPOU (company code) / Tax ID (IPN)', 'Sole proprietor (FOP)', 'LLC']) assert.ok(text('clients').includes(word), word);
        assert.match(text('clientsEmpty'), /View only: a Manager sees the organisation data/);
        for (const word of ['Copy company details', 'Trip and rate history', 'Partly paid', '03/11/2026', '90,000 ₴', 'Send by email', '5 days (default)']) assert.ok(text('clientCard').includes(word), word);
        assert.match(text('clientInvalid'), /The name is longer than 200 characters/);
        assert.match(text('clientInvalid'), /EDRPOU \(company code\) is 8 digits/);
        assert.match(text('clientInvalid'), /Payment term is a whole number from 0 to 365 days/);
        assert.match(text('clientNew'), /Enter the client name/);
        assert.match(text('requisites'), /EDRPOU \(company code\) is 8 digits/);
        assert.match(text('requisites'), /Price excludes VAT/);
        assert.match(text('requisitesReadOnly'), /invoices INV-/);
        assert.match(text('contracts'), /Contract No\. 7 of 15\/01\/2026/);
        assert.match(text('contracts'), /Enter the contract number and date\./);
        assert.match(text('contractsTab'), /Expires within 30 days|Expired/);
        assert.match(text('registry'), /Total: 2/);
        assert.match(text('registry'), /Mark as paid/);
        assert.match(text('requestWindow'), /Request 12/);
        assert.match(text('requestWindow'), /Cancelled: no reason/);

        // Шаблон імпорту й назви колонок файлу — українські; тексти помилок — англійські.
        const all = messages.join('\n');
        assert.match(all, /Назва;Артикул;Одиниця;Кількість;Ціна за одиницю;Дата;Постачальник;Примітка/);
        assert.match(all, /The header is missing columns: Назва, Кількість, Ціна за одиницю\./);
        assert.match(all, /Unclosed quotes on line 1\./);
        assert.match(all, /Contract No\. 7 of 15\/01\/2026/);
        assert.deepEqual(messages.filter((m) => CYR.test(m) && !/Назва|Фільтр|Колодки/.test(m) && !m.startsWith('{')), []);
        assert.deepEqual(page.errors, []);
    } finally { await page.close(); }
});

test('en: CSV реєстру (site-код КП) лишається українським — заголовки, статуси, оплата', async (t) => {
    const page = await kpOpen(fixture, { lang: 'en' });
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const csv = await page.evaluate(() => {
            currentOrgRole = 'owner';
            currentWorkMode = 'team';
            registryDocs = { a1: { contract_no: '7', docs: [{ id: 'd1', kind: 'invoice', status: 'issued', number: 'INV-5' }] } };
            return registryCsv([{ id: 'a1', registry_no: '12', trip_date: '2026-11-03', route_name: 'Kyiv run', status: 'accepted', user_id: 'u1', vehicles: [] }], 'all');
        });
        assert.match(csv, /№ реєстру.*Дата рейсу.*Договір.*Рахунок.*Акт.*Оплата.*Причина скасування/);
        assert.match(csv, /Активна/);
        assert.match(csv, /INV-5 \(виданий\)/);
        assert.match(csv, /не оплачено/);
    } finally { await page.close(); }
});

test('Excel: назва аркуша за замовчуванням і вміст комірок не залежать від мови', () => {
    assert.equal(safeSheetName(''), 'Аркуш');
    const files = unzipSync(buildXlsx({ name: 'Звіт', columns: [10], rows: [['Дохід план']] }));
    assert.match(strFromU8(files['xl/workbook.xml']), /name="Звіт"/);
    assert.match(strFromU8(files['xl/sharedStrings.xml']), /Дохід план/);
});

test('пейвол: «Learn more on trip-control.com» в en веде на /en/, в uk — на головну', async (t) => {
    for (const [lang, path] of [['en', '/en/'], ['uk', '/']]) {
        const page = await kpOpen(fixture, { lang });
        if (!page) { t.skip('no playwright-core / Chromium'); return; }
        try {
            const href = await page.evaluate(() => window.__kp.renderPaywall({ context: null, siteUrl: 'https://trip-control.com' }).querySelector('a').getAttribute('href'));
            assert.equal(href, 'https://trip-control.com' + path, lang);
        } finally { await page.close(); }
    }
});
