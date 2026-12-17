// Листи (PR 1c-b): українське байт-у-байт як у main (золотий знімок), англійські варіанти, XSS, адаптивність HTML.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const golden = JSON.parse(readFileSync(new URL('./fixtures/i18n-server-uk-golden.json', import.meta.url), 'utf8'));
const { buildInviteEmail } = await import('../lib/invite-mail.js');
const mail = await import('../lib/billing/mail.js');
const { buildWeeklyReport, formatUah } = await import('../lib/weekly-report.js');
const { mailI18n, requestLang } = await import('../lib/i18n-server.js');

const base = 'https://app.test';
const trips = (n) => Array.from({ length: n }, (_, i) => ({ tripDate: '2026-12-0' + (1 + i % 9), routeFrom: i % 2 ? 'Київ' : '', routeTo: i % 2 ? 'Львів' : '', name: 'Заявка ' + i, clientName: 'Клієнт ' + i, status: ['draft', 'accepted', 'done', 'cancelled', 'rejected', 'pending', 'proposed'][i % 7], profit: 1000 * i - 2000, plannedProfit: 500 * i, actualProfit: i % 3 ? null : 900 * i, revenue: 5000 * i, distanceKm: 100 * i }));

test('uk байт-у-байт: invite, нагадування, автопродовження, невдале списання, тріал (звичайна й КП), тижневий звіт 0/1/5/12 рейсів, formatUah', () => {
    const now = {
        invite: [
            buildInviteEmail({ orgName: 'Агро', inviterEmail: 'boss@example.com', url: 'https://x.test/i?t=1', expiresAt: '2026-12-20T10:00:00Z' }),
            buildInviteEmail({ url: 'https://x.test/i?t=2' }),
            buildInviteEmail({ orgName: 'Acme <b>', inviterEmail: 'a@b.c', url: 'https://x.test/?a=1&b=2', expiresAt: 'bad' })
        ],
        reminder: [mail.buildReminderEmail({ paidUntil: '2026-12-20T10:00:00Z', baseUrl: base, orgName: 'Агро' }), mail.buildReminderEmail({ paidUntil: '2026-12-20T10:00:00Z', baseUrl: base }),
            mail.buildReminderEmail({ baseUrl: base, orgName: 'Агро', autoRenew: { chargeAt: '2026-12-21T10:00:00Z', uah: 250, cardMask: '5375 **** 1234' } })],
        autoRenew: mail.buildAutoRenewReminderEmail({ baseUrl: base, orgName: 'Агро', autoRenew: { chargeAt: '2026-12-21T10:00:00Z', uah: 250, cardMask: '' } }),
        renewalFailed: [mail.buildRenewalFailedEmail({ baseUrl: base, orgName: 'Агро', uah: 250, paidUntil: '2026-12-25T10:00:00Z' }), mail.buildRenewalFailedEmail({ baseUrl: base, uah: 2500 })],
        trial: [5, 7].flatMap((day) => [false, true].map((kp) => mail.buildTrialEmail({ day, daysLeft: 3, baseUrl: base, orgName: 'Агро', kp }))),
        weekly: [0, 1, 5, 12].map((n) => buildWeeklyReport({ orgName: 'Агро', periodStart: '2026-12-01', periodEnd: '2026-12-07', trips: trips(n), alertPct: 10 })),
        formatUah: [0, 1, 1234.5, -5000, NaN].map((v) => formatUah(v))
    };
    for (const key of Object.keys(now)) assert.deepEqual(JSON.parse(JSON.stringify(now[key])), golden[key], key);
    // тижневий звіт з явним uk-i18n той самий
    const withUk = buildWeeklyReport({ orgName: 'Агро', periodStart: '2026-12-01', periodEnd: '2026-12-07', trips: trips(12), alertPct: 10, i18n: mailI18n('uk') });
    assert.deepEqual(JSON.parse(JSON.stringify(withUk)), golden.weekly[3]);
});

