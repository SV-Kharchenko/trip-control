// PR 1b-2: кабінет, команда, автопарк, білінг, сповіщення, тижневий звіт. Ключі й дефолти, таблиці полів, значення БД, слово «доба», tHtml, KP.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import vm from 'node:vm';
import { check } from '../scripts/i18n-check.mjs';
import { stripAllI18n, UK_DAYS_LABEL_SRC } from './helpers/i18n-strip.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const plain = stripAllI18n(html);
const runtime = read('assets/i18n/i18n.js');
const enDict = (ns) => { const out = {}; vm.runInNewContext(read('assets/i18n/en/' + ns + '.js'), { TcI18n: { register: (_l, _n, d) => Object.assign(out, d) } }); return out; };
const AREAS = ['cabinet', 'costs', 'fleet', 'team', 'billing', 'notes', 'report'];

function fnSource(name, source = html) {
    const start = source.indexOf('function ' + name + '(');
    assert.ok(start >= 0, name);
    let depth = 0;
    for (let i = source.indexOf('{', start); i < source.length; i++) {
        if (source[i] === '{') depth++;
        if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
    }
    throw new Error(name);
}
function appContext(lang) {
    const window = { navigator: { languages: [] }, localStorage: { getItem: () => null, setItem() {} }, location: { pathname: '/', hostname: 'trip-control.com' }, console, setTimeout: () => 0 };
    const ctx = vm.createContext({ window, localStorage: window.localStorage, navigator: window.navigator, console, Intl, Date });
    vm.runInContext(runtime, ctx);
    for (const ns of ['common', 'site', 'app']) window.TcI18n.register('en', ns, enDict(ns));
    window.TcI18n.setLang(lang);
    ctx.TcI18n = window.TcI18n;
    return ctx;
}

test('ключі app.cabinet|costs|fleet|team|billing|notes|report.*: є у словнику, формат, ≤ 56 символів, без кирилиці в en; i18n:check чистий', () => {
    const app = enDict('app');
    for (const area of AREAS) assert.ok(Object.keys(app).filter((k) => k.startsWith('app.' + area + '.')).length >= 5, 'область ' + area);
    const bad = Object.keys(app).filter((k) => !/^app\.[a-z0-9_]+(\.[A-Za-z0-9_]+)+$/.test(k) || k.length > 56);
    assert.deepEqual(bad, []);
    const cyr = Object.entries(app).filter(([, v]) => /[А-Яа-яІіЇїЄєҐґ]/.test(JSON.stringify(v)));
    assert.deepEqual(cyr, []);
    assert.deepEqual(check().errors, []);
});

test('українські дефолти кабінету, білінгу, команди й автопарку лишились дослівно (Контроль+ без рантайму бачить той самий текст)', () => {
    const must = [
        'Налаштування компанії', 'Режим роботи', 'Тижневий звіт', 'Витратна частина', 'Окремі логіни без спільного пароля', 'Запросити логіста',
        'Авто ще немає. Додай номер, якщо хочеш стежити за документами.', 'Оплату зараховано. Доступ діє до', 'Автопродовження скасовано.',
        'Введіть назву компанії.', '✅ Збережено.', 'Сповіщень поки немає.', 'Усі учасники', 'Права збережено', 'Таке авто вже є.',
        'Скасувати автопродовження?\\n\\nНаступних списань не буде. Доступ діє до кінця оплаченого періоду.'
    ];
    for (const text of must) assert.ok(plain.includes(text), text);
    // Для Контроль+ (рантайм неактивний) t() повертає дефолт, а appLabel — український підпис із таблиці.
    const kp = vm.createContext({ window: { TcI18n: undefined } });
    kp.TcI18n = { t: (k, d, p) => String(d).replace(/\{(\w+)\}/g, (a, n) => (p && p[n] != null ? p[n] : a)), tHtml: (k, d) => d, plural: () => '' };
    vm.runInContext(html.slice(html.indexOf('    const APP_LABEL = {'), html.indexOf('    function missingLabel(pair)')), kp);
    assert.equal(vm.runInContext("appLabel('coCountry', 'x')", kp), 'Країна');
    assert.equal(vm.runInContext("appLabel('oscpv_on', 'x')", kp), 'ОСЦПВ');
    assert.equal(vm.runInContext("appLabel('невідомий', 'Дефолт')", kp), 'Дефолт');
});

