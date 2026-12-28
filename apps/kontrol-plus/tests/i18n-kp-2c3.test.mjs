import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { kpOpen } from './helpers/kp-app.mjs';
import { snapshot2c3 } from './helpers/kp-2c3-screens.mjs';
import { KP_SCOPE } from '../../../scripts/i18n-kp-scope.mjs';
import { BRAND_UK } from '../../../scripts/i18n-server-check.mjs';
import { STATUS_LABELS, PRIORITY_LABELS, UNIT_KINDS, POINT_KINDS, cargoText, fmtWhen, nextActions, ownFleetErrorText } from '../src/lib/own-fleet.js';
import { fmtMinutes, fmtNum, telematicsErrorText } from '../src/lib/telematics/summary.js';
import { buildFuelRows, buildReportRows, partialImportText } from '../src/lib/telematics/import.js';
import { SOURCE_KINDS } from '../src/lib/telematics/adapter.js';
import { apiNotConnected } from '../src/lib/telematics/agrocontrol-api.js';

const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

const OWN_FLEET = ['lib/own-fleet.js', 'lib/telematics/adapter.js', 'lib/telematics/agrocontrol-api.js', 'lib/telematics/agrocontrol-mock.js', 'lib/telematics/import.js', 'lib/telematics/parse.js',
    'lib/telematics/summary.js', 'lib/telematics/xlsx-read.js', 'views/own-fleet/board.js', 'views/own-fleet/data.js', 'views/own-fleet/index.js', 'views/own-fleet/request-card.js',
    'views/own-fleet/requesters.js', 'views/own-fleet/telematics-import.js', 'views/own-fleet/telematics.js', 'views/own-fleet/units.js'];

test('храповик: список 2c більше не існує, власний парк і телематика — у 2a; legal / internal на місці', () => {
    assert.deepEqual(Object.keys(KP_SCOPE).sort(), ['2a', 'internal', 'legal']);
    for (const f of OWN_FLEET) assert.ok(KP_SCOPE['2a'].includes(f), f);
    assert.deepEqual(KP_SCOPE.internal, ['lib/sa-activity.js', 'lib/superadmin.js', 'views/superadmin/activity.js', 'views/superadmin/index.js']);
});

test('uk (без перекладача): підписи, помилки й формати власного парку та телематики — як раніше', () => {
    assert.deepEqual(Object.values(STATUS_LABELS), ['Нова', 'Прийнята', 'Призначена', 'У рейсі', 'Виконана', 'Скасована']);
    assert.deepEqual(Object.values(PRIORITY_LABELS), ['Звичайний', 'Високий', 'Терміново']);
    assert.deepEqual(Object.values(UNIT_KINDS), ['Агро', 'Елеватор', 'Тваринництво', 'Склад', 'Інше']);
    assert.deepEqual(Object.values(POINT_KINDS), ['Поле', 'Елеватор', 'Склад', 'Ферма', 'Інше']);
    assert.equal(cargoText({ cargo: 'Пшениця', qty_t: 18.5 }), 'Пшениця · 18,5 т');
    assert.equal(fmtWhen('2026-11-04T12:30:00Z'), '04.11 14:30');
    assert.equal(fmtMinutes(185), '3 г 05 хв');
    assert.equal(fmtNum(1234.56).replace(/\s/g, ' '), '1 234,6');
    assert.equal(ownFleetErrorText({ message: 'FLEET_REQUEST_NOT_FOUND' }), 'Заявку не знайдено. Оновіть дошку.');
    assert.equal(telematicsErrorText({ message: 'TELEMATICS_INVALID' }), 'Некоректні дані.');
    assert.equal(SOURCE_KINDS.agrocontrol_mock, 'Агроконтроль (тестові дані)');
    assert.equal(apiNotConnected(), 'API Агроконтролю ще не підключено.');
    assert.equal(partialImportText(3, 10), 'Імпортовано 3 з 10 рядків. Повторний імпорт цього ж файлу безпечний — дублікатів не буде.');
    assert.deepEqual(nextActions({ status: 'new' }, 'owner', 'x').map((a) => a.to + ':' + a.label), ['accepted:Прийняти', 'cancelled:Скасувати']);
});