test('en: листи англійською без кирилиці (крім даних компанії), дати en-GB, «UAH», plural днів', () => {
    const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
    const all = [];
    const inv = buildInviteEmail({ orgName: 'Acme', inviterEmail: 'boss@example.com', url: 'https://x.test/i', expiresAt: '2026-12-20T10:00:00Z', lang: 'en' });
    assert.equal(inv.subject, 'Invitation to Acme — TRIP-CONTROL');
    assert.match(inv.text, /^boss@example.com invites you to join the company “Acme” in TRIP-CONTROL as a dispatcher\./);
    assert.match(inv.text, /Join: https:\/\/x\.test\/i\nThe link is valid until 20\/12\/2026\./);
    assert.match(inv.html, />Join<\/a>/);
    assert.match(inv.html, /<b>“Acme”<\/b>/);
    all.push(inv);
    const rem = mail.buildReminderEmail({ paidUntil: '2026-12-20T10:00:00Z', baseUrl: base, orgName: 'Acme', lang: 'en' });
    assert.equal(rem.subject, 'Trip Control: access is valid until 20/12/2026');
    assert.match(rem.text, /Full access to Trip Control for “Acme” is valid until 20\/12\/2026\./);
    assert.match(rem.text, /1 month — 250 UAH or for 1 year — 2500 UAH\./);
    assert.match(rem.text, /Public offer: https:\/\/app\.test\/offer/);
    all.push(rem);
    all.push(mail.buildReminderEmail({ baseUrl: base, orgName: 'Acme', autoRenew: { chargeAt: '2026-12-21T10:00:00Z', uah: 250, cardMask: '5375 **** 1234' }, lang: 'en' }));
    all.push(mail.buildRenewalFailedEmail({ baseUrl: base, orgName: 'Acme', uah: 250, paidUntil: '2026-12-25T10:00:00Z', lang: 'en' }));
    const d1 = mail.buildTrialEmail({ day: 5, daysLeft: 1, baseUrl: base, orgName: 'Acme', lang: 'en' });
    const d3 = mail.buildTrialEmail({ day: 5, daysLeft: 3, baseUrl: base, orgName: 'Acme', kp: true, lang: 'en' });
    assert.equal(d1.subject, 'Trip Control: 1 day of trial left');
    assert.equal(d3.subject, 'Trip Control: 3 days of trial left');
    assert.match(d3.text, /Order a contract: https:\/\/app\.test\/kontrol-plus#demo/);
    assert.equal(mail.buildTrialEmail({ day: 7, baseUrl: base, lang: 'en' }).subject, 'Trip Control: today is the last day of your trial');
    all.push(d1, d3);
    for (const m of all) for (const part of [m.subject, m.text, m.html]) assert.equal(CYR.test(part), false, part.slice(0, 80));
    const week = buildWeeklyReport({ orgName: 'Acme', periodStart: '2026-12-01', periodEnd: '2026-12-07', trips: trips(45), alertPct: 10, i18n: mailI18n('en') });
    assert.equal(CYR.test(week.text.replace(/Київ|Львів|Клієнт \d+|Заявка \d+/g, '')), false);
    assert.equal(week.subject, 'TRIP-CONTROL: week 01.12.2026–07.12.2026');
    assert.match(week.text, /Plan: revenue .* UAH, profit .* UAH/);
    assert.match(week.text, /And 5 more trips\./);
    assert.match(week.html, /weekly report/);
    const one = buildWeeklyReport({ orgName: 'Acme', periodStart: '2026-12-01', periodEnd: '2026-12-07', trips: [], i18n: mailI18n('en') });
    assert.match(one.text, /No saved trips for this week\./);
});

test('XSS і ін’єкції в листах (uk і en): orgName / inviterEmail / url / маска не потрапляють у HTML неекранованими; subject без \\r\\n', () => {
    const evil = '<img src=x onerror=alert(1)>';
    for (const lang of ['uk', 'en']) {
        const inv = buildInviteEmail({ orgName: evil + '\r\nBcc: x@evil.test', inviterEmail: evil + '@x.com', url: 'https://x.test/?a="><script>alert(1)</script>', expiresAt: '2026-12-20T10:00:00Z', lang });
        assert.equal(/<img|<script/i.test(inv.html), false, 'invite html ' + lang);
        assert.match(inv.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
        assert.equal(/[\r\n]/.test(inv.subject), false, 'subject invite ' + lang);
        const msgs = [
            mail.buildReminderEmail({ paidUntil: '2026-12-20T10:00:00Z', baseUrl: 'https://app.test/"><script>', orgName: evil + '\r\nBcc: x', lang }),
            mail.buildReminderEmail({ baseUrl: base, orgName: evil, autoRenew: { chargeAt: '2026-12-21T10:00:00Z', uah: 250, cardMask: evil + '5375' }, lang }),
            mail.buildRenewalFailedEmail({ baseUrl: base, orgName: evil, uah: 250, lang }),
            mail.buildTrialEmail({ day: 5, daysLeft: 3, baseUrl: base, orgName: evil + '\r\nBcc: x', lang })
        ];
        for (const m of msgs) {
            assert.equal(/<img|<script/i.test(m.html), false, 'html ' + lang);
            assert.equal(/[\r\n]/.test(m.subject), false, 'subject ' + lang);
        }
        const week = buildWeeklyReport({ orgName: evil, periodStart: '2026-12-01', periodEnd: '2026-12-07', trips: [{ tripDate: '2026-12-02', name: evil, clientName: evil, status: 'accepted', profit: 1 }], i18n: mailI18n(lang) });
        assert.equal(/<img/i.test(week.html), false);
    }
});

test('адаптивність HTML листів (390 / 1024 / 1366 / 1920): контейнер ≤ 520px, кнопка inline-block за розміром вмісту, без width:100%, довге посилання переноситься', () => {
    const long = 'https://x.test/' + 'a'.repeat(300);
    const htmls = [buildInviteEmail({ orgName: 'Acme', url: long, expiresAt: '2026-12-20T10:00:00Z', lang: 'en' }).html,
        mail.buildReminderEmail({ paidUntil: '2026-12-20T10:00:00Z', baseUrl: base, lang: 'en' }).html, mail.buildTrialEmail({ day: 7, baseUrl: base, lang: 'en' }).html];
    for (const html of htmls) {
        assert.match(html, /max-width:520px/);
        assert.match(html, /display:inline-block;padding:12px 22px/);
        assert.equal(/width:\s*100%/.test(html), false);
    }
    assert.match(htmls[0], /word-break:break-all/);
});

test('мова одержувача: requestLang із user_metadata (cron), invite — мова запрошувача', () => {
    assert.equal(requestLang(null, { user_metadata: { lang: 'en' } }), 'en');
    assert.equal(requestLang(null, { user_metadata: { lang: 'ru' } }), 'ru'); // відома мова без словника: тексти й листи лишаються українськими
    assert.equal(requestLang(null, { user_metadata: { lang: 'pl' } }), 'uk');
    assert.equal(requestLang(null, null), 'uk');
});

// ---- cron: мова одержувача, групування (один одержувач — один лист його мовою) ----
import { createBillingHandler } from '../lib/billing/service.js';
import { baseEnv, fakeNet, memoryStore, monoKeyPair, NOW, ORG, request, response } from './billing-fakes.mjs';

test('cron-нагадування: кожен власник отримує один лист своєю мовою (user_metadata.lang), невідома мова → uk, Контроль+ → uk', async () => {
    const clock = { now: NOW };
    const key = monoKeyPair();
    const net = fakeNet({ monoKeyBase64: key.base64 });
    const store = memoryStore(clock);
    const langs = new Map([['owner@agro.ua', 'en'], ['second@agro.ua', 'uk']]);
    store.emailLangs = async (emails) => new Map(emails.filter((e) => langs.has(e)).map((e) => [e, langs.get(e)]));
    const env = baseEnv({ MONO_PUBKEY: key.base64 });
    const handler = createBillingHandler({ store, fetch: net.fetch, env, now: () => clock.now });
    store.db.profiles.second = { id: 'second', org_id: ORG, org_role: 'owner', member_status: 'active', email: 'second@agro.ua' };
    store.db.profiles.third = { id: 'third', org_id: ORG, org_role: 'owner', member_status: 'active', email: 'third@agro.ua' };
    store.db.subs[ORG] = { org_id: ORG, paid_until: '2026-10-21T20:30:00.000Z', reminder_sent_for: null };
    const res = response();
    await handler(request('GET', 'cron', { headers: { authorization: 'Bearer cron-test-secret' } }), res);
    assert.equal(res.statusCode, 200);
    const mails = net.calls.filter((c) => c.url === 'https://api.resend.com/emails').map((c) => JSON.parse(c.body));
    const bySubject = (to) => mails.find((m) => m.to[0] === to);
    assert.equal(mails.length, 3, 'один лист на одержувача');
    assert.equal(bySubject('owner@agro.ua').subject, 'Trip Control: access is valid until 21/10/2026');
    assert.equal(bySubject('second@agro.ua').subject, 'Trip Control: доступ діє до 21.10.2026');
    assert.equal(bySubject('third@agro.ua').subject, 'Trip Control: доступ діє до 21.10.2026', 'мова невідома → uk');
    assert.match(bySubject('owner@agro.ua').text, /1 month — 250 UAH or for 1 year — 2500 UAH\./);
});