test('значення option / ID / ключі БД не змінились: безготівковий, фоп, готівка, solo, team, month, year, колонки автопарку, ключі профілю й витрат', () => {
    for (const v of ['безготівковий', 'фоп', 'готівка']) assert.ok(html.includes('<option value="' + v + '">'), v);
    assert.match(html, /<option value="solo">[^]*<option value="team">/);
    assert.match(html, /const BILLING_PLAN_LABEL = \{ month: '1 місяць', year: '1 рік' \};/);
    assert.match(html, /name="billing-plan" value="month"/);
    assert.match(html, /name="billing-plan" value="year"/);
    assert.ok(html.includes("const FLEET_DOC_COLUMNS = 'id, label, oscpv_on, kasko_on, green_card_on, inspection_on, tachograph_on, service_on';"));
    assert.ok(html.includes("const FLEET_TTN_COLUMNS = 'vehicle_type, trailer_make_model, length_m, width_m, height_m, tare_t, max_mass_t';"));
    for (const key of ['coCountry', 'coEdrpou', 'coOwnership', 'coCity', 'coAddress', 'coZip', 'coTimezone', 'coPhone', 'coWebsite', 'coReportEmail']) assert.ok(html.includes("{ key: '" + key + "', col: '"), key);
    for (const pair of ["['tov', 'ТОВ']", "['fop', 'ФОП']", "['Europe/Kyiv', 'Київ']"]) assert.ok(html.includes(pair), pair);
});

