// Застосунок (PR 1b-3): історія, реєстр, огляд, погодження. Речення з параметрами й plural: український результат ПОСИМВОЛЬНО збігається зі старим складанням,
// англійський очікуваний; таблиці appLabel (trip.*, regstatus.*, regcol.*) мають запис для кожного коду; dev-гвард невідомого коду; експорти лишаються каноном.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { stripAllI18n } from './helpers/i18n-strip.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const runtime = read('assets/i18n/i18n.js');
const enDict = (ns) => { const out = {}; vm.runInNewContext(read('assets/i18n/en/' + ns + '.js'), { TcI18n: { register: (_l, _n, d) => Object.assign(out, d) } }); return out; };

function fnSource(name, src = html) {
    const m = new RegExp('(?:async )?function ' + name + '\\(').exec(src);
    assert.ok(m, name);
    let depth = 0;
    for (let i = src.indexOf('{', src.indexOf(')', m.index)); i < src.length; i++) {
        if (src[i] === '{') depth++;
        if (src[i] === '}' && --depth === 0) return src.slice(m.index, i + 1);
    }
    throw new Error(name);
}
const constSource = (name) => {
    const start = html.indexOf('const ' + name + ' = ');
    assert.ok(start >= 0, name);
    const ends = ['\n    ];', '\n    };'].map((e) => html.indexOf(e, start)).filter((i) => i >= 0);
    return html.slice(start, Math.min(...ends) + 7);
};
function appContext(lang, extra = '') {
    const warns = [];
    const console = { warn: (m) => warns.push(String(m)), error() {}, log() {} };
    const window = { navigator: { languages: [] }, localStorage: { getItem: () => null, setItem() {} }, location: { pathname: '/', hostname: 'trip-control.com' }, console, setTimeout: () => 0 };
    const ctx = vm.createContext({ window, localStorage: window.localStorage, navigator: window.navigator, console, Intl, Date });
    vm.runInContext(runtime, ctx);
    const T = window.TcI18n;
    for (const ns of ['common', 'site', 'app']) T.register('en', ns, enDict(ns));
    T.setLang(lang);
    ctx.TcI18n = T;
    vm.runInContext(['appLocale', 'appNF', 'appNum', 'displayMinus', 'numPlain', 'ovNum', 'ovSigned', 'ovShort', 'ovPct', 'overviewPrevLabel', 'overviewPeriodName', 'overviewDelta',
        'registryFactNote', 'registryCancelText', 'historyEmptyMessage', 'statusLabelUk', 'statusLabel', 'appDaysWord', 'formatHistoryDays', 'formatHistoryNum', 'registryCellValue', 'registryRouteLabel', 'historyRouteLabel',
        'savedAuthorLabel', 'displayRouteName', 'canonRouteName', 'approvalErrorText', 'tripStatusErrorText', 'dbErrorText'].map((n) => { try { return fnSource(n); } catch (e) { return ''; } }).join('\n')
        + "\nvar APP_UK = 'uk-UA'; var appFormatUk = 0; var teamState = { members: [] }; var currentUserId = 'u1'; var REGISTRY_STATUS_LABELS = { accepted: 'Активна', done: 'Виконана', cancelled: 'Скасована' }; var REGISTRY_PAY_LABELS = {};\n"
        + html.slice(html.indexOf('    const APP_LABEL = {'), html.indexOf('    function appDaysWord(')).replace('const APP_LABEL', 'var APP_LABEL').replace('const appLabelWarned', 'var appLabelWarned') + '\n'
        + constSource('TRIP_STATUSES').replace('const TRIP_STATUSES = [', 'var TRIP_STATUSES = [') + extra, ctx);
    ctx.__warns = warns;
    return ctx;
}
const run = (ctx, code) => vm.runInContext(code, ctx);
const labelContext = appContext;

const SIZES = [0, 1, 2, 5, 11, 21, 22, 25, 1.5, 0.5, 12.5];

