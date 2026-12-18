// Серверна локалізація (PR 1c): мова запиту, локалізація помилок, українське вербатим, словник en, клієнтський X-TC-Lang.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { checkServer } from '../scripts/i18n-server-check.mjs';

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';

const ROOT = new URL('..', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8').replace(/\r\n/g, '\n');
const golden = JSON.parse(read('tests/fixtures/i18n-server-uk-golden.json'));
const { requestLang, normLang, serverT, serverPlural, localizeError, localizeBody, localizeResponse, formatKyivDate, formatMoney } = await import('../lib/i18n-server.js');
const { default: EN } = await import('../lib/i18n/en.js');
const { UK_BODIES, UK_FIELDS } = await import('../lib/i18n/uk-bodies.js');
const { HttpError } = await import('../lib/http-error.js');
const { createTeamHandler, HttpError: TeamHttpError } = await import('../api/team.js');
const { HttpError: BillingHttpError } = await import('../lib/billing/service.js');

test('requestLang: заголовок > user_metadata > uk; регістр ігнорується; невалідне → наступний рівень; план не впливає', () => {
    const req = (lang) => ({ headers: lang === undefined ? {} : { 'x-tc-lang': lang } });
    assert.equal(requestLang(req('en')), 'en');
    assert.equal(requestLang(req(' EN ')), 'en');
    assert.equal(requestLang(req('uk'), { user_metadata: { lang: 'en' } }), 'uk', 'заголовок сильніший за metadata');
    assert.equal(requestLang(req(), { user_metadata: { lang: 'en' } }), 'en');
    assert.equal(requestLang(req('ru'), { user_metadata: { lang: 'en' } }), 'ru', 'ru — відома серверу мова (відповідь без словника все одно українська, див. нижче)');
    assert.equal(requestLang(req('pl'), { user_metadata: { lang: 'en' } }), 'en', 'невідома мова ігнорується, береться metadata');
    assert.equal(requestLang(req('pl'), { user_metadata: { lang: 'pl' } }), 'uk');
    assert.equal(requestLang(req('x'.repeat(500))), 'uk');
    assert.equal(requestLang(req('<script>')), 'uk');
    assert.equal(requestLang(req()), 'uk');
    assert.equal(requestLang(null), 'uk');
    assert.equal(requestLang(req('en'), { user_metadata: { lang: 'en' } }, { plan: 'control_plus' }), 'en', 'Контроль+ — та сама мова запиту, що й у trip-control');
    assert.equal(requestLang({ headers: { get: (n) => (n === 'x-tc-lang' ? 'en' : null) } }), 'en', 'Headers-подібний об’єкт');
    assert.equal(normLang('EN'), 'en');
    assert.equal(normLang('ru'), 'ru');
    assert.equal(normLang('pl'), '');
});

test('словник en: кожен серверний ключ використано, є переклад, без кирилиці й HTML, плейсхолдери збігаються', async () => {
    const result = await checkServer(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
    assert.deepEqual(result.errors, []);
    assert.ok(result.count >= 150, 'серверних ключів: ' + result.count);
    for (const [key, value] of Object.entries(EN)) {
        const texts = typeof value === 'string' ? [value] : Object.values(value);
        for (const text of texts) assert.equal(/[А-Яа-яІіЇїЄєҐґыэъё]/.test(text), false, key);
        assert.equal(/^srv\.(err|mail|field)\./.test(key), true, key);
    }
});

test('українське вербатим: усі українські рядкові літерали api/ і lib/ з main (золотий знімок) лишились у коді без змін', () => {
    let total = 0;
    // Листи (invite, billing/mail, weekly-report) зібрані з фрагментів по-новому: їхній вихід доводить байтовий золотий знімок у i18n-server-mail.test.mjs
    const MAIL_FILES = ['lib/invite-mail.js', 'lib/billing/mail.js', 'lib/weekly-report.js'];
    for (const [file, strings] of Object.entries(golden.strings)) {
        if (MAIL_FILES.includes(file)) continue;
        const src = read(file);
        for (const text of strings) {
            total += 1;
            assert.ok(src.includes(text.trim()), file + ': зник або змінився український текст: ' + text.slice(0, 80));
        }
    }
    assert.ok(total > 380, 'перевірено рядків: ' + total);
    // тексти відповідей без HttpError, що шукаються за ключем, збігаються з літералами в коді
    const all = Object.values(golden.strings).flat();
    for (const [key, text] of Object.entries(UK_BODIES)) assert.ok(all.includes(text), key + ': текст не збігається з жодним літералом коду');
    for (const [key, text] of Object.entries(UK_FIELDS)) assert.ok(all.includes(text), 'srv.field.' + key + ': ' + text);
});

test('serverT / serverPlural / дата / гроші: uk вербатим, en за словником, невідомий ключ → український дефолт', () => {
    assert.equal(serverT('uk', 'srv.err.auth.required', 'Необхідна авторизація.'), 'Необхідна авторизація.');
    assert.equal(serverT('en', 'srv.err.auth.required', 'Необхідна авторизація.'), 'Authorization is required.');
    assert.equal(serverT('en', 'srv.err.nope', 'Ось {name}', { name: 'Х' }), 'Ось Х');
    assert.equal(serverT('en', 'srv.err.team.seats_taken', 'Уже зайнято {used} з {limit} логістів.', { used: 3, limit: 3 }), '3 of 3 dispatcher seats are already taken.');
    assert.equal(serverT('uk', 'srv.err.team.seats_taken', 'Уже зайнято {used} з {limit} логістів.', { used: 3, limit: 3 }), 'Уже зайнято 3 з 3 логістів.');
    const forms = { one: '{n} доба', few: '{n} доби', many: '{n} діб', other: '{n} доби' };
    EN['srv.mail.test.days'] = { one: '{n} day', other: '{n} days' };
    try {
        for (const [n, uk] of [[1, '1 доба'], [2, '2 доби'], [5, '5 діб'], [11, '11 діб'], [21, '21 доба'], [22, '22 доби'], [25, '25 діб']]) assert.equal(serverPlural('uk', 'srv.mail.test.days', n, forms), uk);
        assert.equal(serverPlural('en', 'srv.mail.test.days', 1, forms), '1 day');
        assert.equal(serverPlural('en', 'srv.mail.test.days', 5, forms), '5 days');
    } finally { delete EN['srv.mail.test.days']; }
    const d = '2026-12-20T10:00:00Z';
    assert.equal(formatKyivDate('uk', d), '20.12.2026');
    assert.equal(formatKyivDate('en', d), '20/12/2026');
    assert.equal(formatKyivDate('uk', 'bad'), '');
    assert.equal(formatMoney('uk', 6687), '6 687 грн');
    assert.equal(formatMoney('en', 6687), '6687 UAH');
    assert.equal(formatMoney('en', NaN), '—');
});

test('HttpError: спільний клас (re-export із team і billing), message вербатим, localizeError за мовою; без ключа — зворотний пошук за текстом', () => {
    assert.equal(TeamHttpError, HttpError);
    assert.equal(BillingHttpError, HttpError);
    const e = new HttpError(409, 'MEMBER_LIMIT', 'Уже зайнято 3 з 3 логістів.', { key: 'srv.err.team.seats_taken', params: { used: 3, limit: 3 } });
    assert.equal(e.message, 'Уже зайнято 3 з 3 логістів.');
    assert.equal(localizeError('uk', e), 'Уже зайнято 3 з 3 логістів.');
    assert.equal(localizeError('en', e), '3 of 3 dispatcher seats are already taken.');
    assert.equal(localizeError('en', new HttpError(403, 'X', 'Виконану заявку скасувати не можна.')), 'A completed request cannot be cancelled.');
    assert.equal(localizeError('en', new HttpError(403, 'X', 'Щось невідоме.')), 'Щось невідоме.');
});

test('localizeBody / localizeResponse: форма { code, error, fields, errors } незмінна, лише en змінює текст', () => {
    const body = { code: 'MISSING_FIELDS', error: 'Заповніть: Відстань, Обсяг', fields: ['dist', 'volume'] };
    assert.deepEqual(localizeBody('uk', body), body);
    assert.deepEqual(localizeBody('en', body), { code: 'MISSING_FIELDS', error: 'Fill in: Distance, Volume', fields: ['dist', 'volume'] });
    assert.equal(localizeBody('en', { code: 'BAD_FACT', error: 'Перевірте: Пробіг з вантажем', fields: ['loadedKm'] }).error, 'Check: Loaded distance');
    assert.equal(localizeBody('en', { error: 'Забагато точок маршруту. Максимум 400.' }).error, 'Too many route points. Maximum 400.');
    assert.equal(localizeBody('en', { error: 'Ліміт демо-режиму вичерпано: 3 розрахунків на добу. Спробуйте завтра або отримайте повний доступ.', used: 3 }).used, 3);
    assert.equal(localizeBody('en', { error: 'Ліміт демо-режиму вичерпано: 3 розрахунків на добу. Спробуйте завтра або отримайте повний доступ.' }).error, 'Demo limit reached: 3 calculations per day. Try again tomorrow or get full access.');
    assert.deepEqual(localizeBody('en', { code: 'VALIDATION', error: 'Перевірте поля форми.', errors: { name: 'Вкажіть імʼя.', phone: 'Вкажіть коректний телефон.' } }),
        { code: 'VALIDATION', error: 'Check the form fields.', errors: { name: 'Enter your name.', phone: 'Enter a valid phone number.' } });
    assert.equal(localizeBody('en', { error: 'Невідомий текст' }).error, 'Невідомий текст');
    const sent = [];
    const res = { status() { return this; }, json(b) { sent.push(b); return this; } };
    let lang = 'uk';
    localizeResponse(res, () => lang);
    res.status(401).json({ error: 'Недійсний токен.' });
    lang = 'en';
    res.status(401).json({ error: 'Недійсний токен.' });
    assert.deepEqual(sent, [{ error: 'Недійсний токен.' }, { error: 'Invalid token.' }]);
});

test('API: team відповідає мовою запиту (X-TC-Lang): без заголовка — українською, en і ru — своїми словниками; коди незмінні', async () => {
    const handler = createTeamHandler({ supabase: { auth: {} }, env: {}, fetch: async () => ({}) });
    const call = async (headers) => {
        const out = {};
        const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
        await handler({ method: 'POST', headers: headers || {}, body: { action: 'my_invites' } }, res);
        return out;
    };
    const uk = await call({});
    assert.deepEqual(uk, { status: 401, body: { code: 'AUTH_REQUIRED', error: 'Необхідна авторизація.' } });
    assert.deepEqual(await call({ 'x-tc-lang': 'ru' }), { status: 401, body: { code: 'AUTH_REQUIRED', error: 'Необходима авторизация.' } });
    assert.deepEqual(await call({ 'x-tc-lang': 'pl' }), uk, 'невідома мова — як без заголовка');
    assert.deepEqual(await call({ 'x-tc-lang': 'uk' }), uk);
    assert.deepEqual(await call({ 'x-tc-lang': 'en' }), { status: 401, body: { code: 'AUTH_REQUIRED', error: 'Authorization is required.' } });
});

test('API: публічна форма kp-lead і поверхня помилок poi — англійською за X-TC-Lang', async () => {
    const { createKpLeadHandler } = await import('../api/kp-lead.js');
    const handler = createKpLeadHandler({ env: {}, rpc: async () => ({ data: [{ allowed: true }], error: null }) });
    const call = async (lang) => {
        const out = {};
        const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; }, setHeader() {} };
        await handler({ method: 'POST', headers: lang ? { 'x-tc-lang': lang, 'content-type': 'application/json' } : { 'content-type': 'application/json' }, body: { name: '', company: '', phone: '1', consent: false }, socket: {} }, res);
        return out;
    };
    const uk = await call();
    assert.equal(uk.status, 400);
    assert.equal(uk.body.code, 'VALIDATION');
    assert.equal(uk.body.error, 'Перевірте поля форми.');
    assert.equal(uk.body.errors.name, 'Вкажіть імʼя.');
    const en = await call('en');
    assert.equal(en.body.code, 'VALIDATION');
    assert.equal(en.body.error, 'Check the form fields.');
    assert.equal(en.body.errors.name, 'Enter your name.');
    assert.equal(en.body.errors.phone, 'Enter a valid phone number.');
    assert.deepEqual(Object.keys(en.body.errors), Object.keys(uk.body.errors));
    const { default: poi } = await import('../api/poi.js');
    const out = {};
    const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; }, setHeader() {} };
    await poi({ method: 'POST', headers: { 'x-tc-lang': 'en' }, query: {}, body: {} }, res);
    assert.equal(out.status, 401);
    assert.equal(out.body.error, 'Authorization is required.');
});