test('парсер: українські заголовки й значення розбираються незалежно від мови, повідомлення — мовою інтерфейсу', () => {
    const head = { line: 1, cells: ['Дата', 'Держномер', 'Пробіг'] };
    const map = { date: 'Дата', ref: 'Держномер', mileage: 'Пробіг' };
    const built = buildReportRows([head, { line: 2, cells: ['05.11.2026', 'AA1', '10,5'] }, { line: 3, cells: ['x', '', 'a'] }], map);
    assert.deepEqual(built.rows.map((r) => [r.date, r.ref, r.mileage_km]), [['2026-11-05', 'AA1', '10.5']]);
    assert.equal(built.errors[0].line, 3);
    const fuel = buildFuelRows([{ line: 1, cells: ['Дата й час', 'Держномер', 'Літри', 'Тип'] }, { line: 2, cells: ['05.11.2026 08:15', 'AA1', '100', 'Заправка'] }, { line: 3, cells: ['06.11.2026', 'AA1', '5', 'злив'] }],
        { ts: 'Дата й час', ref: 'Держномер', liters: 'Літри', kind: 'Тип' });
    assert.deepEqual(fuel.rows.map((r) => r.kind), ['refuel', 'drain']);
});

// Українські дані користувача й назви колонок файлу (не інтерфейс): лишаються як є.
const FILE_WORDS = /Дата й час|Дата|Держномер|Пробіг, км|Пробіг|Пальне, л|Пальне|Простій|Мотогодини|Літри|Тип|Місце|Заправка|Злив|злив|АЗС Окко|АЗС|Інше|Поле|КА 7777 ВВ|А\/A, В\/B, Е\/E, І\/I, К\/K, М\/M, Н\/H, О\/O, Р\/P, С\/C, Т\/T, Х\/X/g;
const CYR = /[А-Яа-яЇїІіЄєҐґ]/;
// Бренд «Агроконтроль» в en не перекладається: вирізається лише точний токен (як в i18n-server-check).
const noBrand = (l) => l.split(BRAND_UK).join('');
const callsOf = (lines) => lines[lines.indexOf('### calls') + 1];