test('кожен ключ таблиць-налаштувань має підпис у APP_LABEL: поля профілю, секції витрат, групи витрат, документи, ТТН, права, статуси, плани', () => {
    const labels = html.slice(html.indexOf('    const APP_LABEL = {'), html.indexOf('    function appLabel('));
    const has = (code) => labels.includes("'" + code + "': () =>");
    const block = (a, b) => html.slice(html.indexOf(a), html.indexOf(b, html.indexOf(a)));
    for (const m of block('    const COMPANY_PROFILE_FIELDS = [', '    function profileValue(').matchAll(/key: '(\w+)'/g)) assert.ok(has(m[1]), m[1]);
    for (const m of block('    const CAB_SECTIONS = [', '    // Ці параметри вводяться').matchAll(/key: '(\w+)'/g)) assert.ok(has(m[1]), m[1]);
    for (const m of block('    const FLEET_DOCS = [', '    const FLEET_DOC_COLUMNS').matchAll(/\['(\w+_on)'/g)) assert.ok(has(m[1]), m[1]);
    for (const m of block('    const FLEET_TTN_TEXT', '    function kyivTodayYmd(').matchAll(/\['([a-z_]+)', '/g)) assert.ok(has(m[1]), m[1]);
    for (const m of block('    const MEMBER_PERMISSION_LABELS = [', '    async function setMemberPermission(').matchAll(/\['(\w+)', '/g)) assert.ok(has('perm.' + m[1]), m[1]);
    for (const code of ['invite.sent', 'invite.accepted', 'invite.declined', 'invite.expired', 'plan.month', 'plan.year', 'every.month', 'every.year', 'status.success', 'status.refunded', 'group.Водій', 'group.Пальне', 'note.builtin']) assert.ok(has(code), code);
});

test('слово «доба» і «залишилось N днів»: українські форми збігаються зі старими ukDaysLabel / billingDaysText, en — day / days', () => {
    const uk = appContext('uk'), en = appContext('en');
    const src = fnSource('appDaysWord') + '\n' + fnSource('billingDaysText') + '\n' + UK_DAYS_LABEL_SRC;
    vm.runInContext(src, uk);
    vm.runInContext(src, en);
    const oldBilling = (n) => {
        const mod10 = n % 10, mod100 = n % 100;
        if (mod10 === 1 && mod100 !== 11) return 'залишився ' + n + ' день';
        if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'залишилось ' + n + ' дні';
        return 'залишилось ' + n + ' днів';
    };
    for (const n of [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 21, 22, 25, 31, 101, 111]) {
        assert.equal(vm.runInContext('appDaysWord(' + n + ')', uk), vm.runInContext('ukDaysLabel(' + n + ')', uk), 'доба ' + n);
        assert.equal(vm.runInContext('billingDaysText(' + n + ')', uk), oldBilling(n), 'залишилось ' + n);
    }
    for (const n of [0.5, 1.5, 2.5, 'x']) assert.equal(vm.runInContext('appDaysWord(' + JSON.stringify(n) + ')', uk), vm.runInContext('ukDaysLabel(' + JSON.stringify(n) + ')', uk), 'дробове ' + n);
    assert.equal(vm.runInContext('appDaysWord(1)', en), 'day');
    assert.equal(vm.runInContext('appDaysWord(5)', en), 'days');
    assert.equal(vm.runInContext('billingDaysText(1)', en), '1 day left');
    assert.equal(vm.runInContext('billingDaysText(12)', en), '12 days left');
});

test('fleetDocNote, fleetCardStatus, inviteTimeLeft: українські рядки без змін, англійською речення збирається з параметрів', () => {
    const uk = appContext('uk'), en = appContext('en');
    const src = ['fleetDocNote', 'fleetCardStatus', 'appDaysWord'].map((n) => fnSource(n)).join('\n') +
        "\nfunction fleetDocState(e, t, w) { return e === '' ? 'empty' : (fleetDaysLeft(e, t) < 0 ? 'overdue' : (fleetDaysLeft(e, t) <= w ? 'soon' : 'ok')); }\nfunction fleetDaysLeft(e, t) { return Number(e); }";
    for (const ctx of [uk, en]) vm.runInContext(src, ctx);
    assert.equal(vm.runInContext("fleetDocNote('-3', 0, 30)", uk), 'прострочено на 3 доби');
    assert.equal(vm.runInContext("fleetDocNote('5', 0, 30)", uk), 'лишилось 5 діб');
    assert.equal(vm.runInContext("fleetDocNote('21', 0, 5)", uk), 'ще 21 доба');
    assert.equal(vm.runInContext("fleetDocNote('-3', 0, 30)", en), 'overdue by 3 days');
    assert.equal(vm.runInContext("fleetDocNote('1', 0, 30)", en), 'due in 1 day');
    assert.equal(vm.runInContext("fleetCardStatus(2, 0).text", uk), '⚠ 2 прострочено');
    assert.equal(vm.runInContext("fleetCardStatus(2, 0).text", en), '⚠ 2 overdue');
    assert.equal(vm.runInContext("fleetCardStatus(0, 3).text", en), 'soon: 3');
});

test('NOTE_KIND_TEXT: українські тексти сповіщень збігаються зі старими, англійською — цілі речення', () => {
    const uk = appContext('uk'), en = appContext('en');
    const block = html.slice(html.indexOf('    const NOTE_KIND_TEXT = {'), html.indexOf('    function noteHref('));
    const stubs = "var isAndroidApp = () => false; var contractBilling = () => false; var billingDaysText = (n) => TcI18n.plural('app.billing.days_left', n, { one: 'залишився {n} день', few: 'залишилось {n} дні', many: 'залишилось {n} днів', other: 'залишилось {n} днів' });\n";
    for (const ctx of [uk, en]) vm.runInContext(stubs + block, ctx);
    const run = (ctx, kind, note) => vm.runInContext('NOTE_KIND_TEXT.' + kind + '(' + JSON.stringify(note) + ')', ctx);
    const decided = { meta: { decision: 'rejected', registry_no: '12', name: 'Умань', reason: 'Дорого' } };
    assert.equal(run(uk, 'approval_decided', decided), 'Заявку відхилено № 12: «Умань». Причина: Дорого');
    assert.equal(run(en, 'approval_decided', decided), 'Request rejected #12: “Умань”. Reason: Дорого');
    assert.equal(run(uk, 'approval_decided', { meta: { decision: 'approved' } }), 'Заявку прийнято');
    assert.equal(run(uk, 'trial_day5', { meta: { days_left: 2 } }), 'Тріал: залишилось 2 дні. Оплатіть тариф, щоб не втратити можливість створювати розрахунки й документи.');
    assert.equal(run(en, 'trial_day5', { meta: { days_left: 1 } }), 'Trial: 1 day left. Pay for a plan so you do not lose the ability to create calculations and documents.');
    assert.equal(run(uk, 'approval_pending', { meta: { name: 'А' } }), 'Заявка чекає погодження: «А»');
    assert.equal(run(uk, 'doc_emailed', { meta: { doc_kind: 'contract', to: 'a@b.c', count: 3 } }), 'Договір надіслано на пошту: a@b.c (3 докум.)');
    assert.equal(run(uk, 'signature_used', { meta: { doc_kind: 'ttn', number: '5', prefix: 'T-' } }), 'Використано підпис і печатку: ТТН T-5');
    assert.equal(run(en, 'signature_used', { meta: { method: 'kep', doc_kind: 'contract', number: '7' } }), 'Contract signed with a qualified e-signature: contract 7');
});

test('tHtml: параметр <img onerror> екранується й не стає тегом; у заглушці index.html (без рантайму) теж', () => {
    const ctx = appContext('en');
    const evil = '<img src=x onerror=alert(1)>';
    const out = vm.runInContext('TcI18n.tHtml("app.team.role_for", "Роль {email}", { email: ' + JSON.stringify(evil) + ' })', ctx);
    assert.equal(/<img/.test(out), false, out);
    assert.match(out, /&lt;img/);
    const stubStart = html.indexOf('window.TcI18n = window.TcI18n || {');
    const stub = html.slice(stubStart, html.indexOf('\n        };', stubStart) + 12);
    const sandbox = vm.createContext({ window: {} });
    vm.runInContext(stub, sandbox);
    const s = vm.runInContext('window.TcI18n.tHtml("k", "Роль {email}", { email: ' + JSON.stringify(evil + '"\'') + ' })', sandbox);
    assert.equal(/<img/.test(s), false, s);
    assert.match(s, /^Роль &lt;img src=x onerror=alert\(1\)&gt;&quot;&#39;$/);
    assert.equal(vm.runInContext('window.TcI18n.plural("k", 2, { one: "{n} доба", few: "{n} доби", many: "{n} діб", other: "{n} доби" })', sandbox), '2 доби');
});

test('чужі дані в innerHTML команди, автопарку, сповіщень: лише teamEsc або tHtml, не голий t() із параметрами', () => {
    for (const name of ['renderTeamPanel', 'renderFleetDocs', 'renderNotifications']) {
        const body = fnSource(name);
        const calls = [...body.matchAll(/TcI18n\.t\('[\w.]+', '[^']*', \{[^}]*(email|name|label|make|plate)[^}]*\}/g)];
        assert.deepEqual(calls.map((m) => m[0]), [], name + ': t() із чужими даними');
    }
    assert.match(fnSource('renderTeamPanel'), /TcI18n\.tHtml\('app\.team\.role_for'/);
    assert.match(fnSource('renderTeamPanel'), /TcI18n\.tHtml\('app\.team\.permissions_for'/);
    assert.match(fnSource('renderTeamPanel'), /TcI18n\.tHtml\('app\.team\.invite_link_for'/);
});

test('рантайм зі збірки Контроль+ (data-app="kp"): той самий, плюс словник kp; без словників — український дефолт', () => {
    const scripts = [];
    const doc = { documentElement: { getAttribute: (n) => (n === 'data-app' ? 'kp' : null), setAttribute() {}, lang: 'uk', classList: { add() {}, remove() {} } }, addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], readyState: 'loading', getElementById: () => null, createElement: () => ({}), head: { appendChild: (el) => { if (el.src) scripts.push(el.src.replace(/\?.*$/, '')); } } };
    const window = { navigator: { languages: ['en'] }, localStorage: { getItem: () => 'en', setItem() {} }, location: { pathname: '/', hostname: 'app.trip-control.com' }, console, setTimeout: () => 0, document: doc };
    const ctx = vm.createContext({ window, localStorage: window.localStorage, navigator: window.navigator, console, Intl, Date, document: doc });
    vm.runInContext(runtime, ctx);
    assert.deepEqual(scripts, ['common', 'site', 'app', 'kp'].map((ns) => '/assets/i18n/en/' + ns + '.js'));
    assert.equal(window.TcI18n.t('app.cabinet.company_settings', 'Налаштування компанії'), 'Налаштування компанії');
    assert.equal(window.TcI18n.plural('app.units.days', 2, { one: 'доба', few: 'доби', many: 'діб', other: 'доби' }), 'доби');
});

test('i18n-версія піднята: I18N_VERSION і ?v= для i18n.js у всіх 16 підключеннях (10 + 3 статичні en + 3 статичні ru), старого значення ніде немає', () => {
    assert.match(runtime, /var I18N_VERSION = '2027-01-02'/);
    const files = execFileSync('git', ['ls-files', '*.html'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' }).split('\n').filter((f) => f && !f.startsWith('apps/'));
    let n = 0;
    for (const f of files) {
        const text = read(f);
        assert.equal(/i18n\/i18n\.js\?v=2026-12-(1[0-9]|2[012]|31)/.test(text), false, f + ': старе значення');
        if (text.includes('i18n/i18n.js?v=2027-01-02')) n++;
    }
    assert.equal(n, 16);
});

test('appLabel: кожен літеральний код має ключ у APP_LABEL; динамічні unit.*, status.*, trailer.*, every.*, plan.* покриті всіма кодами з таблиць', () => {
    const labels = html.slice(html.indexOf('    const APP_LABEL = {'), html.indexOf('    function appLabel('));
    const has = (code) => labels.includes("'" + code + "': () =>");
    const literal = [...html.matchAll(/appLabel\('([^']+)'/g)].map((m) => m[1]).filter((c) => !c.endsWith('.'));
    assert.ok(literal.length >= 2);
    for (const code of literal) assert.ok(has(code), 'літеральний код ' + code);
    const block = (a, b) => html.slice(html.indexOf(a), html.indexOf(b, html.indexOf(a)));
    // одиниці з COST_GROUPS, CAB_SECTIONS, COMPANY_PROFILE_FIELDS, FLEET_TTN_NUMS
    const unitSrc = block('    const CAB_SECTIONS = [', '    // Ці параметри вводяться') + block('    const COST_GROUPS = [', '    const COST_SHOW_IF');
    const units = new Set([...unitSrc.matchAll(/unit: '([^']+)'/g)].map((m) => m[1]).concat([...unitSrc.matchAll(/'(грн\/рік)'/g)].map((m) => m[1])));
    assert.ok(units.size >= 6);
    for (const u of units) assert.ok(has('unit.' + u), 'unit.' + u);
    for (const m of block('    const BILLING_STATUS_LABEL = {', '    // Контроль+ (збірка').matchAll(/(\w+): '/g)) assert.ok(has('status.' + m[1]), 'status.' + m[1]);
    const types = html.match(/const FLEET_TRAILER_TYPES = \[([^\]]+)\]/)[1].match(/'([^']+)'/g).map((x) => x.slice(1, -1));
    for (const tp of types) assert.ok(has('trailer.' + tp), 'trailer.' + tp);
    for (const m of block('    const BILLING_PLAN_EVERY = {', '    const BILLING_PROVIDER_LABEL').matchAll(/(\w+): '/g)) assert.ok(has('every.' + m[1]) && has('plan.' + m[1]), m[1]);
});

test('trialMapsNote: одне речення з plural, форми як у старого trialRoutesWord; trialRoutesWord, TRIAL_MAPS_LIMIT_TEXT прибрані', () => {
    assert.equal(html.includes('trialRoutesWord'), false);
    assert.equal(html.includes('TRIAL_MAPS_LIMIT_TEXT'), false);
    const en = appContext('en');
    const fn = fnSource('trialMapsNote');
    const mk = (ctx) => { vm.runInContext("var __el = { hidden: true, textContent: '' }; var document = { getElementById: () => __el };\n" + fn, ctx); };
    const uk = appContext('uk');
    mk(uk); mk(en);
    const text = (ctx, n) => vm.runInContext('trialMapsNote({ left: ' + n + ' }); __el.textContent', ctx);
    assert.equal(text(uk, 1), 'Залишився 1 маршрут Google сьогодні');
    assert.equal(text(uk, 3), 'Залишилось 3 маршрути Google сьогодні');
    assert.equal(text(uk, 5), 'Залишилось 5 маршрутів Google сьогодні');
    assert.equal(text(uk, 11), 'Залишилось 11 маршрутів Google сьогодні');
    assert.equal(text(en, 1), '1 Google route left today');
    assert.equal(text(en, 5), '5 Google routes left today');
});
