// Контроль+ за договором (20261201090000_kp_contract_access.sql): без оплати карткою, доступ вмикає суперадмін, калькулятор «Сайту» без змін.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import { isDemoAccess, isOrgReadOnly, loadOrgContract, withManualAccess } from '../lib/billing/access.js';
import { LEGAL_VERSION } from '../lib/legal.js';
import { PLANS } from '../lib/billing/plans.js';
import { createBillingHandler } from '../lib/billing/service.js';
import { baseEnv, fakeNet, memoryStore, NOW, ORG, OWNER, request, response } from './billing-fakes.mjs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const html = read('index.html');
const ENDED = '2026-10-17T21:00:00.000Z';
const RUNNING = '2026-10-20T21:00:00.000Z';

function world({ plan = 'control_plus', contract = false } = {}) {
    const clock = { now: NOW };
    const net = fakeNet({});
    const store = memoryStore(clock);
    store.db.orgs[ORG].plan = plan;
    store.getOrgContract = async () => (plan === 'control_plus' ? contract : null);
    const handler = createBillingHandler({ store, fetch: net.fetch, env: baseEnv(), now: () => clock.now });
    const call = async (method, route, options) => { const res = response(); await handler(request(method, route, options), res); return res; };
    const cron = () => call('GET', 'cron', { headers: { authorization: 'Bearer cron-test-secret' } });
    const pay = (body) => call('POST', 'create-invoice', { token: 'owner', body: { consent: true, legal_version: LEGAL_VERSION, ...body } });
    const mails = () => net.calls.filter((c) => c.url === 'https://api.resend.com/emails');
    return { net, store, call, cron, pay, mails };
}

test('create-invoice: control_plus відхиляється (CONTRACT_ONLY) без payments і без запиту до провайдера', async () => {
    for (const contract of [false, true]) {
        for (const provider of ['mono', 'wayforpay']) {
            const w = world({ contract });
            const res = await w.pay({ plan: 'month', provider });
            assert.deepEqual([res.statusCode, res.body.code], [403, 'CONTRACT_ONLY']);
            assert.equal(w.store.db.payments.length, 0);
            assert.equal(w.store.db.consents.length, 0);
            assert.equal(w.net.calls.length, 0);
        }
    }
});

test('калькулятор «Сайту» без регресії: company платить 250 / 2500 грн', async () => {
    assert.deepEqual([PLANS.month.uah, PLANS.year.uah], [250, 2500]);
    for (const [plan, minor] of [['month', 25000], ['year', 250000]]) {
        const w = world({ plan: 'company' });
        const res = await w.pay({ plan, provider: 'mono' });
        assert.equal(res.statusCode, 200, JSON.stringify(res.body));
        assert.equal(w.store.db.payments[0].amount_minor, minor);
    }
    const s = await world({ plan: 'company' }).call('GET', 'summary', { token: 'owner' });
    assert.deepEqual([s.body.can_pay, s.body.payments_enabled, 'contract_only' in s.body, s.body.prices.length], [true, true, false, 2]);
    assert.ok(s.body.providers.length > 0);
});

test('summary control_plus: без провайдерів, цін і can_pay; доступ і «лише читання» — за договором, не за is_approved', async () => {
    const off = world();
    off.store.db.subs[ORG] = { org_id: ORG, paid_until: null, trial_ends_at: ENDED };
    off.store.db.profiles[OWNER].is_approved = true;
    const a = (await off.call('GET', 'summary', { token: 'owner' })).body;
    assert.deepEqual([a.contract_only, a.can_pay, a.payments_enabled, a.providers, a.prices], [true, false, false, [], []]);
    assert.deepEqual([a.manual_full_access, a.read_only], [false, true]);
    const on = world({ contract: true });
    on.store.db.subs[ORG] = { org_id: ORG, paid_until: null, trial_ends_at: ENDED };
    const b = (await on.call('GET', 'summary', { token: 'owner' })).body;
    assert.deepEqual([b.manual_full_access, b.read_only, b.can_pay], [true, false, false]);
});

