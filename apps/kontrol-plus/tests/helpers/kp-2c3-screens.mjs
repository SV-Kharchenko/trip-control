// Екрани фази 2c-3 (власний парк і телематика) у браузерному харнесі kp-app.mjs з фіктивними app / Supabase / API і фіксованим часом.
// Використовують golden uk-DOM і en-тести. Кнопки без data-act шукаються за парою «uk / en» тексту.
import { serializeDom } from './kp-app.mjs';

export const NOW = '2026-11-18T10:00:00Z';

export const SCREENS = [
    'board', 'boardList', 'boardEmpty', 'boardFiltered', 'boardError', 'boardLogist', 'notEnabled',
    'requesterList', 'requesterNoUnit',
    'requestNew', 'requestNewErrors', 'requestNewNoUnits', 'requestNewRequester', 'requestNewSubmit',
    'cardNew', 'cardNewCancelPanel', 'cardNewCancelEmpty', 'cardAccepted', 'cardAssign', 'cardAssignConflict', 'cardAssignConflictDone', 'cardAssignEmpty', 'cardAssigned', 'cardInProgress', 'cardDone', 'cardCancelled',
    'cardNotFound', 'cardRequesterOwn', 'cardActError',
    'units', 'unitsEmpty', 'unitNew', 'unitNewErrors', 'unitCard', 'unitCardInvite', 'unitCardInviteErrors', 'unitCardLogist', 'unitNotFound', 'unitNoRight',
    'points', 'pointsEmpty', 'pointNew', 'pointNewErrors', 'pointNewBadCoords', 'pointCard', 'pointNotFound', 'pointNoRight',
    'requesters', 'requestersEmpty', 'requestersEdit', 'requestersInviteNoEmail', 'requestersInviteNoUnit', 'requestersInviteErrors', 'requestersInviteLink', 'requestersInviteMail', 'requestersNoUnits', 'requestersHidden', 'requestersError',
    'tmOverview', 'tmOverviewMock', 'tmOverviewEmpty', 'tmNoSources', 'tmBadPeriod', 'tmError', 'tmSyncMock', 'tmSyncMockNoCars', 'tmClearMock',
    'tmMapping', 'tmMappingEmpty', 'tmMappingNoCars', 'tmMapDone',
    'tmImport', 'tmImportReports', 'tmImportFuel', 'tmImportRun', 'tmImportRunFuel', 'tmImportErrors', 'tmImportNoMapping', 'tmImportBadType', 'tmImportEmpty', 'tmImportBroken', 'tmImportPartial',
];