test('клієнт: кожен fetch до /api/team, /api/billing, /api/weekly-report, /api/calculate, /api/poi шле X-TC-Lang з мовою інтерфейсу (і в Контроль+)', () => {
    const html = read('index.html');
    assert.equal((html.match(/'X-TC-Lang': tcLang\(\)/g) || []).length, 8, 'teamApi, invite_info, billingFetch, weekly-report, calculate, calculate?mode=fact, poi, kp-lead');
    for (const url of ["'/api/team', options", "'/api/team', {", "'/api/billing/' + path", "'/api/weekly-report'", "'/api/calculate'", "'/api/calculate?mode=fact'", "'/api/poi'"]) assert.ok(html.includes(url), url);
    assert.equal(/tcApiFetch\('\/api\/admin'/.test(html), true);
    assert.equal(/\/api\/admin[\s\S]{0,300}X-TC-Lang/.test(html.slice(html.indexOf("tcApiFetch('/api/admin'"), html.indexOf("tcApiFetch('/api/admin'") + 400)), false, '/api/admin мову не шле');
    const start = html.indexOf('    function tcLang() {');
    const fn = html.slice(start, html.indexOf('\n    }\n', start) + 7);
    const run = (kp, lang) => vm.runInNewContext(fn + '\ntcLang();', { document: { documentElement: { getAttribute: (n) => (n === 'data-app' && kp ? 'kp' : null) } }, window: { TcI18n: lang ? { getLang: () => lang } : undefined }, TcI18n: lang ? { getLang: () => lang } : undefined });
    assert.equal(run(false, 'en'), 'en');
    assert.equal(run(false, 'uk'), 'uk');
    assert.equal(run(true, 'en'), 'en', 'Контроль+ шле мову інтерфейсу; сервер відповідає нею (requestLang)');
    assert.equal(run(false, null), 'uk');
    assert.match(read('assets/osm-geo.js'), /'X-TC-Lang': lang/);
    assert.match(read('assets/product-pages.js'), /'X-TC-Lang':/);
});

test('lib/weekly-report.js лишається без імпортів (його вантажить і браузер)', () => {
    assert.equal(/^\s*import\s/m.test(read('lib/weekly-report.js')), false);
});