function supabaseFake(tables) {
    return {
        from(table) {
            const filters = [];
            const rows = () => (tables[table] || []).filter((r) => filters.every(([c, v]) => r[c] === v));
            const api = {
                select() { return api; },
                eq(c, v) { filters.push([c, v]); return api; },
                limit() { return api; },
                async maybeSingle() { return { data: rows()[0] || null, error: null }; },
                then(resolve) { return Promise.resolve({ data: rows(), error: null }).then(resolve); },
            };
            return api;
        },
    };
}
const db = (org, { trial = ENDED, approved = false, paid = null } = {}) => supabaseFake({
    organizations: [{ id: ORG, ...org }],
    org_subscriptions: [{ org_id: ORG, paid_until: paid, trial_ends_at: trial }],
    profiles: [{ id: OWNER, org_id: ORG, is_approved: approved }],
});

test('access.js: схвалена control_plus — постійний повний доступ; вимкнена — тріал або «лише читання», is_approved не рятує', async () => {
    const on = db({ plan: 'control_plus', kp_contract_access: true });
    assert.equal(await isOrgReadOnly(on, ORG, null, NOW), false);
    assert.equal(isDemoAccess(await withManualAccess(on, ORG, { is_approved: false }), null), false);
    const off = db({ plan: 'control_plus', kp_contract_access: false }, { approved: true });
    assert.equal(await isOrgReadOnly(off, ORG, { is_approved: true }, NOW), true);
    assert.equal(isDemoAccess(await withManualAccess(off, ORG, { is_approved: true }), null), true);
    assert.equal(await isOrgReadOnly(db({ plan: 'control_plus', kp_contract_access: false }, { trial: RUNNING }), ORG, null, NOW), false, 'тріал ще триває');
    assert.equal(await isOrgReadOnly(db({ plan: 'control_plus', kp_contract_access: false }, { paid: '2027-01-01T00:00:00Z' }), ORG, null, NOW), false, 'чинна оплата');
});

test('access.js: «Сайт» і БД без колонки — як раніше (is_approved)', async () => {
    for (const org of [{ plan: 'company', kp_contract_access: false }, { plan: 'control_plus' }]) {
        const s = db(org, { approved: true });
        assert.equal(await loadOrgContract(s, ORG), null);
        assert.equal(await isOrgReadOnly(s, ORG, { is_approved: true }, NOW), false);
        assert.equal(await isOrgReadOnly(s, ORG, null, NOW), false);
        assert.deepEqual(await withManualAccess(s, ORG, { is_approved: true }), { is_approved: true });
    }
});

test('cron: control_plus — лист «Замовити договір» лише без договору; нагадування про оплату карткою не шле', async () => {
    const trial = (w) => { w.store.db.subs[ORG] = { org_id: ORG, paid_until: null, trial_ends_at: RUNNING }; };
    const off = world();
    trial(off);
    await off.cron();
    assert.equal(off.mails().length, 1);
    assert.match(JSON.parse(off.mails()[0].body).text, /kontrol-plus#demo/);
    const on = world({ contract: true });
    trial(on);
    await on.cron();
    assert.equal(on.mails().length, 0);
    const paid = world();
    paid.store.db.subs[ORG] = { org_id: ORG, paid_until: '2026-10-21T09:00:00.000Z' };
    assert.equal((await paid.cron()).body.reminders.sent, 0);
    assert.equal(paid.mails().length, 0);
    const site = world({ plan: 'company' });
    site.store.db.subs[ORG] = { org_id: ORG, paid_until: '2026-10-21T09:00:00.000Z' };
    assert.equal((await site.cron()).body.reminders.sent, 1);
});

function fnSource(name) {
    const start = html.indexOf('function ' + name + '(');
    assert.ok(start > 0, name);
    let depth = 0;
    for (let i = html.indexOf('{', start); i < html.length; i++) {
        if (html[i] === '{') depth += 1;
        if (html[i] === '}' && --depth === 0) return (html.slice(start - 6, start) === 'async ' ? 'async ' : '') + html.slice(start, i + 1);
    }
    throw new Error(name);
}
function ui(extra) {
    const item = { hidden: true };
    const ctx = vm.createContext({
        isKP: () => false, isAndroidApp: () => false, billingOrgPlan: null, billingManualAccess: false, billingEnabled: false,
        document: { getElementById: (id) => (id === 'tc-menu-billing' ? item : null) }, syncBillingBanner: () => {}, ...extra,
    });
    vm.runInContext(['contractBilling', 'setBillingEnabled', 'loadOrgBilling'].map(fnSource).join('\n'), ctx);
    return { item, run: (code) => vm.runInContext(code, ctx) };
}

test('UI: пункт «Тариф і оплата» схований для control_plus і збірки Контроль+, на «Сайті» — як раніше', () => {
    for (const [extra, hidden] of [[{}, false], [{ billingOrgPlan: 'company' }, false], [{ billingOrgPlan: 'control_plus' }, true], [{ isKP: () => true }, true]]) {
        const w = ui(extra);
        w.run('setBillingEnabled(true)');
        assert.equal(w.item.hidden, hidden);
        assert.equal(w.run('billingEnabled'), !hidden, 'billingEnabled=false не дає відкрити модалку');
    }
    assert.match(fnSource('openBillingModal'), /!billingEnabled\) return;/);
});