// Увесь код нижче виконується в сторінці (функція Playwright): мережі й входу немає.
export async function mount2c3([name]) {
    const V = window.__kp.views;
    window.__rpcCalls = [];
    for (const key of Object.keys(localStorage)) if (/^kp[.-]/.test(key) || key === 'tc_kp_own_fleet_view') localStorage.removeItem(key);

    const hour = 3600 * 1000;
    const now = Date.parse('2026-11-18T10:00:00Z');
    const iso = (h) => new Date(now + h * hour).toISOString();
    const U1 = 'u1'; const U2 = 'u2'; const U3 = 'u3';
    const role = { boardLogist: 'logist', requesterList: 'requester', requesterNoUnit: 'requester', requestNewRequester: 'requester', cardRequesterOwn: 'requester', unitNoRight: 'requester', pointNoRight: 'requester',
        unitCardLogist: 'logist', requestersHidden: 'logist', tmSyncMock: 'logist' }[name] || 'owner';
    const emptyBoard = ['boardEmpty', 'unitsEmpty', 'pointsEmpty', 'requestNewNoUnits', 'requestersNoUnits', 'requesterNoUnit'].includes(name);
    const req = (n, unit, status, over = {}) => ({
        id: 'q' + n, org_id: 'o1', number: n, unit_id: unit, created_by: 'ur', cargo: 'Wheat', qty_t: 25, from_point_id: 'p1', to_point_id: 'p3', from_text: null, to_text: null,
        wanted_at: iso(20), duration_h: 8, priority: 'normal', note: null, status, vehicle_id: null, trailer_id: null, driver_id: null, vehicle_label: null, trailer_label: null, driver_name: null,
        trip_id: null, cancel_reason: null, accepted_at: null, assigned_at: null, started_at: null, done_at: null, cancelled_at: null, created_at: iso(-30), updated_at: iso(-1), ...over,
    });
    const assigned = { vehicle_id: 'v1', vehicle_label: 'AA 1111 AA', trailer_label: 'AA 9999 XX', driver_name: 'Ivan Ivanenko' };
    const units = emptyBoard ? [] : [
        { id: U1, org_id: 'o1', name: 'North Agro', kind: 'agro', cost_center: 'CC-1', archived: false },
        { id: U2, org_id: 'o1', name: 'Central Elevator', kind: 'elevator', cost_center: null, archived: false },
        { id: U3, org_id: 'o1', name: 'Livestock', kind: 'livestock', cost_center: null, archived: true },
    ];
    const points = name === 'pointsEmpty' ? [] : [
        { id: 'p1', org_id: 'o1', unit_id: U1, name: 'Field 12', kind: 'field', lat: 50.45, lng: 30.52, crop: 'wheat', area_ha: 120.5, archived: false },
        { id: 'p2', org_id: 'o1', unit_id: U2, name: 'Elevator warehouse', kind: 'warehouse', lat: null, lng: null, crop: null, area_ha: null, archived: false },
        { id: 'p3', org_id: 'o1', unit_id: null, name: 'Shared elevator', kind: 'elevator', lat: null, lng: null, crop: null, area_ha: null, archived: true },
    ];
    const requests = emptyBoard ? [] : [
        req(1, U1, 'new', { priority: 'urgent', wanted_at: iso(-3), note: 'Be at the gate by 10' }),
        req(2, U1, 'new', { cargo: 'Sunflower', qty_t: 18.5, created_by: 'ur' }),
        req(3, U2, 'new', { priority: 'high', cargo: 'Corn', wanted_at: iso(30), created_by: 'other' }),
        req(4, U1, 'accepted', { cargo: 'Barley', accepted_at: iso(-2) }),
        req(5, U2, 'assigned', { ...assigned, cargo: 'Rapeseed', assigned_at: iso(-4), wanted_at: iso(2), trip_id: 'tr1' }),
        req(6, U1, 'in_progress', { ...assigned, cargo: 'Wheat', started_at: iso(-1), wanted_at: iso(-2) }),
        req(7, U3, 'done', { ...assigned, cargo: 'Silage', done_at: iso(-1), wanted_at: iso(-6) }),
        req(8, U3, 'done', { cargo: 'Old grain', done_at: iso(-72), wanted_at: iso(-80) }),
        req(9, U1, 'cancelled', { cancelled_at: iso(-5), cancel_reason: 'Not needed', cargo: 'Cancelled' }),
        req(10, U1, 'new', { from_point_id: null, from_text: 'Farm yard', to_point_id: null, to_text: 'Port', duration_h: 6.5, qty_t: null }),
    ];
    const log = [
        { id: 1, request_id: 'q5', at: iso(-10), from_status: null, to_status: 'new', note: null },
        { id: 2, request_id: 'q5', at: iso(-6), from_status: 'new', to_status: 'accepted', note: null },
        { id: 3, request_id: 'q5', at: iso(-4), from_status: 'accepted', to_status: 'assigned', note: 'Truck and driver assigned' },
        { id: 4, request_id: 'q9', at: iso(-5), from_status: 'new', to_status: 'cancelled', note: 'Not needed' },
    ];
    const requesters = ['requestersEmpty', 'requestersNoUnits'].includes(name) ? [] : [
        { user_id: 'r1', email: 'ivan@agro.ua', full_name: 'Ivan Petrenko', unit_ids: [U1], created_at: iso(-100) },
        { user_id: 'r2', email: 'olena@agro.ua', full_name: null, unit_ids: [U1, U2], created_at: iso(-50) },
    ];
    const invites = ['requestersEmpty', 'requestersNoUnits'].includes(name) ? [] : [
        { id: 'i1', email: 'new@agro.ua', unit_ids: [U2], status: 'sent', expires_at: iso(100) },
        { id: 'i2', email: 'old@agro.ua', unit_ids: [U1], status: 'expired', expires_at: iso(-10) },
        { id: 'i3', email: 'gone@agro.ua', unit_ids: [U1], status: 'revoked', expires_at: iso(-10) },
        { id: 'i4', email: 'ok@agro.ua', unit_ids: [U1], status: 'accepted', expires_at: iso(-10) },
    ];
    const vehicles = [{ id: 'v1', label: 'AA 1111 AA' }, { id: 'v2', label: 'AA 2222 AA' }];
    const tmEmpty = ['tmOverviewEmpty', 'tmNoSources', 'tmMappingEmpty'].includes(name);
    const sources = name === 'tmNoSources' ? [] : [
        { id: 's1', kind: 'agrocontrol_mock', name: null, status: 'ok', last_sync_at: '2026-11-17T08:30:00Z' },
        { id: 's2', kind: 'file_import', name: null, status: 'ok', last_sync_at: null },
        { id: 's3', kind: 'agrocontrol_api', name: null, status: 'ok', last_sync_at: null },
    ];
    const summary = tmEmpty ? [] : [
        { ref: 'AA1111AA', vehicle_id: 'v1', unit_id: U1, days: 5, mileage_km: 812.4, fuel_used_l: 301.2, idle_minutes: 185, engine_hours: 22.5, drain_count: 2, drain_l: 140, refuel_l: 400 },
        { ref: 'BB0000BB', vehicle_id: null, unit_id: null, days: 2, mileage_km: 0, fuel_used_l: null, idle_minutes: null, engine_hours: null, drain_count: 0, drain_l: 0, refuel_l: 0 },
    ];
    const drains = tmEmpty ? [] : [
        { vehicle_id: 'v1', ref: 'AA1111AA', ts: '2026-11-10T07:15:00Z', liters: 85.5, location: 'Field 12' },
        { vehicle_id: null, ref: 'BB0000BB', ts: '2026-11-11T09:00:00Z', liters: 54, location: null },
    ];
    const unmappedReports = name === 'tmMappingEmpty' ? [] : [{ external_vehicle_ref: 'КА 7777 ВВ', date: '2026-11-01' }, { external_vehicle_ref: 'КА 7777 ВВ', date: '2026-11-02' }, { external_vehicle_ref: 'XX9', date: '2026-11-02' }];
    const unmappedEvents = name === 'tmMappingEmpty' ? [] : [{ external_vehicle_ref: 'XX9', ts: '2026-11-02T10:00:00Z' }];
    const tables = {
        fleet_requests: requests, org_units: units, org_points: points, fleet_request_log: log, org_unit_members: [{ unit_id: U1, user_id: 'ur' }, { unit_id: U1, user_id: 'r1' }],
        telematics_sources: sources, telematics_templates: [{ kind: 'fuel_events', mapping: { ts: 'Дата й час', ref: 'Держномер' } }], telematics_vehicle_units: [{ vehicle_id: 'v1', unit_id: U1 }],
        telematics_reports: unmappedReports, telematics_fuel_events: unmappedEvents,
    };
    const builder = (table) => {
        let rows = (tables[table] || []).slice();
        const q = {
            select: () => q, order: () => q, limit: () => q, is: () => q, in: () => q,
            eq: (col, val) => { rows = rows.filter((r) => !(col in r) || r[col] === val); return q; },
            insert: (payload) => { window.__rpcCalls.push(['insert:' + table, payload]); return q; },
            update: (payload) => { window.__rpcCalls.push(['update:' + table, payload]); return q; },
            then: (ok, fail) => Promise.resolve({ data: rows, error: name === 'boardError' && table === 'fleet_requests' ? { message: 'OWN_FLEET_FORBIDDEN' } : null }).then(ok, fail),
        };
        return q;
    };
    const failed = { requestersError: 'own_fleet_requesters_list' };
    const rpc = {
        kp_vehicles_list: () => (['tmSyncMockNoCars', 'tmMappingNoCars'].includes(name) ? [] : vehicles).map((v, i) => ({ ...v, make_model: i ? null : 'DAF XF' })),
        kp_trailers_list: () => [{ id: 't1', plate: 'AA 9999 XX', make_model: 'Schmitz' }],
        kp_driver_list: () => [{ id: 'd1', full_name: 'Ivan Ivanenko' }],
        fleet_request_conflicts: () => (name === 'cardAssignConflict' ? [{ kind: 'vehicle', number: 5, wanted_at: iso(2) }, { kind: 'driver', number: 6, wanted_at: iso(-2) }] : []),
        fleet_request_assign: () => ({ conflicts: name === 'cardAssignConflict' ? [{}] : [] }),
        own_fleet_requesters_list: () => requesters,
        tm_summary: () => summary,
        tm_drains: () => drains,
        tm_ensure_source: () => 's2',
        tm_import_reports: (a) => ({ added: name === 'tmImportPartial' ? 1 : 2, updated: 1, skipped: 0, unmapped: 1, n: a.p_rows.length }),
        tm_import_fuel_events: () => ({ added: 2, updated: 0, skipped: 1, unmapped: 0 }),
        tm_clear_mock: () => ({ reports: 12, events: 3 }),
    };
    const supabase = {
        from: (table) => builder(table),
        rpc: async (fn, args) => {
            window.__rpcCalls.push([fn, args]);
            if (failed[name] === fn) return { data: null, error: { message: 'OWN_FLEET_FORBIDDEN' } };
            if (name === 'cardActError' && fn === 'fleet_request_transition') return { data: null, error: { message: 'FLEET_REQUEST_BAD_TRANSITION' } };
            if (name === 'tmError' && fn === 'tm_summary') return { data: null, error: { message: 'TELEMATICS_FORBIDDEN' } };
            if (name === 'tmImportPartial' && fn === 'tm_import_reports' ) return { data: null, error: { message: 'TELEMATICS_INVALID' } };
            if (name === 'tmMapDone' && fn === 'tm_set_vehicle_map') return { data: null, error: null };
            return { data: rpc[fn] ? rpc[fn](args || {}) : null, error: null };
        },
        auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
    };
    window.tcApiFetch = async (path, init) => {
        const request = init && init.body ? JSON.parse(init.body) : {};
        window.__rpcCalls.push(['fetch:' + path, request]);
        let body = { ok: true };
        if (request.action === 'list') body = { ok: true, invites };
        if (request.action === 'create') body = name === 'requestersInviteMail' ? { ok: true, mail_sent: true } : { ok: true, mail_sent: false, link: 'https://example.com/invite/abc' };
        if (name === 'requestersInviteErrors' && request.action === 'create') return new Response(JSON.stringify({ error: 'Server says no' }), { status: 400 });
        return new Response(JSON.stringify(body), { status: 200 });
    };
    window.tcModal = name === 'tmClearMock' ? async () => ({ ok: true }) : undefined;
    const ownFleet = { org_id: 'o1', role, unit_ids: ['u1'] };
    const app = { supabase, ownFleet: name === 'notEnabled' ? null : ownFleet, user: { id: 'ur' }, go(hash) { window.__lastGo = hash; }, onCleanup() {} };

    for (const id of ['t-2c3', 't-2c2', 't-2c1', 't-2b2', 't-2b1', 'kp-toast']) document.getElementById(id)?.remove();
    const box = document.createElement('div');
    box.id = 't-2c3';
    document.body.append(box);
    const wait = () => new Promise((r) => setTimeout(r, 120));
    const settle = async (n = 3) => { for (let i = 0; i < n; i += 1) await wait(); };
    const click = (selector) => { const el = box.querySelector(selector); if (!el) throw new Error('немає ' + selector); el.click(); };
    const set = (el, value, type = 'input') => { el.value = value; el.dispatchEvent(new Event(type, { bubbles: true })); };
    const pick = async (fileName, content) => {
        const input = box.querySelector('#kpt-file');
        const dt = new DataTransfer();
        dt.items.add(new File([content], fileName, { type: fileName.endsWith('.csv') ? 'text/csv' : 'application/octet-stream' }));
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await settle(3);
    };
    const REPORTS = 'Дата;Держномер;Пробіг, км;Пальне, л;Простій;Мотогодини\n05.11.2026;AA1111AA;120,5;45,2;1:30;6\n06.11.2026;BB0000BB;100;30;45;2\n';
    const REPORTS_BAD = 'Дата;Держномер;Пробіг, км;Пальне, л;Простій;Мотогодини\n05.11.2026;AA1111AA;abc;45,2;1:30;6\n32.13.2026;;100;x;aa;-1\n;;;;;\n06.11.2026;BB0000BB;100;30;45;2\n';
    const FUEL = 'Дата й час;Держномер;Літри;Тип;Місце\n05.11.2026 08:15;AA1111AA;120;Заправка;АЗС Окко\n06.11.2026 23:10;BB0000BB;54,5;Злив;Поле\n07.11.2026;AA1111AA;10;;\n';
    const FUEL_BAD = 'Дата й час;Держномер;Літри;Тип;Місце\nbad;AA1111AA;0;Інше;\n;;;;\n';

    const tabFor = { boardList: 'list', units: 'units', points: 'points' }[name];
    const tm = name.startsWith('tm');
    const route = tm ? { view: 'own-fleet', sub: 'telematics' } : { view: 'own-fleet', sub: tabFor };
    const card = {
        requestNew: ['request', null], requestNewErrors: ['request', null], requestNewNoUnits: ['request', null], requestNewRequester: ['request', null], requestNewSubmit: ['request', null],
        cardNew: ['request', 'q2'], cardNewCancelPanel: ['request', 'q2'], cardNewCancelEmpty: ['request', 'q2'], cardAccepted: ['request', 'q4'], cardAssign: ['request', 'q4'], cardAssignConflict: ['request', 'q4'], cardAssignConflictDone: ['request', 'q4'],
        cardAssignEmpty: ['request', 'q4'], cardAssigned: ['request', 'q5'], cardInProgress: ['request', 'q6'], cardDone: ['request', 'q7'], cardCancelled: ['request', 'q9'], cardNotFound: ['request', 'nope'],
        cardRequesterOwn: ['request', 'q2'], cardActError: ['request', 'q2'],
        unitNew: ['unit', null], unitNewErrors: ['unit', null], unitCard: ['unit', U1], unitCardInvite: ['unit', U1], unitCardInviteErrors: ['unit', U1], unitCardLogist: ['unit', U1], unitNotFound: ['unit', 'nope'], unitNoRight: ['unit', U1],
        pointNew: ['point', null], pointNewErrors: ['point', null], pointNewBadCoords: ['point', null], pointCard: ['point', 'p1'], pointNotFound: ['point', 'nope'], pointNoRight: ['point', 'p1'],
    }[name];
    if (name.startsWith('requesters')) box.append(V.renderRequestersBlock(app));
    else if (card) box.append(V.renderOwnFleetCard(app, card[0], card[1]));
    else box.append(V.renderOwnFleet(app, route));
    await settle(4);

    if (name === 'boardFiltered') { const [, prio] = box.querySelectorAll('.kpof-filters select'); set(prio, 'urgent', 'change'); await settle(); }
    if (name === 'boardList') { /* дошка → список: вкладка «Заявки» */ }
    if (name === 'requestNewErrors') { box.querySelector('form').requestSubmit(); }
    if (name === 'requestNewSubmit') {
        set(box.querySelector('[id^="kpof-cargo"]'), 'Wheat 3');
        box.querySelector('[id^="kpof-from"]').value = 'p1'; box.querySelector('[id^="kpof-to"]').value = 'p2';
        box.querySelector('form').requestSubmit(); await settle(2);
    }
    if (name === 'cardNewCancelPanel' || name === 'cardNewCancelEmpty') { click('.btn-danger'); await settle(1); if (name === 'cardNewCancelEmpty') { box.querySelector('.kpof-panel .btn-danger').click(); await settle(1); } }
    if (name.startsWith('cardAssign')) {
        click('[data-act="assigned-assign"]'); await settle(3);
        if (name !== 'cardAssignEmpty') {
            const [veh, , drv] = box.querySelectorAll('.kpof-panel select');
            set(veh, 'v1', 'change'); set(drv, 'd1', 'change'); await settle(2);
        }
        if (name === 'cardAssignConflictDone') box.querySelector('.kpof-panel .btn-primary').click();
        if (name === 'cardAssignEmpty') box.querySelector('.kpof-panel .btn-primary').click();
        await settle(2);
    }
    if (name === 'cardActError') { click('[data-act="accepted"]'); await settle(2); }
    if (name === 'unitNewErrors' || name === 'pointNewErrors') click('.btn-primary');
    if (name === 'pointNewBadCoords') { set(box.querySelector('[id^="kpof-p-name"]'), 'Pt'); set(box.querySelector('[id^="kpof-p-lat"]'), '50'); click('.btn-primary'); }
    if (name === 'unitCardInvite' || name === 'unitCardInviteErrors') {
        await settle(2);
        const email = box.querySelector('.kpof-invite-row input');
        if (name === 'unitCardInvite') { set(email, 'x@agro.ua'); } else { /* порожньо */ }
        box.querySelector('.kpof-invite-row .btn').click(); await settle(3);
    }
    if (name === 'requestersEdit') { click('[data-act="edit-units"]'); await settle(3); }
    if (name.startsWith('requestersInvite')) {
        if (name !== 'requestersInviteNoEmail') set(box.querySelector('input[type="email"]'), 'z@agro.ua');
        if (name !== 'requestersInviteNoEmail' && name !== 'requestersInviteNoUnit') box.querySelector('.kpof-invite input[type="checkbox"]').checked = true;
        click('[data-act="invite"]'); await settle(3);
    }
    if (name === 'tmOverviewMock') { const c = box.querySelector('#kpt-show-mock'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); await settle(3); }
    if (name === 'tmBadPeriod') { const [from] = box.querySelectorAll('.kpt-filters input[type="date"]'); set(from, '2030-01-01', 'change'); await settle(2); }
    if (name === 'tmSyncMock' || name === 'tmSyncMockNoCars') { click('[data-act="sync-mock"]'); await settle(4); }
    if (name === 'tmClearMock') { click('[data-act="clear-mock"]'); await settle(3); }
    if (name.startsWith('tmMapping') || name === 'tmMapDone') {
        click('[data-mode="mapping"]'); await settle(1);
        if (name === 'tmMapDone') { const sel = box.querySelector('tr[data-ref] select'); set(sel, 'v1', 'change'); click('[data-act="map"]'); await settle(3); }
    }
    if (name.startsWith('tmImport')) {
        click('[data-mode="import"]'); await settle(1);
        if (name === 'tmImportReports' || name === 'tmImportRun' || name === 'tmImportNoMapping' || name === 'tmImportPartial') await pick('report.csv', name === 'tmImportNoMapping' ? 'A;B\n1;2\n' : REPORTS);
        if (name === 'tmImportErrors') await pick('report.csv', REPORTS_BAD);
        if (name === 'tmImportFuel' || name === 'tmImportRunFuel') { const kind = box.querySelector('#kpt-kind'); set(kind, 'fuel_events', 'change'); await pick('fuel.csv', FUEL); }
        if (name === 'tmImportBadType') await pick('report.txt', 'x');
        if (name === 'tmImportEmpty') await pick('report.csv', '');
        if (name === 'tmImportBroken') await pick('report.xlsx', 'not a zip');
        if (name === 'tmImportNoMapping') { const sels = [...box.querySelectorAll('.kpt-map select')]; for (const s of sels) set(s, '', 'change'); await settle(1); }
        if (name === 'tmImportRun' || name === 'tmImportRunFuel' || name === 'tmImportPartial' || name === 'tmImportNoMapping') { click('[data-act="import"]'); await settle(4); }
        if (name === 'tmImportErrors') { click('[data-act="import"]'); await settle(4); }
        if (name === 'tmImportPartial') { /* другий виклик RPC падає, але пачка одна — перший успіх */ }
    }
    if (name === 'tmOverviewEmpty' || name === 'tmNoSources') { /* лише початковий стан */ }
    await settle(2);
}

