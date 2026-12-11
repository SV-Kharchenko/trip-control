// Спільний fetch для /api/* (assets/api-session.js): 401 → refreshSession і один повтор; далі — одне повідомлення без ретраїв.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../assets/api-session.js';
import { callKpApi } from '../apps/kontrol-plus/src/lib/gps-client.js';

const AUTH = { method: 'POST', headers: { Authorization: 'Bearer old', 'Content-Type': 'application/json' }, body: '{}' };

function setup(statuses, refresh) {
    const calls = [];
    const state = { refreshes: 0, expired: 0, tokens: [] };
    const apiFetch = globalThis.TcApiSession.create({
        fetch: async (url, init) => {
            calls.push({ url, auth: init && init.headers && init.headers.Authorization });
            return new Response('{}', { status: statuses.length ? statuses.shift() : 200 });
        },
        auth: () => ({ refreshSession: async () => { state.refreshes += 1; return refresh(); } }),
        onToken: (token) => state.tokens.push(token),
        onExpired: () => { state.expired += 1; },
        message: () => 'Сесія закінчилась. Увійдіть знову',
    });
    return { apiFetch, calls, state };
}

const fresh = () => ({ data: { session: { access_token: 'new' } }, error: null });
const failed = () => ({ data: { session: null }, error: { message: 'Invalid Refresh Token' } });

test('401 → refreshSession → повтор із новим токеном успішний', async () => {
    const { apiFetch, calls, state } = setup([401, 200], fresh);
    const res = await apiFetch('/api/calculate', AUTH);
    assert.equal(res.status, 200);
    assert.deepEqual(calls.map((c) => c.auth), ['Bearer old', 'Bearer new']);
    assert.deepEqual([state.refreshes, state.expired, state.tokens], [1, 0, ['new']]);
});

test('401 двічі → одне повідомлення; далі на сервер не ходимо', async () => {
    const { apiFetch, calls, state } = setup([401, 401, 200], fresh);
    assert.equal((await apiFetch('/api/team', AUTH)).status, 401);
    assert.deepEqual([calls.length, state.expired], [2, 1]);
    const again = await apiFetch('/api/billing/summary', AUTH);
    assert.equal(again.status, 401);
    assert.deepEqual(await again.json(), { error: 'Сесія закінчилась. Увійдіть знову', code: 'SESSION_EXPIRED' });
    assert.deepEqual([calls.length, state.refreshes, state.expired], [2, 1, 1]);
});

test('refresh не вдався → без повтору, одне повідомлення', async () => {
    for (const refresh of [failed, () => { throw new Error('network'); }]) {
        const { apiFetch, calls, state } = setup([401], refresh);
        assert.equal((await apiFetch('/api/calculate', AUTH)).status, 401);
        assert.deepEqual([calls.length, state.expired], [1, 1]);
    }
});

test('паралельні 401 — один refresh на всіх', async () => {
    const { apiFetch, state } = setup([401, 401, 200, 200], fresh);
    const both = await Promise.all([apiFetch('/api/team', AUTH), apiFetch('/api/billing/summary', AUTH)]);
    assert.deepEqual(both.map((r) => r.status), [200, 200]);
    assert.deepEqual([state.refreshes, state.expired], [1, 0]);
});

test('запит без токена (гостьовий) проходить без змін', async () => {
    const { apiFetch, state } = setup([401], fresh);
    assert.equal((await apiFetch('/api/team', { method: 'POST', headers: { 'Content-Type': 'application/json' } })).status, 401);
    assert.deepEqual([state.refreshes, state.expired], [0, 0]);
});

test('Контроль+ (callKpApi) ходить тим самим хелпером', async () => {
    const { apiFetch, calls } = setup([401, 200], fresh);
    globalThis.tcApiFetch = apiFetch;
    try {
        const app = { supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'old' } } }) } } };
        const out = await callKpApi(app, '/api/repairs/invites', {});
        assert.equal(out.ok, true);
        assert.deepEqual(calls.map((c) => c.auth), ['Bearer old', 'Bearer new']);
    } finally {
        delete globalThis.tcApiFetch;
    }
});
