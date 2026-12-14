// Фаза 2b-2 англійською: документні екрани (tc_lang=en), перевірки реквізитів, реєстр заявок. Самі документи,
// тема й текст листа контрагенту — українською за будь-якої мови інтерфейсу.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { kpOpen, serializeDom } from './helpers/kp-app.mjs';
import { SCREENS, docMessages, fieldValues, mountDocs } from './helpers/kp-docs-screens.mjs';
import { mountRegistry } from './helpers/kp-screens.mjs';
import { buildDocPdf } from '../src/lib/pdf-docs.js';
import { buildTtnPdf } from '../src/lib/pdf-ttn.js';
import { buildTripSheetPdf } from '../src/lib/pdf-trip-sheet.js';
import { docSheet } from '../src/lib/xlsx-docs.js';
import { docLabel } from '../src/views/doc-email.js';

const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

const CYR = /[А-Яа-яЄєІіЇїҐґ]/;
const visible = (lines) => lines.join('\n').split('\n').map((l) => l.replace(/ (data-i18n[a-z-]*|onclick|onchange|oninput)="[^"]*"/g, '').trim()).filter((l) => CYR.test(l));
// Українською на en-екрані лишається тільки те, що стоїть у документі або в листі контрагенту.
const DOCUMENT_TEXT = [
    /^"?(послуга|т|ДП)"?$/, // одиниці та марка пального
    /^Ivan P, водій$/, // «Отримав водій» у ТТН
    /^"(Код ЄДРПОУ \d+|Адреса: .*|Платник ПДВ, .*|Не є платником ПДВ|Договір № .*)"$/, // реквізити сторін, як у PDF
    /^"[^"]*(доларів|гривень|гривні|копійок|центів)[^"]*"$/, // сума прописом і курс НБУ
    /^"Курс НБУ на .*"$/,
    /^"?(Рахунок на оплату № .*|Добрий день, .*|У вкладенні:|— Рахунок на оплату № .*|З повагою\.)/, // тема й текст листа
];
// Поля ТТН і таблиця вантажу на картці — попередній перегляд самої накладної.
const dropPreview = () => {
    const box = document.getElementById('t-2b2');
    if (!box.querySelector('.kpt-dl')) throw new Error('немає попереднього перегляду ТТН');
    box.querySelector('.kpt-dl').closest('.card').remove();
    box.querySelector('.kpr-cards').remove();
    [...box.querySelectorAll('p.muted.small')].filter((p) => p.textContent.includes('**')).forEach((p) => p.remove());
};

test('en: документи, ТТН, подорожні листи, «Інше», борги й лист на пошту — англійською; документ і лист контрагенту — українською', async (t) => {
    const page = await kpOpen(fixture, { lang: 'en', timezone: 'Europe/Kyiv' });
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        await page.clock.setFixedTime(new Date('2026-11-10T10:00:00Z'));
        const out = {};
        const values = {};
        for (const name of SCREENS) {
            await page.evaluate(mountDocs, name);
            values[name] = await page.evaluate(fieldValues);
            if (name.startsWith('ttnCard')) await page.evaluate(dropPreview);
            out[name] = await serializeDom(page, ['#t-2b2']);
            const left = visible([...out[name], ...values[name]]).filter((line) => !DOCUMENT_TEXT.some((re) => re.test(line)));
            assert.deepEqual(left, [], name);
        }
        const has = (name, ...words) => { for (const word of words) assert.ok(out[name].join('\n').includes(word), name + ': ' + word); };
        has('listAll', 'Documents', 'Waybill (TTN)', 'Trip sheets', 'Overdue', 'INV-5');
        has('listTtn', 'Create waybill (TTN)');
        has('cardInvoice', 'Download PDF', 'Payments', 'Amount in words');
        has('cardCancelled', 'Voided');
        has('email', 'Send by email', 'Enter a valid recipient email.');
        has('emailOff', 'Email is not configured.');
        has('ttnCard', 'Waybill (TTN) No. 3', 'Cargo details', 'Loading and unloading operations');
        has('ttnNew', 'Consignor', 'Fill in the required fields and fix the errors');
        has('tsNew', 'Issue trip sheet', 'Fill in the required fields');
        has('tsCardClosed', 'Truck trip sheet No. PL-4', 'Totals', 'Vehicle and driver');
        has('otherForm', 'Enter the title and date.');
        has('debts', 'Total, USD', 'Days overdue');

        // Тема й текст листа контрагенту — українською.
        assert.ok(values.email.includes('Рахунок на оплату № INV-5 від 01.11.2026 — Carrier LLC'), values.email.join(' | '));
        assert.ok(values.email.some((v) => v.startsWith('Добрий день, Zerno Trade!')));

        const messages = await page.evaluate(docMessages);
        const line = (name) => messages.find((m) => m.startsWith(name + ': '));
        for (const word of ['Enter the full company name', 'EDRPOU (company code) is 8 digits', 'The IBAN checksum does not match']) assert.ok(line('requisites').includes(word), word + ' | ' + line('requisites'));
        assert.match(line('asset'), /PNG or JPEG only/);
        // Спільні з документом функції без параметра мови віддають український текст (так їх викликають PDF і Excel).
        const DOCUMENT_MESSAGES = /^(tsCalc|refuels|loadedKm|totals|sections): /;
        assert.deepEqual(messages.filter((m) => CYR.test(m) && !DOCUMENT_MESSAGES.test(m)), []);
        assert.match(line('sections'), /Подорожній лист вантажного автомобіля № 4/);
        assert.deepEqual(page.errors, []);
    } finally { await page.close(); }
});