test('UI: loadOrgBilling — для control_plus ручний доступ = договір; без колонки або на «Сайті» — is_approved', async () => {
    const client = (row, noColumn) => ({ from: () => {
        let cols = '';
        const api = {
            select(c) { cols = c; return api; },
            eq() { return api; },
            async maybeSingle() { return noColumn && cols.includes('kp_contract_access') ? { error: {} } : { data: row }; },
        };
        return api;
    } });
    const cases = [
        [{ plan: 'control_plus', kp_contract_access: false }, false, true, false],
        [{ plan: 'control_plus', kp_contract_access: true }, false, false, true],
        [{ plan: 'company', kp_contract_access: false }, false, true, true],
        [{ plan: 'control_plus' }, true, true, true],
    ];
    for (const [row, noColumn, approved, expected] of cases) {
        const w = ui({ supabaseClient: client(row, noColumn) });
        await w.run(`loadOrgBilling('o', ${approved})`);
        assert.equal(w.run('billingManualAccess'), expected, JSON.stringify(row));
        assert.equal(w.run('billingOrgPlan'), row.plan);
    }
});

test('apps/kontrol-plus: жодного карткового checkout і сум калькулятора', () => {
    const dir = new URL('../apps/kontrol-plus/src/', import.meta.url);
    for (const name of readdirSync(dir, { recursive: true }).filter((n) => String(n).endsWith('.js'))) {
        const source = readFileSync(new URL(String(name).replace(/\\/g, '/'), dir), 'utf8');
        assert.equal(/create-invoice|api\/billing|250 грн|2500 грн|wayforpay/i.test(source), false, String(name));
    }
});

test('міграція: ручне застосування, одноразовий backfill, лише суперадмін і журнал', () => {
    const sql = read('supabase/migrations/20261201090000_kp_contract_access.sql');
    assert.ok(sql.startsWith('-- Apply manually after review. This file is not applied to any database by the agent.'));
    assert.ok(sql.indexOf('IF NOT EXISTS (SELECT 1 FROM information_schema.columns') < sql.indexOf('SET kp_contract_access = true'));
    for (const part of ['kp_contract_access boolean NOT NULL DEFAULT false', "WHERE o.plan = 'control_plus'", 'CONTRACT_SUPERADMIN_ONLY',
        "sa_audit('org.contract.set'", 'IF NOT public.is_platform_superadmin() THEN', "RAISE EXCEPTION 'SA_NOT_CONTROL_PLUS'"]) assert.ok(sql.includes(part), part);
});

test('UI: Android TWA — пункт «Тариф і оплата» схований і оплата вимкнена навіть на «Сайті» й для компанії без договору', () => {
    for (const extra of [{}, { billingOrgPlan: 'company' }, { billingOrgPlan: 'control_plus' }, { isKP: () => true }]) {
        const w = ui({ ...extra, isAndroidApp: () => true });
        w.run('setBillingEnabled(true)');
        assert.equal(w.item.hidden, true);
        assert.equal(w.run('billingEnabled'), false);
    }
});
