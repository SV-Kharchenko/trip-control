import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { kpOpen } from './helpers/kp-app.mjs';
import { mount2c2, snapshot2c2 } from './helpers/kp-2c2-screens.mjs';
import { KP_SCOPE } from '../../../scripts/i18n-kp-scope.mjs';
import { COST_CSV_HEADER, costCsvRows } from '../src/lib/maintenance.js';
import { importErrorText, unitText, unitCode } from '../src/lib/repairs.js';
import { importTemplateCsv, buildImportRows } from '../src/lib/csv.js';

const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

test('храповик: у 2c лишились лише власний парк і телематика; модулі ремонтів — у 2a', () => {
    const left = KP_SCOPE['2c'];
    assert.ok(left.length > 0 && left.every((f) => /^(lib\/own-fleet\.js|lib\/telematics\/|views\/own-fleet\/)/.test(f)), left.join(', '));
    for (const f of ['lib/repairs.js', 'lib/maintenance.js', 'views/repairs.js', 'views/repairs-cost.js', 'views/repairs-form.js', 'views/repairs-handlers.js', 'views/repairs-import.js', 'views/repairs-maintenance.js', 'views/repairs-stock.js']) {
        assert.ok(KP_SCOPE['2a'].includes(f), f);
    }
});

test('uk (без перекладача): одиниці, тексти перевірки імпорту й експорт вартості — українською', () => {
    assert.deepEqual(['шт', 'л', 'кг', 'м', 'компл', 'упак', ''].map(unitText), ['шт', 'л', 'кг', 'м', 'компл', 'упак', '']);
    for (const text of ['Назва: 1–200 символів', 'Артикул: до 64 символів', 'Кількість: число більше 0', 'Ціна: число від 0', 'Дата: ДД.ММ.РРРР або РРРР-ММ-ДД',
        'Артикул повторюється у файлі', 'Назва без артикула повторюється у файлі', 'Забагато запчастин (понад 5000)', 'Невідомий текст']) {
        assert.equal(importErrorText(text), text);
    }
    assert.deepEqual(COST_CSV_HEADER, ['Авто', 'Ремонтів', 'Запчастини, грн', 'СТО, грн', 'Витрати, грн', 'Км', 'Грн/км']);
    assert.equal(costCsvRows([{ vehicle_label: 'A', repairs_count: 1, cost: 3 }]).at(-1)[0], 'Разом');
});

// Дані користувача з фікстур і назви колонок файлу імпорту (лишаються як у шаблоні) — не перекладаються.
const COLUMNS = /Назва|Артикул|Одиниця|Кількість|Ціна за одиницю|Ціна|Дата|Постачальник|Примітка/g;
const CYR = /[А-Яа-яЇїІіЄєҐґ]/;

