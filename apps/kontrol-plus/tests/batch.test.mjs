import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { unwrapTr } from './helpers/unwrap-tr.mjs';
import { docStatusKey, docStatusLabel } from '../src/lib/docs.js';

const read = (file) => unwrapTr(file, fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8'));
const readRoot = (file) => fs.readFileSync(new URL('../../../' + file, import.meta.url), 'utf8');
const css = read('src/crm.css');

// ---- 1. Статуси актів ----
test('п.1: акт — «Створено» / «Підписано» / «Анульовано», рахунок лишає статус оплати', () => {
    assert.equal(docStatusLabel('act', 'issued', false), 'Створено');
    assert.equal(docStatusLabel('act', 'issued', true), 'Підписано');
    assert.equal(docStatusLabel('act', 'cancelled', true), 'Анульовано');
    assert.equal(docStatusKey('act', 'issued', true), 'signed');
    for (const [status, label] of [['issued', 'Виставлено'], ['partial', 'Частково оплачено'], ['paid', 'Оплачено'], ['overdue', 'Прострочено'], ['cancelled', 'Анульовано']]) {
        assert.equal(docStatusLabel('invoice', status), label, status);
    }
    const docs = read('src/views/docs.js');
    assert.match(docs, /statusBadge\(r\.pay_status, r\.kind, signed\.has\(r\.id\)\)/);
    assert.match(docs, /r\.kind === 'act' \? h\('span', \{ class: 'kpd-kind kpd-kind-act' \}, 'Акт'\)/);
    assert.match(css, /\.kpd-st-signed \{/);
    assert.match(read('src/views/docs-card.js'), /rpc\('kp_doc_sign', \{ p_doc: doc\.id, p_signed: !signed \}\)/);
});

test('п.1: міграція підпису акта — окрема таблиця, RPC лише для власника, без прямого доступу', () => {
    const sql = readRoot('supabase/migrations/20261028095418_kp_act_signatures.sql');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.kp_document_signatures/);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY;/);
    assert.match(sql, /v_org uuid := public\.kp_docs_org\('owner'\)/);
    assert.match(sql, /v_org uuid := public\.kp_docs_org\('read'\)/);
    assert.match(sql, /DOC_SIGN_ACT_ONLY/);
    assert.equal(/GRANT .* TO anon/i.test(sql), false);
    assert.match(sql, /НЕ застосовувати на прод/);
    // Не редагує старі міграції й викликає лише оголошені функції.
    const declared = new Set();
    for (const name of fs.readdirSync(new URL('../../../supabase/migrations/', import.meta.url))) {
        for (const m of readRoot('supabase/migrations/' + name).matchAll(/CREATE (?:OR REPLACE )?FUNCTION public\.([a-z_0-9]+)\s*\(/gi)) declared.add(m[1]);
    }
    for (const m of sql.replace(/--.*$/gm, '').matchAll(/public\.([a-z_0-9]+)\(/g)) assert.ok(declared.has(m[1]), m[1]);
});

// ---- 2. ТТН в Excel: графа 5 — назва одиниці, число — у кількості / масі ----
test('п.2: «Одиниця вимірювання» — назва, число переїжджає в кількість і масу (Excel, PDF-текст, збереження)', async () => {
    const { normalizeCargoLine } = await import('../src/lib/ttn.js');
    const { cargoCells, cargoTotals, CARGO_COLUMNS } = await import('../src/lib/ttn-text.js');
    const { ttnSheet } = await import('../src/lib/xlsx-docs.js');
    assert.deepEqual(normalizeCargoLine({ unit: '22', places: '', gross_t: '' }), { unit: 'т', places: '', gross_t: 22 }, '«Кількість місць» не заповнюється автоматично');
    assert.deepEqual(normalizeCargoLine({ unit: '22,5', places: null, gross_t: 20 }), { unit: 'т', places: null, gross_t: 20 });
    assert.deepEqual(normalizeCargoLine({ unit: 'кг', places: 3 }), { unit: 'кг', places: 3 }, 'назва лишається як є');
    assert.equal(normalizeCargoLine({ unit: ' 5 ', places: 7, gross_t: 9 }).places, 7, 'заповнені графи не чіпаємо');

    const doc = {
        kind: 'ttn', status: 'issued', number: 1, doc_date: '2026-10-27', cargo_gross_t: 22, operations: [],
        lines: [
            { cargo_name: 'Пшениця', unit: '22', places: null, gross_t: null },
            { cargo_name: 'Ящики', unit: 'шт', places: 40, price: 10, amount: 400, gross_t: 1.2 },
        ],
    };
    const sheet = ttnSheet(doc);
    const unitCol = CARGO_COLUMNS.findIndex((c) => c.key === 'unit');
    const placesCol = CARGO_COLUMNS.findIndex((c) => c.key === 'places');
    const grossCol = CARGO_COLUMNS.findIndex((c) => c.key === 'gross_t');
    assert.equal(CARGO_COLUMNS[unitCol].no, '5');
    const dataRows = sheet.rows.filter((r) => r[1] && (r[1].v === 'Пшениця' || r[1].v === 'Ящики'));
    assert.equal(dataRows.length, 2);
    assert.equal(dataRows[0][unitCol].v, 'т', 'у графі 5 — назва одиниці, а не 22');
    assert.notEqual(dataRows[0][placesCol].v, 22, 'місця — лише те, що ввів користувач');
    assert.ok(!dataRows[0][placesCol].v || dataRows[0][placesCol].v === '—', 'порожньо / прочерк');
    assert.equal(dataRows[0][grossCol].v, 22);
    assert.equal(dataRows[1][unitCol].v, 'шт');
    assert.equal(dataRows[1][placesCol].v, 40);
    assert.equal(cargoCells(doc.lines[0], 0).unit, 'т');
    assert.equal(cargoTotals(doc).places, '40');
    assert.equal(cargoCells(doc.lines[0], 0).places, '—');
});

// ---- 3. Кнопки створення лише на потрібних вкладках ----
test('п.3: на кожній вкладці лише своя кнопка створення: «Акти» — акт, «Рахунки» — рахунок, «ТТН» — ТТН, «Подорожні листи» — подорожній лист', async () => {
    const fakeDom = { createElement: (tag) => ({ tagName: tag, children: [], attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, append(...n) { this.children.push(...n); }, addEventListener() {}, classList: {}, className: '' }), createTextNode: (text) => ({ text }) };
    Object.defineProperty(globalThis, 'document', { value: fakeDom, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'Node', { value: class {}, configurable: true, writable: true });
    try {
        const { createButtonsFor } = await import('../src/views/docs.js');
        const text = (el) => el.children.map((c) => (c.text !== undefined ? c.text : text(c))).join('');
        const labels = (tab) => createButtonsFor(tab).map(text);
        assert.deepEqual(labels('acts'), ['Створити акт']);
        assert.deepEqual(labels('invoices'), ['Створити рахунок']);
        assert.deepEqual(labels('ttn'), ['Створити ТТН']);
        assert.deepEqual(labels('trip_sheets'), ['Створити подорожній лист']);
        for (const tab of ['', 'contracts', 'other', undefined]) assert.deepEqual(labels(tab), [], String(tab));
    } finally {
        delete globalThis.document;
        delete globalThis.Node;
    }
    const docs = read('src/views/docs.js');
    assert.match(docs, /renderDocList\(app, access, TAB_KIND\[route\.tab\] \|\| '', route\.tab \|\| ''\)/);
});

// ---- 4. Статистика: графік фіксованої висоти, шрифти 12px, легенда і значення ----
test('п.4: графік ~240px заввишки, підписи 12px без масштабування, значення над стовпчиками, легенда', async () => {
    const { CHART, compactMoney, monthsChartShapes } = await import('../src/lib/stats.js');
    assert.equal(CHART.h, 240);
    assert.equal(CHART.font, 12);
    assert.equal(compactMoney(128400), '128 тис');
    assert.equal(compactMoney(1300000), '1,3 млн');
    assert.equal(compactMoney(950), '950');
    const months = [
        { key: '2026-08', revenue: 0, profit: 0, trips: 0 },
        { key: '2026-09', revenue: 300000, profit: 50000, trips: 2 },
        { key: '2026-10', revenue: 1300000, profit: 400000, trips: 5 },
    ];
    for (const width of [480, 640, 1100]) {
        const shapes = monthsChartShapes(months, width, 240);
        for (const [tag, attrs] of shapes) {
            if (tag !== 'text') continue;
            assert.equal(attrs['font-size'], 12, 'підписи фіксованого розміру ' + width);
            assert.ok(attrs.y >= 10 && attrs.y <= 240, 'підпис у межах висоти ' + attrs.y);
        }
        for (const [tag, attrs] of shapes) if (tag === 'rect') assert.ok(attrs.y >= 0 && attrs.y + attrs.height <= 240 + 0.1);
        const values = shapes.filter(([tag]) => tag === 'text').map(([, , text]) => text);
        assert.ok(values.includes('1,3 млн') && values.includes('400 тис'), 'значення над стовпчиками ' + values.join(','));
    }
    const view = read('src/views/stats.js');
    assert.match(view, /svgEl\('svg', \{ width: w, height: CHART\.h, viewBox: '0 0 ' \+ w \+ ' ' \+ CHART\.h/);
    assert.match(view, /class: 'kps-legend'/);
    assert.match(css, /\.kps-chart svg \{ display: block; max-width: 100%; height: 15rem; \}/);
});

// ---- 5. Ліве меню: стабільна геометрія (не залежить від JS-змінних), 24px до контенту скрізь ----
test('п.5: меню має фіксований padding, змінні з fallback, відступ 24px між меню й контентом на всіх сторінках', () => {
    assert.match(css, /:root \{ --kp-nav-w: 14rem; --kp-gap: 1.5rem; \}/);
    assert.match(css, /width: var\(--kp-nav-w, 14rem\); z-index: 35; box-sizing: border-box;\n\s+display: flex; flex-direction: column; padding: 0.75rem 0.625rem;/);
    assert.match(css, /body\.kp-nav-on\.layout-studio #main-app \{ max-width: none !important; margin-left: 0 !important; margin-right: 0 !important; padding-left: calc\(var\(--kp-nav-w, 14rem\) \+ var\(--kp-gap, 1.5rem\)\) !important; padding-right: var\(--kp-gap, 1.5rem\) !important; \}/);
    assert.equal(/data-studio-view="history"\]:not\(\[data-kp-view\]\) #main-app/.test(css), false, 'окремих відступів для історії / огляду більше немає');
    assert.match(css, /#kp-side \.kp-nav button \{ justify-content: center; padding: 0; width: 2.5rem; margin-inline: auto; \}/);
});

test('п.5: production-збірка містить усі правила меню після стилів сайту', async () => {
    const dist = new URL('../dist/', import.meta.url);
    if (!fs.existsSync(new URL('index.html', dist))) return; // dist збирається окремо (npm run build)
    const html = fs.readFileSync(new URL('index.html', dist), 'utf8');
    const link = html.match(/<link rel="stylesheet" href="(\/kp-assets\/site-bridge-[^"]+\.css)">/);
    assert.ok(link, 'стилі Контроль+ підключено <link> у head');
    assert.ok(html.indexOf(link[0]) > html.lastIndexOf('</style>', html.indexOf(link[0])), 'після стилів сайту');
    const built = fs.readFileSync(new URL('.' + link[1].replace('/kp-assets/', '/kp-assets/'), dist), 'utf8');
    for (const needle of ['#kp-side{position:fixed', 'padding:.75rem .625rem', '--kp-gap: 1.5rem', 'padding-left:calc(var(--kp-nav-w, 14rem) + var(--kp-gap, 1.5rem))!important', '@media (max-width: 1024px)']) {
        assert.ok(built.includes(needle), 'у збірці: ' + needle);
    }
});

// ---- 6. Нові поля водія: валідація й міграція ----
test('п.6: ІПН / РНОКПП — рівно 10 цифр, паспорт і телефон перевіряються, порожні поля дозволені', async () => {
    const { validateDriverDetails } = await import('../src/lib/fleet.js');
    const ok = validateDriverDetails({ phone: '+380 (67) 123-45-67', passport: 'ав 123456', ipn: '1234567890', address: '  м.  Луцьк, вул. Миру 1 ' });
    assert.deepEqual(ok.errors, {});
    assert.deepEqual(ok.data, { phone: '+380671234567', passport: 'АВ123456', ipn: '1234567890', address: 'м. Луцьк, вул. Миру 1' });
    assert.deepEqual(validateDriverDetails({}).data, { phone: null, passport: null, ipn: null, address: null });
    assert.deepEqual(validateDriverDetails({ passport: '123456789' }).errors, {}, 'ID-картка з 9 цифр');
    for (const bad of ['123456789', '12345678901', '12345a7890', '1234 5678 9', 'abcdefghij']) {
        assert.ok(validateDriverDetails({ ipn: bad }).errors.ipn, 'ІПН ' + bad);
    }
    assert.equal(validateDriverDetails({ ipn: '12 34 56 78 90' }).data.ipn, '1234567890', 'пробіли прибираються');
    assert.ok(validateDriverDetails({ passport: 'A1' }).errors.passport);
    assert.ok(validateDriverDetails({ passport: 'AB12345' }).errors.passport);
    assert.ok(validateDriverDetails({ phone: '12-34' }).errors.phone);
    assert.ok(validateDriverDetails({ address: 'x'.repeat(301) }).errors.address);
    const { ttnErrorText } = await import('../src/lib/ttn.js');
    assert.match(ttnErrorText({ message: 'DRIVER_BAD_IPN' }), /рівно 10 цифр/);
});

test('п.6: міграція деталей водія — окрема таблиця з RLS, читання своєю організацією, запис лише власником, ТТН без нових полів', () => {
    const sql = readRoot('supabase/migrations/20261028095424_kp_driver_details.sql');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.kp_driver_details/);
    assert.match(sql, /ENABLE ROW LEVEL SECURITY;/);
    assert.match(sql, /CREATE POLICY kp_driver_details_select ON public\.kp_driver_details\s+FOR SELECT TO authenticated\s+USING \(org_id = public\.current_org_id\(\)\);/);
    assert.match(sql, /GRANT SELECT ON public\.kp_driver_details TO authenticated;/);
    assert.equal(/GRANT (ALL|INSERT|UPDATE|DELETE)[^;]* ON public\.kp_driver_details TO authenticated/i.test(sql), false, 'прямого запису клієнтам немає');
    assert.match(sql, /v_org uuid := public\.kp_docs_org\('owner'\)/);
    assert.match(sql, /ipn ~ '\^\[0-9\]\{10\}\$'/);
    assert.match(sql, /НЕ застосовувати на прод/);
    // Жодна функція ТТН / довідника водіїв не знає нових полів.
    const ttn = readRoot('supabase/migrations/20261026130623_kp_docs_ttn.sql');
    assert.equal(/kp_driver_details|passport/i.test(ttn), false, 'у міграції ТТН немає нових полів водія');
    const ttnPrint = ['src/lib/ttn-text.js', 'src/lib/pdf-ttn.js', 'src/lib/xlsx-docs.js'].map(read).join('\n');
    assert.equal(/passport|kp_driver_details|\bipn\b/i.test(ttnPrint), false, 'ТТН (PDF / Excel / текст) не виводить нові поля');
    assert.match(read('db/check-db.mjs'), /'driver details RLS: direct ' \+ label \+ ' by ' \+ name \+ ' is refused'/);
});

// ---- 8–10. Спільний реєстр Авто / Причепи / Водії ----
test('п.8–10: пошук водіїв лише за ПІБ, номер — нормалізований, один компонент на всі три розділи', async () => {
    const { driverMatches, DRIVER_FIELDS, VEHICLE_FIELDS, TRAILER_FIELDS } = await import('../src/lib/registry.js');
    assert.equal(driverMatches('Іваненко Петро Олегович', 'іван'), true);
    assert.equal(driverMatches('Іваненко Петро Олегович', 'ПЕТРО  '), true);
    assert.equal(driverMatches('Іваненко Петро Олегович', 'AA1234'), false);
    assert.equal(driverMatches('Іваненко Петро Олегович', ''), true);
    const keys = (spec) => spec.filter((f) => f.key).map((f) => f.key);
    assert.deepEqual(keys(DRIVER_FIELDS), ['full_name', 'license_no', 'phone', 'passport', 'ipn', 'address']);
    assert.ok(keys(VEHICLE_FIELDS).includes('label') && keys(VEHICLE_FIELDS).includes('make_model') && keys(VEHICLE_FIELDS).includes('vehicle_type'));
    for (const k of ['length_m', 'tare_t', 'max_mass_t', 'default_driver_id', 'oscpv_on', 'kasko_on', 'service_on']) assert.ok(keys(VEHICLE_FIELDS).includes(k), k);
    assert.ok(keys(TRAILER_FIELDS).includes('plate') && keys(TRAILER_FIELDS).includes('capacity_t') && keys(TRAILER_FIELDS).includes('volume_m3'));
    assert.ok(keys(VEHICLE_FIELDS).includes('default_trailer_id'), 'поле «Причіп за замовчуванням» у картці авто');
    for (const file of ['fleet', 'drivers']) assert.match(read('src/views/' + file + '.js'), /renderRegistry\(app,/);
    const drivers = read('src/views/drivers.js');
    assert.equal(/validateDriver\(\{ full_name: nameIn|Додати водія'\)\)/.test(drivers), false);
    assert.match(drivers, /match: \(r, q\) => driverMatches\(r\.full_name, q\)/);
    assert.match(read('src/views/fleet.js'), /plateMatches\(r\.plate, q\)/);
    assert.equal(/renderFleet[(]|docs-fleet|kpf-ttn|aria-expanded/.test(read('src/views/fleet.js') + read('src/views/drivers.js')), false, 'згорнутого блоку під таблицею немає');
    const registry = read('src/views/registry.js');
    assert.match(registry, /onclick: open/);
    assert.match(css, /\.kpg-page \.table-wrap \{ padding: 0; \}/);
    assert.match(css, /\.kpg-table td:first-child \{ padding-left: 1rem !important; \}/);
    assert.match(css, /\.kpg-table td:last-child \{ padding-right: 1rem !important; \}/);
});

// ---- Правки після перевірки A–B ----
test('A: між меню й контентом рівно --kp-gap — центрування #main-app (.container) вимкнено, вузькі сторінки без auto-полів', () => {
    assert.match(css, /body\.kp-nav-on\.layout-studio #main-app \{ max-width: none !important; margin-left: 0 !important; margin-right: 0 !important;/);
    assert.match(css, /#kp-crm \.page\.narrow \{ max-width: 47.5rem; margin: 0; \}/);
    assert.equal(/#kp-crm [^{]*\{[^}]*margin: 0 auto/.test(css), false, 'жодного auto-центрування блоків кабінету');
});

test('B: таблиці реєстру — однакові бокові відступи (16px з обох боків, без padding у .table-wrap)', () => {
    assert.match(css, /\.kpg-page \.table-wrap \{ padding: 0; \}/);
});

// ---- Правка E: причепи як окрема сутність ----
test('E: вкладка «Причепи» працює з fleet_trailers, «Деактивувати» вимикає причіп, у картці авто — «Причіп за замовчуванням» з «Відчепити», ТТН обирає причіп', () => {
    const fleet = read('src/views/fleet.js');
    assert.match(fleet, /rpc\('kp_trailers_list'\)/);
    assert.match(fleet, /from\('fleet_trailers'\)\.update\(\{ active \}\)/);
    assert.match(fleet, /default_trailer_id: null/);
    assert.match(fleet, />?'Відчепити'/);
    assert.equal(/trailer_plate/.test(fleet), false, 'причепи більше не читаються з колонок тягача');
    assert.match(fleet, /const \{ trailer_make_model: _skip, \.\.\.payload \} = ttn\.data;/, 'збереження авто не затирає марку причепа');
    const form = read('src/views/docs-ttn-form.js');
    assert.match(form, /rpc\('kp_trailers_list'\)/);
    assert.match(form, /id: 't-trailer'/);
    assert.match(form, /function applyTrailer\(t\)/);
    const sql = readRoot('supabase/migrations/20261028095429_kp_fleet_trailers.sql');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.fleet_trailers/);
    assert.match(sql, /ADD COLUMN IF NOT EXISTS default_trailer_id/);
    assert.match(sql, /Відкат/);
    assert.equal(/DROP COLUMN|DROP TABLE public\.fleet_vehicles/.test(sql.replace(/^--.*$/gm, '')), false, 'міграція нічого не видаляє');
});

// ---- Пункти 2–4 (відступи меню, таблиці, кнопка «Додати») ----
test('2–4: контент не центрується, таблиці реєстру мають 16px з обох боків, кнопка «Додати» не розтягується', () => {
    assert.match(css, /body\.kp-nav-on\.layout-studio #main-app > #kp-crm \{[^}]*max-width: 92.5rem; margin: 0 !important;/);
    assert.match(css, /\.kpg-bar \.btn \{ flex: 0 0 auto; width: auto; min-width: 0; margin: 0; \}/);
    assert.match(css, /\.kpg-bar \.kpf-field \{ width: 16.25rem; flex: 0 0 auto; \}/);
    assert.equal(/\.kpg-bar \.btn \{ margin-left: auto/.test(css), false);
    assert.match(css, /\.kpg-table th:first-child, #kp-crm \.kpg-page \.table-wrap \.kpg-table td:first-child \{ padding-left: 1rem !important; \}/);
    assert.match(css, /\.kpg-table th:last-child, #kp-crm \.kpg-page \.table-wrap \.kpg-table td:last-child \{ padding-right: 1rem !important; \}/);
});