test('en: власний парк і телематика — англійською; у RPC ідуть ті самі дані, що й в uk; файл з українськими заголовками імпортується так само', { timeout: 600000 }, async (t) => {
    const uk = await kpOpen(fixture, { timezone: 'Europe/Kyiv' });
    const en = await kpOpen(fixture, { lang: 'en', timezone: 'Europe/Kyiv' });
    if (!uk || !en) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const [ukOut, out] = await Promise.all([snapshot2c3(uk), snapshot2c3(en)]);
        assert.deepEqual(Object.keys(out), Object.keys(ukOut));
        for (const [name, lines] of Object.entries(out)) {
            if (name === 'messages') continue;
            // Той самий набір викликів RPC / API / записів (коди, id, числа, українські одиниці), що й в uk.
            assert.equal(callsOf(lines), callsOf(ukOut[name]), 'calls: ' + name);
            const text = lines.filter((l) => !l.startsWith('[[') && !l.startsWith('[]'));
            const left = text.map((l) => noBrand(l.replace(FILE_WORDS, ''))).filter((l) => CYR.test(l));
            assert.deepEqual(left, [], name);
        }
        const has = (name, ...words) => { for (const word of words) assert.ok(out[name].join('\n').includes(word), name + ': ' + word); };
        has('board', 'Own fleet', 'Director', 'Requests', 'Fields and points', 'Telematics', 'Completed (today)', '+ New request', 'Wheat · 25 t', 'Sunflower · 18.5 t', '18/11 09:00', 'Overdue');
        has('boardEmpty', 'No requests');
        has('boardList', 'Desired time', 'Vehicle / driver', 'Cancelled: Not needed');
        has('requesterList', 'Department requester');
        has('requestNewErrors', 'Enter the cargo.');
        has('cardAssignConflict', 'a time overlap: vehicle is already in request No. 5 (18/11 14:00); driver is already in request No. 6 (18/11 10:00)');
        has('cardAssigned', 'AA 1111 AA + trailer AA 9999 XX', 'Open trip sheet', 'Truck and driver assigned', 'Accepted');
        has('requesters', 'Department requesters', 'awaiting reply', 'Change departments');
        has('units', 'Cost center', 'archived', 'Elevator', 'Livestock');
        has('pointNewBadCoords', 'Coordinates are given as a pair');
        has('tmOverview', 'Telematics (Агроконтроль)', 'Агроконтроль (test data)', 'updated 17/11/2026, 10:30', '3 h 05 min', '2 · 140.0 L', 'drains for the period', 'not matched');
        has('tmMapping', '1 day, 1 event', '2 days', 'Unmatched vehicles');
        has('tmImportReports', 'File “report.csv”: 2 rows', 'Column mapping', 'Fuel', 'Engine hours');
        assert.equal(out.tmImportReports.join('\n').includes('Fuel consumption'), false, 'поле «Пальне» — Fuel, не витрата');
        has('tmImportErrors', '“Mileage”: “abc” — not a number', 'Row errors (2)', 'added', 'skipped');
        has('tmImportBadType', 'Only .xlsx and .csv files are supported.');
        has('tmImportRun', 'Import report', 'unmapped');
        has('tmImportPartial', 'Imported 0 of 2 rows');
        // Імпорт українського CSV при англійському інтерфейсі: рядки пішли в RPC (дані ті самі, що в uk, — перевірено вище).
        assert.ok(callsOf(out.tmImportRun).includes('"fn":') || callsOf(out.tmImportRun).includes('tm_import_reports'), 'import RPC');
        assert.ok(callsOf(out.tmImportRun).includes('"ref":"AA1111AA"') && callsOf(out.tmImportRun).includes('"mileage_km":"120.5"'));
        assert.ok(callsOf(out.requestNewSubmit).includes('"p_priority":"normal"') && callsOf(out.requestNewSubmit).includes('fleet_request_create'));
        assert.ok(callsOf(out.cardActError).includes('"p_to":"accepted"'));
        assert.ok(callsOf(out.unitNewErrors) === '[]' || !callsOf(out.unitNewErrors).includes('insert:'));

        const m = (key) => out.messages.find((x) => x.startsWith(key + ': '));
        assert.ok(m('statuses').includes('"in_progress":"On trip"'));
        assert.ok(m('priorities').includes('"urgent":"Urgent"'));
        assert.ok(m('roles').includes('"Department requester"') && m('roles').includes('"Manager"') && m('roles').includes('"Dispatcher"'));
        assert.ok(m('when').includes('"04/11 14:30"'));
        assert.ok(m('tmNumbers').includes('"1,234.6"') && m('tmNumbers').includes('"3 h 05 min"'));
        assert.ok(m('xlsx').includes('larger than 5 MB'));
        for (const key of ['statuses', 'priorities', 'unitKinds', 'pointKinds', 'roles', 'actionsOwner', 'actionsRequester', 'errors', 'errorsNull', 'tmErrors', 'tmNumbers', 'sourceKinds', 'adapterErrors', 'importKinds', 'fields', 'missing', 'partial', 'xlsx', 'readFile']) {
            assert.equal(CYR.test(noBrand(m(key))), false, key + ': ' + m(key));
        }
        // Назви колонок файлу в розібраних рядках — як у файлі; повідомлення про помилки — англійською.
        assert.ok(m('buildReports').includes('"Дата":"05.11.2026"') && m('buildReports').includes('“Date”: “x” — expected dd.mm.yyyy or yyyy-mm-dd'));
        assert.deepEqual(uk.errors, []);
        assert.deepEqual(en.errors, []);
    } finally {
        await uk.close();
        await en.close();
    }
});

test('NOT_CONNECTED: текст формується під час показу за поточною мовою, а не береться з message при throw', () => {
    const error = Object.assign(new Error(apiNotConnected()), { code: 'NOT_CONNECTED' }); // створена українською
    assert.equal(telematicsErrorText(error), 'API Агроконтролю ще не підключено.');
    globalThis.TcI18n = { t: (key, uk) => (key === 'kpa.tm.api_not_connected' ? 'The Агроконтроль API is not connected yet.' : uk) };
    try {
        assert.equal(telematicsErrorText(error), 'The Агроконтроль API is not connected yet.');
    } finally { delete globalThis.TcI18n; }
});