test('en: ремонти, ТО, склад, вартість, імпорт і відповідальні — англійською; експорти й імпорт українського файлу — як і раніше', async (t) => {
    const page = await kpOpen(fixture, { lang: 'en', timezone: 'Europe/Kyiv' });
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const out = await snapshot2c2(page);
        for (const [name, lines] of Object.entries(out)) {
            if (name === 'messages') continue;
            assert.deepEqual(lines.map((l) => l.replace(COLUMNS, '')).filter((l) => CYR.test(l)), [], name);
        }
        const has = (name, ...words) => { for (const word of words) assert.ok(out[name].join('\n').includes(word), name + ': ' + word); };
        has('repairs', 'Repairs and stock', 'Cost per km', '250,000 km', 'Oil filter × 2 pcs · 241 ₴', 'Maintenance: Oil change, Tachograph check', '+ New repair', 'Reverse');
        has('repairErrors', 'Choose a vehicle.', 'Describe the works.');
        has('repairShort', 'Not enough in stock: Oil filter. Nothing was written off.');
        has('stock', 'Stock value:', '5 pcs', '0 set', 'Receipt', 'CSV template');
        has('maintenance', 'overdue by 1,200 km', '20,000 km / 12 mo', 'Enter the odometer reading', 'Start: ');
        has('maintenanceOdometer', 'Current mileage:', '251,200 km');
        has('cost', '4,200.5', '0.41 ₴/km', 'no mileage', 'Custom period');
        has('handlers', 'Dispatcher', 'Repairs manager', 'Repairs managers: 1 of 2 (1 pending)');
        has('stockImportErrors', 'Назва: 1–200 characters', 'Кількість: a number greater than 0', 'Дата: DD.MM.YYYY or YYYY-MM-DD');
        // Імпорт українського CSV при англійському інтерфейсі: файл розібрано, рядки в таблиці перегляду.
        has('stockImportPreview', 'Oil filter', 'Brake pads', 'New spare part', 'Receipt to an existing part', 'Import');
        has('stockImportXlsx', 'CSV is required');

        const line = (name) => out.messages.find((m) => m.startsWith(name + ': '));
        for (const m of out.messages) if (!m.startsWith('costCsv: ')) assert.equal(CYR.test(m), false, m);
        for (const word of ['Not enough in stock', 'Line 1: choose a spare part.', 'Line 2: the quantity must be greater than 0.', 'Overdue']) {
            assert.ok(out.messages.join('\n').includes(word), word);
        }
        assert.ok(line('perKm').includes('0.40 ₴/km') && line('perKm').includes('1,234.50 ₴/km'), line('perKm'));
        assert.ok(line('roles').includes('Repairs manager'));
        // Експорт вартості лишається українським при англійському інтерфейсі.
        assert.ok(line('costCsv').includes('"Авто","Ремонтів","Запчастини, грн"') && line('costCsv').includes('"Разом"'), line('costCsv'));
        assert.deepEqual(page.errors, []);
    } finally {
        await page.close();
    }
});

test('імпорт: шаблон залишається українським, а український файл розбирається незалежно від мови інтерфейсу', () => {
    const template = importTemplateCsv();
    assert.ok(template.includes('Назва;Артикул;Одиниця;Кількість') || template.includes('Назва'), template.slice(0, 80));
    const rows = buildImportRows(template).rows;
    assert.ok(rows.length >= 2);
    assert.equal(rows[0].name, 'Фільтр масляний');
});

test('unitCode: у БД лише українські коди одиниць', () => {
    assert.deepEqual(['pcs', 'PCS', 'L', 'kg', 'm', 'set', 'шт', 'л', 'упак', ' pcs ', ''].map(unitCode), ['шт', 'шт', 'л', 'кг', 'м', 'компл', 'шт', 'л', 'упак', 'шт', '']);
});

// Нова запчастина з дефолтною одиницею: у kp_part_upsert іде p_unit = «шт» і в uk, і в en; вільний ввід en-позначення нормалізується.
for (const lang of ['uk', 'en']) {
    test('нова запчастина (' + lang + '): p_unit — український код, дефолт на екрані мовою інтерфейсу', async (t) => {
        const page = await kpOpen(fixture, lang === 'en' ? { lang: 'en', timezone: 'Europe/Kyiv' } : { timezone: 'Europe/Kyiv' });
        if (!page) { t.skip('no playwright-core / Chromium'); return; }
        try {
            await page.clock.setFixedTime(new Date('2026-11-18T10:00:00Z'));
            const save = async (typed) => page.evaluate(async (typedUnit) => {
                const box = document.getElementById('t-2c2');
                const input = box.querySelector('#kpr-p-unit');
                const shown = input.value;
                if (typedUnit !== null) input.value = typedUnit;
                box.querySelector('#kpr-p-name').value = 'Filter';
                window.__rpcCalls.length = 0;
                box.querySelector('.kpr-panel form').requestSubmit();
                await new Promise((r) => setTimeout(r, 300));
                return { shown, unit: window.__rpcCalls.filter(([fn]) => fn === 'kp_part_upsert').map(([, args]) => args.p_unit) };
            }, typed);
            const fresh = () => page.evaluate(mount2c2, ['stockNew']);
            await fresh();
            const byDefault = await save(null);
            assert.deepEqual(byDefault.unit, ['шт']);
            assert.equal(byDefault.shown, lang === 'en' ? 'pcs' : 'шт');
            await fresh();
            assert.deepEqual((await save('kg')).unit, ['кг']);
            await fresh();
            assert.deepEqual((await save('упак')).unit, ['упак']);
            assert.deepEqual(page.errors, []);
        } finally {
            await page.close();
        }
    });
}
