// Мова за org.plan і інвайт: помилки — мовою запиту для всіх планів; invite іде мовою запрошувача, а в Контроль+ — мовою одержувача;
// billing без налаштування відповідає мовою запиту; ручний тижневий звіт: заголовок > metadata власника > uk.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
process.env.INVITE_SIGNING_SECRET = 'invite-test-secret';
process.env.SITE_URL = 'https://trip-control.com';
process.env.CRON_SECRET = 'cron-secret-test';

const team = await import('../api/team.js');
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

// Беремо готовий in-memory Supabase і world() з tests/invite-flow.test.mjs (без дублювання ~120 рядків).
const flow = read('tests/invite-flow.test.mjs').replace(/\r\n/g, '\n');
const harness = flow.slice(flow.indexOf('const NOW = '), flow.indexOf('const tokenFrom'));
const { world, ORG, OWNER } = new Function('team', harness + '\nreturn { world, ORG, OWNER };')(team);

const invite = async (w, headers) => {
    const r = await w.call('POST', { action: 'invite', email: 'new@example.com' }, 'owner', headers);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return w.mails().at(-1).body;
};

test('invite іде мовою запрошувача: en-заголовок → en; без заголовка + metadata en → en; ru → ru; без нічого → uk', async () => {
    const uk = await invite(world());
    assert.match(uk.subject, /^Запрошення в /);
    const en = await invite(world(), { 'x-tc-lang': 'en' });
    assert.equal(en.subject, 'Invitation to Зерно Логістик — TRIP-CONTROL');
    assert.match(en.text, /invites you to join the company “Зерно Логістик” in TRIP-CONTROL as a dispatcher\./);
    assert.match(en.html, />Join<\/a>/);
    const meta = world();
    meta.state.sessions.owner.user_metadata = { lang: 'en' };
    assert.match((await invite(meta)).subject, /^Invitation to /);
    const ru = world();
    ru.state.sessions.owner.user_metadata = { lang: 'ru' };
    const ruMail = await invite(ru, { 'x-tc-lang': 'ru' });
    assert.match(ruMail.subject, /^Приглашение в /);
    assert.match(ruMail.html, />Присоединиться<\/a>/);
    assert.equal(/[іїєґІЇЄҐ]/.test((ruMail.subject + ruMail.text).replace(/Зерно Логістик/g, '')), false, 'у листі ru немає українських літер (крім назви компанії)');
    const header = world();
    header.state.sessions.owner.user_metadata = { lang: 'en' };
    assert.match((await invite(header, { 'x-tc-lang': 'uk' })).subject, /^Запрошення в /, 'заголовок сильніший за metadata');
});

const kpWorld = (recipientLang) => {
    const w = world();
    w.state.organizations[0].plan = 'control_plus';
    if (recipientLang !== undefined) {
        const me = w.account(21, 'new@example.com');
        w.state.sessions[me.session].user_metadata = { lang: recipientLang };
    }
    return w;
};

test('Контроль+: помилка API — мовою запиту (en / uk), як у trip-control', async () => {
    const w = kpWorld();
    const en = await w.call('POST', { action: 'invite', email: 'not-an-email' }, 'owner', { 'x-tc-lang': 'en' });
    assert.equal(en.json.code, 'BAD_EMAIL');
    assert.equal(en.json.error, 'Enter a valid email.');
    const uk = await w.call('POST', { action: 'invite', email: 'not-an-email' }, 'owner', { 'x-tc-lang': 'uk' });
    assert.equal(uk.json.error, 'Вкажіть коректний email.');
});

test('Контроль+: лист-запрошення — мовою одержувача (user_metadata.lang: uk, en, ru), інакше uk; мова запрошувача не впливає', async () => {
    const en = await invite(kpWorld('en'), { 'x-tc-lang': 'uk' });
    assert.equal(en.subject, 'Invitation to Зерно Логістик — TRIP-CONTROL');
    assert.match(en.html, />Join<\/a>/);
    const ruKp = await invite(kpWorld('ru'), { 'x-tc-lang': 'en' });
    assert.match(ruKp.subject, /^Приглашение в /);
    assert.match(ruKp.html, />Присоединиться<\/a>/);
    for (const w of [kpWorld('uk'), kpWorld()]) {
        w.state.sessions.owner.user_metadata = { lang: 'en' };
        const mail = await invite(w, { 'x-tc-lang': 'en' });
        assert.match(mail.subject, /^Запрошення в /);
        assert.match(mail.html, />Приєднатися<\/a>/);
    }
});

test('billing без налаштування (503): відповідь мовою запиту; без заголовка — українська', async () => {
    delete process.env.BILLING_TEST;
    const savedUrl = process.env.SUPABASE_URL, savedKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    // api/billing/[route].js читає env при імпорті: імпортуємо копію модуля без ключів
    delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const { default: handler } = await import('../api/billing/[route].js?no-env');
    process.env.SUPABASE_URL = savedUrl; process.env.SUPABASE_SERVICE_ROLE_KEY = savedKey;
    const call = async (headers) => {
        const out = {};
        const res = { status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; }, setHeader() {} };
        await handler({ method: 'GET', url: '/api/billing/status', query: { route: 'status' }, headers: headers || {} }, res);
        return out;
    };
    assert.deepEqual(await call(), { status: 503, body: { error: 'Оплата тимчасово недоступна.' } });
    assert.deepEqual(await call({ 'x-tc-lang': 'en' }), { status: 503, body: { error: 'Payment is temporarily unavailable.' } });
});

test('ручний тижневий звіт: заголовок > user_metadata.lang власника > uk; лист Контроль+ → uk', () => {
    const src = read('api/weekly-report.js');
    assert.match(src, /lang = requestLang\(req, owner\.authUser\);/);
    assert.match(src, /orgRes\.data\.plan === 'control_plus' \? 'uk' : \(requestedLang \|\| await ownerLang/);
    assert.match(src, /organizations\(status, plan\)/);
});