test('реєстр заявок Контроль+: швидкі статуси, колонки, підсумки — uk і en', async (t) => {
    const expect = {
        uk: ['Усі', 'Активні', 'Колонки', 'Показати всі', 'Разом: 2', 'скасованих: 1', 'факт у 1 з 2', 'CSV: як на екрані'],
        en: ['All', 'Active', 'Columns', 'Show all', 'Total: 2', 'cancelled: 1', 'CSV: as on screen'],
    };
    for (const lang of ['uk', 'en']) {
        const page = await kpOpen(fixture, { lang });
        if (!page) { t.skip('no playwright-core / Chromium'); return; }
        try {
            await page.evaluate(mountRegistry);
            const text = (await serializeDom(page, ['#registry-section'])).join('\n');
            for (const word of expect[lang]) assert.ok(text.includes(word), lang + ': ' + word);
            if (lang === 'en') assert.deepEqual(visible([text]), []);
            assert.deepEqual(page.errors, []);
        } finally { await page.close(); }
    }
});

test('PDF, Excel і назва документа в листі однакові з англійським інтерфейсом і без перекладу', async (t) => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-11-10T10:00:00Z') });
    const bytes = (name) => new Uint8Array(fs.readFileSync(new URL('../public/fonts/' + name, import.meta.url)));
    const fonts = { regular: bytes('NotoSans-Regular.ttf'), bold: bytes('NotoSans-Bold.ttf') };
    const party = { legal_name: 'Carrier LLC', edrpou: '12345678', iban: 'UA213223130000026007233566001', legal_address: 'Kyiv', vat_payer: true, vat_number: '1234567890' };
    const invoice = { kind: 'invoice', number: 5, number_text: 'INV-5', doc_date: '2026-11-01', status: 'cancelled', cancelled_at: '2026-11-02', currency: 'USD', rate: 41.5, rate_date: '2026-11-01', total_uah: 49800, vat_rate: 20, vat_mode: 'net', subtotal: 1000, vat_amount: 200, total: 1200, due_date: '2026-11-06', seller: party, buyer: party, lines: [{ sort: 1, title: 'Service', unit: 'послуга', qty: 1, price: 1000, amount: 1000 }] };
    const act = { ...invoice, kind: 'act', status: 'issued', currency: 'UAH' };
    const ttn = { kind: 'ttn', number: 3, number_text: '3', doc_date: '2026-11-04', status: 'issued', carrier: { name: 'C', code: '12345678' }, shipper: { name: 'S' }, consignee: { name: 'P' }, vehicle: { make_model: 'DAF', reg_number: 'AA0000AA' }, driver: { full_name: 'Ivan P' }, tare_t: 15.75, cargo_gross_t: 24.09, total_mass_t: 39.84, lines: [{ cargo_name: 'Wheat', unit: 'т', gross_t: 24.09, bulk: true }], operations: [{ op: 'load', gross_t: 39.84, tare_t: 15.75, net_t: 24.09 }] };
    const sheet = { kind: 'trip_sheet', number: 4, number_text: 'PL-4', doc_date: '2026-11-05', status: 'closed', valid_from: '2026-11-05', valid_to: '2026-11-06', carrier: { name: 'C', code: '1' }, task: { loaded_km: 400 }, vehicle: { fuel_load: 35, fuel_empty: 25 }, driver: { full_name: 'P' }, depart_at: '2026-11-05T05:00:00Z', depart_odometer: 100000, depart_fuel_left: 100, fuel_issued: 200, return_at: '2026-11-06T15:00:00Z', return_odometer: 100900, return_fuel_left: 80, stages: [{ loaded_km: 400, tonnage: 22, arrive_load_at: '2026-11-05T05:30:00Z' }], refuels: [{ liters: 100, price_per_l: 55.5, pay_method: 'card' }], medical_ok: true, medical_by: 'Dr' };
    const make = async () => ({
        invoice: Buffer.from((await buildDocPdf(invoice, { fonts })).bytes).toString('base64'),
        ttn: Buffer.from((await buildTtnPdf(ttn, { fonts })).bytes).toString('base64'),
        sheet: Buffer.from((await buildTripSheetPdf(sheet, { fonts })).bytes).toString('base64'),
        xlsx: JSON.stringify([invoice, act, ttn, sheet].map(docSheet)),
        label: docLabel(invoice),
    });
    const uk = await make();
    globalThis.TcI18n = { t: (key) => 'ENGLISH ' + key, plural: (key) => 'ENGLISH ' + key, locale: () => 'en-GB' };
    try {
        assert.equal(docLabel(invoice, globalThis.TcI18n.t), 'ENGLISH kpa.doc.label', 'підміна справді перекладає те, що йде на екран');
        const en = await make();
        for (const name of Object.keys(uk)) assert.ok(en[name] === uk[name], name + ' відрізняється за англійського інтерфейсу');
        assert.equal(en.label, 'Рахунок на оплату № INV-5 від 01.11.2026');
    } finally { delete globalThis.TcI18n; }
});