test('таблиці appLabel: кожен код trip.*, regstatus.*, regcol.* має запис, en відрізняється від uk і без кирилиці', () => {
    const uk = labelContext('uk'), en = labelContext('en');
    const labels = html.slice(html.indexOf('    const APP_LABEL = {'), html.indexOf('    const appLabelWarned'));
    const has = (code) => labels.includes("'" + code + "': () =>");
    const trip = [...constSource('TRIP_STATUSES').matchAll(/\['(\w+)', '([^']+)'\]/g)];
    assert.equal(trip.length, 6);
    for (const [, code, ukText] of trip) {
        assert.ok(has('trip.' + code), 'trip.' + code);
        assert.equal(run(uk, `appLabel('trip.${code}', 'x')`), ukText);
        const enText = run(en, `appLabel('trip.${code}', 'x')`);
        assert.ok(enText && !/[А-Яа-яІіЇїЄєҐґ]/.test(enText) && enText !== ukText, 'en trip.' + code);
    }
    const regStatuses = { accepted: ['Активна', 'Active'], done: ['Виконана', 'Completed'], cancelled: ['Скасована', 'Cancelled'] };
    for (const [code, [ukText, enText]] of Object.entries(regStatuses)) {
        assert.ok(has('regstatus.' + code), 'regstatus.' + code);
        assert.equal(run(uk, `appLabel('regstatus.${code}', 'x')`), ukText);
        assert.equal(run(en, `appLabel('regstatus.${code}', 'x')`), enText);
    }
    // колонки реєстру: ключі з registryColumns() (без КП-колонок договір / рахунок / акт / оплата)
    const columns = fnSource('registryColumns');
    const keys = [...columns.matchAll(/key: '(\w+)', title: '([^']+)'/g)].filter((m) => !['contract', 'invoice', 'act', 'pay'].includes(m[1]));
    assert.equal(keys.length, 11);
    for (const [, key, title] of keys) {
        assert.ok(has('regcol.' + key), 'regcol.' + key);
        assert.equal(run(uk, `appLabel('regcol.${key}', 'x')`), title, 'uk ' + key);
        const enText = run(en, `appLabel('regcol.${key}', 'x')`);
        assert.ok(enText && !/[А-Яа-яІіЇїЄєҐґ]/.test(enText), 'en ' + key);
    }
    assert.ok(has('registry.warning'));
    assert.equal(run(uk, "appLabel('registry.warning', 'x')"), 'Показано перші 5000 записів, звузь період або фільтри');
});

test('appLabel: гвард невідомого коду — один warn лише для не-uk з активним рантаймом й українським дефолтом, без throw', () => {
    const en = labelContext('en');
    assert.equal(run(en, "appLabel('nope.code', 'Невідомий підпис')"), 'Невідомий підпис');
    run(en, "appLabel('nope.code', 'Невідомий підпис')");
    assert.deepEqual(en.__warns, ['[i18n] appLabel: немає коду nope.code']);
    run(en, "appLabel('nope.latin', 'Plain')");
    assert.equal(en.__warns.length, 1, 'без кирилиці в дефолті — тихо');
    const uk = labelContext('uk');
    run(uk, "appLabel('nope.code', 'Невідомий підпис')");
    assert.deepEqual(uk.__warns, [], 'uk — тихо');
});

test('огляд: періоди — окремі речення; uk збігається зі старим складанням, en — очікуваний', () => {
    const OLD_PREV = { week: 'тижня', month: 'місяця', quarter: 'кварталу' };
    const OLD_NAME = { week: 'за тиждень', month: 'за місяць', quarter: 'за квартал' };
    const uk = appContext('uk'), en = appContext('en');
    const EN_PREV = { week: 'vs last week', month: 'vs last month', quarter: 'vs last quarter' };
    const EN_NAME = { week: 'for the week', month: 'for the month', quarter: 'for the quarter' };
    for (const p of ['week', 'month', 'quarter']) {
        assert.equal(run(uk, `overviewPrevLabel('${p}')`), 'до мин. ' + OLD_PREV[p]);
        assert.equal(run(uk, `overviewPeriodName('${p}')`), OLD_NAME[p]);
        assert.equal(run(en, `overviewPrevLabel('${p}')`), EN_PREV[p]);
        assert.equal(run(en, `overviewPeriodName('${p}')`), EN_NAME[p]);
        for (const d of [0, 1, -1, 3, -12]) {
            const sign = d > 0 ? '+' : d < 0 ? '−' : '';
            assert.equal(run(uk, `overviewDelta(${d}, 0, 'count', '${p}').text`), sign + Math.abs(d) + ' до мин. ' + OLD_PREV[p]);
            assert.equal(run(en, `overviewDelta(${d}, 0, 'count', '${p}').text`), sign + Math.abs(d) + ' ' + EN_PREV[p]);
        }
    }
    // «п.п.» і «млн / тис»
    assert.equal(run(uk, "overviewDelta(12.5, 10, 'pct', 'month').text"), '+2,5 п.п.');
    assert.equal(run(en, "overviewDelta(12.5, 10, 'pct', 'month').text"), '+2.5 pp');
    assert.equal(run(uk, 'ovShort(2500000)').replace(/\s/g, ' '), '2,50 млн');
    assert.equal(run(en, 'ovShort(2500000)'), '2.50M');
    assert.equal(run(uk, 'ovShort(25000)').replace(/\s/g, ' '), '25 тис');
    assert.equal(run(en, 'ovShort(25000)').replace(/\s/g, ' '), '25k');
});

test('реєстр: «факт у N з M», «Скасовано: причина» — uk як раніше, en очікуваний; причина не екранується в тексті (екранує виклик)', () => {
    const uk = appContext('uk'), en = appContext('en');
    for (const [fact, count] of [[0, 3], [1, 2], [2, 2], [11, 25]]) {
        const old = count > 0 && fact < count ? 'факт у ' + fact + ' з ' + count + ', решта за планом' : 'за внесеним фактом';
        assert.equal(run(uk, `registryFactNote({ count: ${count}, fact_count: ${fact} })`), old);
        assert.equal(run(en, `registryFactNote({ count: ${count}, fact_count: ${fact} })`), fact < count ? 'actuals in ' + fact + ' of ' + count + ', the rest by plan' : 'based on entered actuals');
    }
    const reasons = ['', 'зламалось <img src=x onerror=alert(1)>', 'x'];
    for (const reason of reasons) {
        const row = JSON.stringify({ cancel_reason: reason });
        assert.equal(run(uk, `registryCancelText(${row})`), 'Скасовано: ' + (reason || 'без причини'));
        assert.equal(run(en, `registryCancelText(${row})`), 'Cancelled: ' + (reason || 'no reason'));
    }
});

test('екран vs експорт: registryCellValue / historyRouteLabel / statusLabelUk / savedAuthorLabel віддають канон без display, переклад лише на екрані', () => {
    const uk = appContext('uk'), en = appContext('en');
    const row = '{ status: "accepted", name: "Заявка", user_id: "u1", route_from: null, route_to: null }';
    for (const ctx of [uk, en]) {
        assert.equal(run(ctx, `registryCellValue(${row}, 'route')`), 'Заявка');
        assert.equal(run(ctx, `registryCellValue(${row}, 'status')`), 'Активна');
        assert.equal(run(ctx, `registryCellValue(${row}, 'user')`), 'Ви');
        assert.equal(run(ctx, `historyRouteLabel({ from: '', to: '', name: 'Рейс' }, true)`), 'Рейс');
        assert.equal(run(ctx, "statusLabelUk('pending')"), 'На погодженні');
    }
    assert.equal(run(uk, `registryCellValue(${row}, 'route', true)`), 'Заявка');
    assert.equal(run(en, `registryCellValue(${row}, 'route', true)`), 'Request');
    assert.equal(run(en, `registryCellValue(${row}, 'status', true)`), 'Active');
    assert.equal(run(en, `historyRouteLabel({ from: '', to: '', name: 'Рейс' })`), 'Trip');
    assert.equal(run(en, `canonRouteName('Trip')`), 'Рейс');
    assert.equal(run(en, `canonRouteName('Request')`), 'Заявка');
    assert.equal(run(en, `savedAuthorLabel('u1')`), 'You');
    assert.equal(run(en, `savedAuthorLabel('u1', true)`), 'Ви');
    assert.equal(run(en, "statusLabel('pending')"), 'Pending approval');
    assert.equal(run(uk, "statusLabel('pending')"), 'На погодженні');
});

test('історія: порожній стан і дні — uk як раніше (на наборі n), en очікуваний', () => {
    const uk = appContext('uk'), en = appContext('en');
    assert.equal(run(uk, 'historyEmptyMessage(0, 0, false)'), 'Немає збережених розрахунків.');
    assert.equal(run(uk, 'historyEmptyMessage(3, 0, true)'), 'У цього учасника ще немає збережених розрахунків.');
    assert.equal(run(uk, 'historyEmptyMessage(3, 0, false)'), 'Нічого не знайдено за фільтром.');
    assert.equal(run(en, 'historyEmptyMessage(3, 0, false)'), 'Nothing found for this filter.');
    const oldDays = (n) => { if (!Number.isFinite(n)) return 'діб'; if (!Number.isInteger(n)) return 'доби'; const a = Math.abs(n), m100 = a % 100, m10 = a % 10; if (m100 >= 11 && m100 <= 14) return 'діб'; if (m10 === 1) return 'доба'; if (m10 >= 2 && m10 <= 4) return 'доби'; return 'діб'; };
    for (const n of SIZES) {
        assert.equal(run(uk, `appDaysWord(${n})`), oldDays(n), 'uk ' + n);
        assert.equal(run(uk, `formatHistoryDays(${n})`).replace(/\s/g, ' '), run(uk, `formatHistoryNum(${n}, 2)`).replace(/\s/g, ' ') + ' ' + oldDays(n));
        assert.equal(run(en, `appDaysWord(${n})`), n === 1 ? 'day' : 'days', 'en ' + n);
    }
});

test('помилки погодження: клієнтська мапа кодів лишається, тексти uk як раніше й en без кирилиці', () => {
    const uk = appContext('uk'), en = appContext('en');
    const codes = {
        OWNER_ONLY: 'Погоджувати чи відхиляти заявки може лише директор.', ACCEPTED_LOCKED: 'Прийняту заявку видалити не можна.', CANCEL_REASON_REQUIRED: 'Вкажіть причину скасування.',
        CANCEL_FORBIDDEN: 'Скасувати заявку може лише директор або логіст із правом приймати заявки.', DONE_LOCKED: 'Виконану заявку скасувати не можна.',
        CANCELLED_FINAL: 'Скасована заявка більше не змінюється.', NOT_EDITABLE: 'Заявка вже на погодженні або прийнята — її не можна змінити. Створіть новий розрахунок.',
        BAD_VARIANT: 'Такого варіанта маршруту в заявці немає. Оновіть сторінку.'
    };
    for (const [code, ukText] of Object.entries(codes)) {
        assert.equal(run(uk, `approvalErrorText({ code: '${code}' })`), ukText, code);
        assert.ok(!/[А-Яа-яІіЇїЄєҐґ]/.test(run(en, `approvalErrorText({ code: '${code}' })`)), 'en ' + code);
    }
    assert.equal(run(uk, 'approvalErrorText({})'), 'Не вдалося виконати дію із заявкою.');
    assert.equal(run(uk, "tripStatusErrorText({ code: '42501' })"), 'Немає прав змінювати статус цього рейсу');
    assert.equal(run(en, "tripStatusErrorText({ httpStatus: 403 })"), 'You do not have permission to change the status of this trip');
});

test('речення з параметрами й plural у коді: українські форми збігаються зі старим складанням (n: 0,1,2,5,11,21,22,25 + дробові)', () => {
    const runtimeCtx = (lang) => {
        const ctx = vm.createContext({ window: {}, localStorage: { getItem: () => null, setItem() {} }, navigator: { languages: [] }, console: { warn() {} }, Intl, Date, location: { pathname: '/' }, setTimeout: () => 0 });
        vm.runInContext(runtime, ctx);
        for (const ns of ['common', 'site', 'app']) ctx.window.TcI18n.register('en', ns, enDict(ns));
        ctx.window.TcI18n.setLang(lang);
        return ctx.window.TcI18n;
    };
    const uk = runtimeCtx('uk'), en = runtimeCtx('en');
    const forms = (s) => ({ one: s, few: s, many: s, other: s });
    for (const n of SIZES) {
        assert.equal(uk.plural('app.export.csv_rows', n, forms('CSV: {n} рядків')), 'CSV: ' + n + ' рядків');
        assert.equal(uk.plural('app.export.excel_rows', n, forms('Excel: {n} рядків')), 'Excel: ' + n + ' рядків');
        assert.equal(uk.plural('app.history.cars_count', n, forms('{n} авто')), n + ' авто');
        assert.equal(uk.plural('app.overview.trips_count', n, forms('{n} рейс(ів)')), n + ' рейс(ів)');
        assert.equal(uk.plural('app.overview.vehicles_count', n, forms('{n} авто')), n + ' авто');
        assert.equal(en.plural('app.export.csv_rows', n, forms('x')), 'CSV: ' + n + (n === 1 ? ' row' : ' rows'));
        assert.equal(en.plural('app.history.cars_count', n, forms('x')), n + (n === 1 ? ' truck' : ' trucks'));
        assert.equal(en.plural('app.overview.trips_count', n, forms('x')), n + (n === 1 ? ' trip' : ' trips'));
    }
    // речення з параметрами
    const t = (l, k, d, p) => l.t(k, d, p);
    assert.equal(t(uk, 'app.approval.delete_text', '{name} буде видалено без можливості відновлення.', { name: 'Київ → Львів' }), 'Київ → Львів буде видалено без можливості відновлення.');
    assert.equal(t(en, 'app.approval.delete_text', 'x', { name: 'Kyiv → Lviv' }), 'Kyiv → Lviv will be deleted permanently.');
    assert.equal(t(uk, 'app.migrate.done', 'Перенесено в хмару: {moved} з {total}.', { moved: 2, total: 5 }), 'Перенесено в хмару: 2 з 5.');
    assert.equal(t(en, 'app.migrate.done', 'x', { moved: 2, total: 5 }), 'Moved to the cloud: 2 of 5.');
    assert.equal(t(uk, 'app.approval.variant_label', 'Варіант {n} · {info}', { n: 2, info: '815 км' }), 'Варіант 2 · 815 км');
    assert.equal(t(en, 'app.approval.variant_label', 'x', { n: 2, info: '815 km' }), 'Option 2 · 815 km');
    assert.equal(t(uk, 'app.approval.km_with_feed', '{km} км + подача {feed} км', { km: 815, feed: 40 }), '815 км + подача 40 км');
    assert.equal(t(en, 'app.approval.km_with_feed', 'x', { km: 815, feed: 40 }), '815 km + positioning 40 km');
    assert.equal(t(uk, 'app.registry.card_totals', 'Виручка {revenue} · Прибуток {profit} · Факт {fact}', { revenue: '1', profit: '2', fact: '3' }), 'Виручка 1 · Прибуток 2 · Факт 3');
    assert.equal(t(en, 'app.registry.card_totals', 'x', { revenue: '1', profit: '2', fact: '3' }), 'Revenue 1 · Profit 2 · Actual 3');
    assert.equal(t(uk, 'app.overview.kicker_company', '{company} · кабінет директора', { company: 'Агросвіт' }), 'Агросвіт · кабінет директора');
    assert.equal(t(en, 'app.overview.kicker_company', 'x', { company: 'Agro' }), "Agro · Director's cabinet");
});

test('експорти: український канон у коді — заголовки, аркуш «Історія», імена файлів, вміст CSV реєстру без перекладу', () => {
    const src = stripAllI18n(html);
    assert.ok(src.includes("return ['Дата', 'Автор', 'Маршрут', 'Звідки', 'Куди', 'Клієнт', 'Причіп', 'Км', 'Авто', 'Тонаж', 'Діб', 'Ставка', 'Валюта', 'Дохід, грн', 'Прибуток, грн', 'Факт, грн', 'грн/км маршруту', 'Статус'];"));
    assert.ok(src.includes("wb.addWorksheet('Історія')"));
    assert.ok(src.includes("return 'TripControl_історія' + period"));
    assert.ok(src.includes("'TripControl_реєстр' + period + '.csv'"));
    const registryCsv = fnSource('registryCsv', src);
    assert.ok(/headers\.push\('Факт внесено'\)/.test(registryCsv) && /'ні' : 'так'/.test(registryCsv) && /\['Причина скасування'\]/.test(registryCsv));
    // у функціях експорту немає викликів t / plural / appLabel / displayRouteName: вміст файлу не залежить від мови інтерфейсу
    for (const name of ['historyExportHeaders', 'historyExportValues', 'historyCsv', 'historyExportName', 'registryCsv', 'registryColumns', 'registryCellValue']) {
        const body = fnSource(name);
        const calls = (body.match(/TcI18n\.t\(|TcI18n\.tHtml\(|TcI18n\.plural\(|appLabel\(|displayRouteName\(|appDaysWord\(|appNF\(|appNum\(|appDate\(/g) || []);
        // registryCellValue: лише гілка display (екран) використовує appLabel / displayRouteName
        if (name === 'registryCellValue') assert.ok(calls.every((c) => c === 'appLabel('), name);
        else assert.deepEqual(calls, [], name);
    }
    assert.ok(!/displayRouteName\(/.test(fnSource('historyExportRecords')));
    assert.ok(/statusLabelUk\(fields\.status\)/.test(fnSource('historyExportRecords')));
});

test('сигнали розмітки: статичні billing-note / billing-autorenew-text мають data-i18n з тими самими ключами, що JS', () => {
    assert.match(html, /id="billing-note" data-i18n="app\.billing\.apple_pay_google_pay_are_2"/);
    assert.match(html, /id="billing-autorenew-text" data-i18n="app\.billing\.renew_automatically_short"/);
    const en = enDict('app');
    assert.ok(en['app.billing.renew_automatically_short'] && en['app.billing.apple_pay_google_pay_are_2']);
});
