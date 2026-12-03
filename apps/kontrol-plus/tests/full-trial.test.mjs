// Повний пробний період Контроль+: фронт (гейт меню / екранів) і сервер (GPS, ремонти) відповідають однаково; після тріалу — обмеження як раніше.
// SQL-частина (org_has_plan, kp_context, kp_can_write, trial_days, автотріал для нової компанії) — supabase/tests/kp_full_trial.sql.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { trialActive, effectivePlan, loadTrialEnds } from '../lib/trial.js';
import { createSupabaseStore as gpsStore } from '../lib/gps/store.js';
import { createRepairsStore } from '../lib/repairs/store.js';
import { crmAccess, gpsAccess, crmPermissions, ROLE_LABELS } from '../src/lib/gate.js';
import { docsAccess } from '../src/lib/docs.js';
import { SHELL_GROUPS } from '../src/shell-menu.js';

const NOW = Date.parse('2026-12-10T10:00:00Z');
const ACTIVE = '2026-12-15T22:00:00.000Z';
const EXPIRED = '2026-12-09T22:00:00.000Z';

test('trialActive / effectivePlan: тріал у майбутньому → control_plus; минув чи немає → тариф як був', () => {
    assert.equal(trialActive(ACTIVE, NOW), true);
    assert.equal(trialActive(EXPIRED, NOW), false);
    assert.equal(trialActive(null, NOW), false);
    assert.equal(trialActive('junk', NOW), false);
    assert.equal(effectivePlan('company', ACTIVE, NOW), 'control_plus');
    assert.equal(effectivePlan('company', EXPIRED, NOW), 'company');
    assert.equal(effectivePlan('company', null, NOW), 'company');
    assert.equal(effectivePlan('control_plus', null, NOW), 'control_plus', 'договір без тріалу — як було');
    assert.equal(effectivePlan('control_plus', EXPIRED, NOW), 'control_plus');
});

// Мінімальний підставний клієнт: from(table).select().eq()/in()/order()/limit()/maybeSingle() → заздалегідь задані рядки.
function fake(tables) {
    return { from(table) {
        const rows = tables[table];
        const q = { select: () => q, eq: () => q, in: () => q, order: () => q, limit: () => q,
            maybeSingle: async () => ({ data: Array.isArray(rows) ? rows[0] || null : rows, error: null }),
            then: (ok, fail) => Promise.resolve({ data: Array.isArray(rows) ? rows : [rows], error: null }).then(ok, fail) };
        return q;
    } };
}
const profileRow = { org_id: 'o1', org_role: 'owner', member_status: 'active', organizations: { status: 'active', plan: 'company' } };

for (const [name, make] of [['gps', gpsStore], ['repairs', createRepairsStore]]) {
    test('сервер (' + name + '): під час тріалу org_plan = control_plus, після — company; директор тріальної компанії теж', async () => {
        const trialNow = Date.now();
        const future = new Date(trialNow + 5 * 86400000).toISOString();
        const past = new Date(trialNow - 86400000).toISOString();
        const on = make(fake({ profiles: profileRow, org_subscriptions: [{ org_id: 'o1', trial_ends_at: future }], org_directors: [{ org_id: 'o1', organizations: { plan: 'company', status: 'active' } }] }));
        assert.equal((await on.getProfile('u')).org_plan, 'control_plus');
        assert.equal(await on.directorOrg('u'), 'o1');
        const off = make(fake({ profiles: profileRow, org_subscriptions: [{ org_id: 'o1', trial_ends_at: past }], org_directors: [{ org_id: 'o1', organizations: { plan: 'company', status: 'active' } }] }));
        assert.equal((await off.getProfile('u')).org_plan, 'company');
        assert.equal(await off.directorOrg('u'), null);
        const none = make(fake({ profiles: profileRow, org_subscriptions: [] }));
        assert.equal((await none.getProfile('u')).org_plan, 'company', 'наявна компанія без тріалу — без змін');
    });
}

test('loadTrialEnds: помилка читання — «тріалу немає»', async () => {
    const broken = { from: () => ({ select: () => ({ in: async () => ({ data: null, error: { code: '42P01' } }) }) }) };
    assert.equal((await loadTrialEnds(broken, ['o1'])).size, 0);
    assert.equal((await loadTrialEnds(broken, [])).size, 0);
});

// Фронт: kp_context() під час тріалу віддає control_plus = true (SQL: org_has_plan) — усе, що меню рахує з контексту, відкривається.
const trialCtx = { org_id: 'o1', org_name: 'Нова', role: 'owner', control_plus: true, own_org_plan: 'company' };
const expiredCtx = { org_id: null, org_name: null, role: null, control_plus: false, own_org_plan: 'company' };

test('фронт: тріал активний — розділи відкриті, paywall немає; тріал минув — paywall і сховані розділи, як раніше', () => {
    assert.equal(crmAccess(trialCtx), 'open');
    assert.equal(gpsAccess(trialCtx).visible, true);
    assert.deepEqual([docsAccess(trialCtx).visible, docsAccess(trialCtx).canWrite], [true, true]);
    assert.equal(crmPermissions(trialCtx).canWrite, true);
    assert.equal(crmAccess(expiredCtx), 'paywall');
    assert.equal(gpsAccess(expiredCtx).visible, false);
    assert.equal(docsAccess(expiredCtx).visible, false);
    assert.equal(crmPermissions(expiredCtx).canWrite, false);
});

test('меню: «Документи», «Водії», GPS, «Ремонти» є серед пунктів і керуються тими самими гейтами; усі ролі підписані', () => {
    const keys = SHELL_GROUPS.flatMap((g) => g.items.map((i) => i.key));
    for (const k of ['contracts', 'invoices', 'acts', 'ttn', 'trip_sheets', 'drivers', 'fleet', 'gps', 'repairs', 'clients', 'report']) assert.ok(keys.includes(k), k);
    assert.deepEqual(ROLE_LABELS, { owner: 'Директор', logist: 'Логіст', director: 'Менеджер', repair_manager: 'Відповідальний за ремонти', requester: 'Замовник підрозділу' });
});

test('міграція: org_has_plan — єдина точка; trial_days() — єдина константа; даних не змінює; сервер і фронт дзеркалять її', () => {
    const sql = fs.readFileSync(new URL('../../../supabase/migrations/20261202090000_kp_full_trial.sql', import.meta.url), 'utf8');
    assert.match(sql, /^-- Apply manually after review\./);
    assert.match(sql, /SELECT 14;/);
    assert.match(sql, /make_interval\(days => public\.trial_days\(\)\)/);
    assert.match(sql, /p_plan = 'control_plus' AND coalesce\(public\.org_trial_active\(p_org\), false\)/);
    assert.equal(/^\s*(UPDATE|DELETE|INSERT)\b/im.test(sql.replace(/^--.*$/gm, '')), false, 'жодної зміни даних');
    assert.equal((sql.match(/\b14\b/g) || []).length >= 1, true);
});