export function fieldValues2c3() {
    const values = [...document.querySelectorAll('#t-2c3 input, #t-2c3 select, #t-2c3 textarea')].map((el) => (el.tagName === 'SELECT' ? (el.selectedOptions[0] ? el.selectedOptions[0].textContent : '')
        : el.type === 'checkbox' ? String(el.checked) : el.type === 'file' ? '' : el.value));
    const toast = document.getElementById('kp-toast');
    return [...values, '### toast', ...(toast ? [toast.textContent] : []), '### go', String(window.__lastGo || '')];
}

// Тексти чистих функцій модулів фази (помилки, підписи, розбір файлів).
export async function messages2c3() {
    const V = window.__kp.views;
    const { ownFleetLib: O, tmSummaryLib: S, tmImportLib: I, tmAdapterLib: A, tmApiLib: P, tmParseLib: R, tmXlsxLib: X } = window.__kp.libs;
    const out = [];
    const add = (key, value) => out.push(key + ': ' + JSON.stringify(value));
    const thrown = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
    add('statuses', O.STATUS_LABELS);
    add('priorities', O.PRIORITY_LABELS);
    add('unitKinds', O.UNIT_KINDS);
    add('pointKinds', O.POINT_KINDS);
    add('roles', Object.entries(O.OWN_FLEET_ROLE_LABELS));
    const r = (status, extra = {}) => ({ status, created_by: 'ur', ...extra });
    add('actionsOwner', ['new', 'accepted', 'assigned', 'in_progress', 'done'].map((s) => O.nextActions(r(s), 'owner', 'x').map((a) => a.to + ':' + a.label)));
    add('actionsRequester', [O.nextActions(r('new'), 'requester', 'ur').map((a) => a.label), O.nextActions(r('new'), 'requester', 'zz'), O.nextActions(r('accepted'), 'requester', 'ur')]);
    add('route', [O.routeText({ from_point_id: 'p1', to_text: 'Port' }, [{ id: 'p1', name: 'Field' }]), O.routeText({}, [])]);
    const codes = ['OWN_FLEET_FORBIDDEN', 'FLEET_REQUEST_NOT_FOUND', 'FLEET_REQUEST_BAD_TRANSITION', 'FLEET_REQUEST_REASON_REQUIRED', 'FLEET_REQUEST_USE_ASSIGN', 'FLEET_REQUEST_BAD_ASSIGNMENT',
        'FLEET_REQUEST_TRAILER_ARCHIVED', 'FLEET_REQUEST_BAD_TRIP', 'REQUESTER_WORKS_ELSEWHERE', 'REQUESTER_IS_MEMBER', 'FLEET_REQUEST_BAD_POINT', 'FLEET_REQUEST_INVALID', 'OWN_FLEET_UNIT_NOT_IN_ORG',
        'OWN_FLEET_RESPONSIBLE_NOT_MEMBER', 'REQUESTER_LIMIT', 'REQUESTER_INVITE_NOT_FOUND', 'REQUESTER_INVITE_USED', 'INVITE_EMAIL_MISMATCH', 'org_units_name_uq', 'violates check constraint', 'zzz', ''];
    add('errors', codes.map((c) => O.ownFleetErrorText({ message: c })));
    add('errorsNull', O.ownFleetErrorText(null));
    add('when', [O.fmtWhen('2026-11-04T12:30:00Z'), O.fmtWhen(null), O.fmtWhen('bad')]);
    const tcodes = ['TELEMATICS_FORBIDDEN', 'TELEMATICS_SOURCE_NOT_FOUND', 'TELEMATICS_TOO_MANY_ROWS', 'TELEMATICS_VEHICLE_NOT_FOUND', 'TELEMATICS_UNIT_NOT_FOUND', 'TELEMATICS_INVALID', 'zzz'];
    add('tmErrors', [...tcodes.map((c) => S.telematicsErrorText({ message: c })), S.telematicsErrorText(null), S.telematicsErrorText({ code: 'NOT_CONNECTED', message: P.apiNotConnected() })]);
    add('tmNumbers', [S.fmtNum(1234.56), S.fmtNum(null), S.fmtNum(5, 0), S.fmtMinutes(185), S.fmtMinutes(5), S.fmtMinutes(null), S.litersPer100(100, 30), S.litersPer100(0, 3)]);
    add('summaryRow', S.summaryRow({ ref: 'A', vehicle_id: 'v1', unit_id: 'u1', days: 2, mileage_km: 10, fuel_used_l: 5, idle_minutes: 1, engine_hours: 2, drain_count: 1, drain_l: 3, refuel_l: 4 }, [{ id: 'v1', label: 'Car' }], [{ id: 'u1', name: 'Unit' }]));
    add('sourceKinds', A.SOURCE_KINDS);
    add('adapterErrors', [await thrown(() => A.createAdapter('file_import', {})), await thrown(() => A.createAdapter('agrocontrol_api', {}).fetchReports()), P.apiNotConnected()]);
    add('importKinds', I.IMPORT_KINDS);
    add('fields', Object.fromEntries(Object.entries(I.FIELDS).map(([k, list]) => [k, list.map((f) => f.key + ':' + f.label + ':' + Boolean(f.required))])));
    add('missing', [I.missingRequired('reports', {}), I.missingRequired('fuel_events', { ts: 'a' }), I.missingRequired('reports', { date: 'a', ref: 'b' })]);
    const rec = (line, ...cells) => ({ line, cells });
    const head = rec(1, 'Дата', 'Держномер', 'Пробіг', 'Пальне', 'Простій', 'Мотогодини');
    const mapR = { date: 'Дата', ref: 'Держномер', mileage: 'Пробіг', fuel: 'Пальне', idle: 'Простій', engine: 'Мотогодини' };
    add('buildReports', I.buildReportRows([head, rec(2, '05.11.2026', 'AA1', '10,5', '3', '1:30', '2'), rec(3, 'x', '', 'a', 'b', 'c', '-1'), rec(4, '', 'AA' + 'B'.repeat(41), '', '', '', ''), rec(5), rec(6, '2026-11-05', 'AA1', '1', '1', '2', '3')], mapR, { idleUnit: 'h' }));
    const headF = rec(1, 'Дата й час', 'Держномер', 'Літри', 'Тип', 'Місце');
    const mapF = { ts: 'Дата й час', ref: 'Держномер', liters: 'Літри', kind: 'Тип', location: 'Місце' };
    add('buildFuel', I.buildFuelRows([headF, rec(2, '05.11.2026 08:15', 'AA1', '100', 'Заправка', 'АЗС'), rec(3, 'x', '', '', 'Інше', ''), rec(4, '', 'AA1', '0', '', ''), rec(5, '06.11.2026', 'AA1', '5', '', ''), rec(6, '06.11.2026', 'AA1', '5', 'злив', '')], mapF, {}));
    add('buildFuelDefault', I.buildFuelRows([headF, rec(2, '06.11.2026', 'AA1', '5', '', '')], mapF, { defaultKind: 'refuel' }));
    add('guess', [I.guessMapping('reports', ['Date', 'Plate', 'Distance', 'Fuel', 'Idle', 'Engine hours']), I.guessMapping('fuel_events', ['Час', 'Транспорт', 'Обсяг', 'Подія', 'Адреса'])]);
    add('template', [I.applyTemplate('reports', { date: 'Дата', ref: 'Держномер' }, ['Дата', 'Держномер', 'X']), I.applyTemplate('reports', { date: 'Нема' }, ['Date', 'Plate'])]);
    add('partial', I.partialImportText(3, 10));
    add('parse', [R.parseNumber('1 234,5'), R.parseNumber('1.2E+3'), R.parseNumber('abc'), R.parseNumber(''), R.parseDate('31.12.2025'), R.parseDate('45000'), R.parseDate('x'),
        R.parseDateTime('2025-12-31 08:15'), R.parseDateTime('2025-12-31T08:15:00Z'), R.parseDateTime('99.99.2025'), R.parseIdleMinutes('1:30'), R.parseIdleMinutes('0,0625'), R.parseIdleMinutes('2', 'h'), R.parseIdleMinutes('x'),
        R.parseEventKind('Заправка'), R.parseEventKind('Злив'), R.parseEventKind('drain'), R.parseEventKind('?'), R.parseEventKind('')]);
    add('xlsx', [await thrown(() => X.readXlsx(new Uint8Array([1, 2, 3]))), await thrown(() => X.readXlsx(new Uint8Array(30 * 1048576 + 1))), X.badFileText()]);
    const file = (name, content, type = '') => new File([content], name, { type });
    add('readFile', [await thrown(() => V.readReportFile(file('a.txt', 'x'))), await thrown(() => V.readReportFile(file('a.csv', 'a;"b'))), await thrown(() => V.readReportFile(file('a.xlsx', 'zz')))]);
    return out;
}

export async function snapshot2c3(page) {
    await page.clock.setFixedTime(new Date(NOW));
    const out = {};
    for (const name of SCREENS) {
        await page.evaluate(mount2c3, [name]).catch((e) => { throw new Error(name + ': ' + e.message); });
        out[name] = [...await serializeDom(page, ['#t-2c3']), '### values', ...await page.evaluate(fieldValues2c3), '### calls', JSON.stringify(await page.evaluate(() => window.__rpcCalls))];
    }
    out.messages = await page.evaluate(messages2c3);
    return out;
}
