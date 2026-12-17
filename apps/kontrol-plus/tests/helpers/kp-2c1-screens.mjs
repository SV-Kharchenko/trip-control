// Екрани фази 2c-1 (дашборд, автопарк, водії, GPS і карта, статистика, звіт) у браузерному харнесі kp-app.mjs
// з фіктивними app / Supabase / API і фіксованим часом. Використовують golden uk-DOM і en-тести.
import { serializeDom } from './kp-app.mjs';
import { makeRows } from './dashboard-fixture.mjs';
import { OCT } from './report-fixture.mjs';

export const NOW = '2026-11-18T10:00:00Z';

export const SCREENS = [
    'dash', 'dashReadOnly', 'dashLogist', 'dashEmpty', 'dashError', 'dashBadPeriod',
    'cars', 'carsEmpty', 'trailers', 'carNew', 'carCard', 'carErrors', 'trailerNew', 'trailerCard', 'trailerErrors', 'trailerInactive',
    'drivers', 'driversEmpty', 'driverNew', 'driverCard', 'driverErrors', 'driverNoDetails',
    'gps', 'gpsSynced', 'gpsFiltered', 'gpsNotConnected', 'gpsAgro', 'gpsDirector', 'gpsLogist', 'gpsMapSearch', 'gpsMapError',
    'stats', 'statsBadPeriod',
    'report', 'reportVehicle', 'reportDirection', 'reportEmpty', 'reportBadPeriod', 'reportDebts',
];

// Увесь код нижче виконується в сторінці (функція Playwright): мережі й входу немає.
export async function mount2c1([name, rows, oct]) {
    const V = window.__kp.views;
    const empty = ['dashEmpty', 'carsEmpty', 'driversEmpty', 'reportEmpty'].includes(name);
    const role = { dashReadOnly: 'director', dashLogist: 'logist', gpsDirector: 'director', gpsLogist: 'logist' }[name] || 'owner';
    for (const key of Object.keys(localStorage)) if (/^kp[.-]/.test(key)) localStorage.removeItem(key);

    const vehicles = [
        { id: 'v1', label: 'AA0001KA', make_model: 'DAF XF 480', vehicle_type: 'tractor unit', length_m: 16.5, width_m: 2.55, height_m: 4, tare_t: 7.5, max_mass_t: 18, default_driver_id: 'dr1', service_on: '2026-11-01', oscpv_on: '2026-12-01', kasko_on: null, green_card_on: null, inspection_on: '2027-03-01', tachograph_on: null },
        { id: 'v2', label: 'BC5678CE', make_model: '', vehicle_type: '', default_driver_id: null, service_on: '2026-12-01' },
        { id: 'v3', label: 'CE9999AA', make_model: 'MAN TGX', service_on: null },
    ];
    const trailers = [
        { id: 'tr1', plate: 'BB0000BB', make_model: 'Krone SD', type: 'тент', capacity_t: 24, volume_m3: 92, tare_t: 7, max_mass_t: 39, active: true, vehicle_ids: ['v1'], vehicle_labels: ['AA0001KA'], service_on: null, oscpv_on: '2026-11-20' },
        { id: 'tr2', plate: 'BB1111BB', make_model: '', type: 'зерновоз', capacity_t: 20, tare_t: 8, max_mass_t: 39, active: false, vehicle_ids: [], vehicle_labels: [], service_on: null },
    ];
    const drivers = [
        { id: 'dr1', full_name: 'Ivan Petrenko', license_no: 'ABC123', active: true },
        { id: 'dr2', full_name: 'Petro Sydorenko', license_no: null, active: false },
    ];
    const units = [
        { id: 'u1', name: 'AA0001KA DAF', external_id: '101', active: true, vehicle_id: 'v1', vehicle_label: 'AA0001KA' },
        { id: 'u2', name: 'BC5678CE John Deere', external_id: '102', active: true, vehicle_id: null, vehicle_label: null },
        { id: 'u3', name: 'Unit 3', external_id: '103', active: false, vehicle_id: null, vehicle_label: null },
    ];
    const kinds = [{ id: 'u1', kind: 'truck', kind_manual: false }, { id: 'u2', kind: 'tractor', kind_manual: true }, { id: 'u3', kind: null, kind_manual: false }];
    const integration = name === 'gpsNotConnected' ? [] : [
        { id: 'i1', provider: 'wialon', status: name === 'gpsDirector' ? 'error_auth' : 'active', host_kind: 'hosting', api_host: 'hst-api.wialon.com', provider_account: 'demo', units_total: 3, token_hint: '••••1234', last_checked_at: '2026-11-18T09:55:00Z', last_ok_at: '2026-11-18T09:55:00Z', last_error_code: name === 'gpsDirector' ? 'invalid_token' : null },
        { id: 'i2', provider: 'agrocontrol', status: 'pending', host_kind: null, api_host: null, provider_account: null, units_total: null, token_hint: '••••9999', last_checked_at: '2026-11-18T07:00:00Z', last_error_code: 'not_configured' },
    ];
    const calcs = empty ? [] : [
        { trip_date: '2026-11-03', created_at: '2026-11-03T08:00:00Z', distance_km: 1250, revenue: 64000, profit: 14000, status: 'done' },
        { trip_date: '2026-10-10', created_at: '2026-10-10T08:00:00Z', distance_km: 800, revenue: 1450000, profit: 280000, status: 'accepted' },
        { trip_date: '2026-07-10', created_at: '2026-07-10T08:00:00Z', distance_km: 300, revenue: 900, profit: -100, status: 'done' },
    ];
    const debts = [
        { client_id: 'c1', client_name: 'Zerno Trade', currency: 'UAH', invoices: 3, debt: 60000, overdue: 45000, overdue_days: 48, oldest_due: '2026-10-01' },
        { client_id: 'c2', client_name: 'Agro Demo', currency: 'USD', invoices: 1, debt: 900, overdue: 900, overdue_days: 1, oldest_due: null },
    ];
    const dashRows = empty ? [] : rows;
    const live = dashRows.filter((r) => r.status !== 'cancelled');
    const sum = (key) => live.reduce((s, r) => s + Number(r[key] || 0), 0);
    const rpc = {
        registry_totals: ({ p_filters: f }) => {
            if (f.status) return [{ total_count: 5 }];
            if (f.to && f.to < '2026-11-01') return [{ total_count: 8, cancelled_count: 1, revenue: 150000, profit_plan: 30000, profit_fact: 32000 }];
            return [{ total_count: dashRows.length, cancelled_count: dashRows.length - live.length, revenue: sum('revenue'), profit_plan: sum('profit'), profit_fact: sum('profit') + 900, fact_count: 3 }];
        },
        registry_list: ({ p_offset, p_limit }) => dashRows.slice(p_offset, p_offset + p_limit),
        registry_documents: ({ p_calcs }) => p_calcs.map((id, i) => ({ calculation_id: id, contract_id: i % 2 ? 'k1' : null, contract_status: i % 4 === 1 ? 'draft' : 'signed', docs: i % 3 === 0 ? [] : [{ kind: 'act', status: 'issued' }] })),
        kp_client_debts: () => (empty ? [] : debts),
        kp_unpaid_invoices_count: () => 4,
        kp_vehicles_list: () => (empty ? [] : vehicles),
        kp_trailers_list: () => (empty ? [] : trailers),
        kp_driver_list: () => (empty ? [] : drivers),
        kp_driver_details_get: () => [{ phone: '+380671234567', passport: 'AA123456', ipn: '1234567890', address: 'Kyiv, 1' }],
        gps_units: () => units,
        report_plan_fact: () => (empty ? [] : name === 'reportDirection' ? [{ ...oct[0], group_key: 'none', group_label: 'No template' }] : oct),
    };
    const tables = {
        gps_integrations: integration, gps_vehicles: kinds, fleet_vehicles: vehicles, calculations: calcs,
        gps_groups: [{ id: 'g1', name: 'North', source: 'wialon' }], gps_group_members: [{ group_id: 'g1', gps_vehicle_id: 'u1' }],
    };
    const builder = (data) => {
        const q = {
            select: () => q, order: () => q, limit: () => q, insert: () => q, update: () => q, delete: () => q, eq: () => q, in: () => q, gte: () => q,
            range: () => q, single: () => q, maybeSingle: () => q,
            then: (ok, fail) => Promise.resolve({ data: data || [], error: null }).then(ok, fail),
        };
        return q;
    };
    const supabase = {
        from: (table) => builder(tables[table]),
        rpc: async (fn, args) => {
            if (name === 'dashError') return { data: null, error: { code: '500', message: 'boom' } };
            if (name === 'driverNoDetails' && fn === 'kp_driver_details_get') return { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
            return { data: rpc[fn] ? rpc[fn](args || {}) : [], error: null };
        },
        auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
    };
    const mapVehicles = [
        { gps_vehicle_id: 'u1', plate: 'AA0001KA', unit_name: 'AA0001KA DAF', linked: true, kind: 'truck', lat: 50.45, lon: 30.52, speed: 62, last_pos_at: '2026-11-18T09:58:00Z', no_signal: false, order: { route_from: 'Lviv', route_to: 'Odesa', client_name: 'Zerno Trade', trip_date: '2026-11-18' }, more_orders: 1 },
        { gps_vehicle_id: 'u2', plate: null, unit_name: 'BC5678CE John Deere', linked: false, kind: 'tractor', kind_manual: true, lat: 49.8, lon: 24.0, speed: 0, last_pos_at: '2026-11-17T07:00:00Z', no_signal: true },
        { gps_vehicle_id: 'u4', plate: 'CE9999AA', unit_name: 'CE9999AA', linked: true, kind: null, lat: null, lon: null, speed: null, last_pos_at: null, no_signal: true, order: null },
    ];
    window.tcApiFetch = async (path) => {
        const route = path.split('/').pop();
        let status = 200;
        let body = { ok: true };
        if (route === 'positions') {
            body = name === 'gpsNotConnected'
                ? { integration_status: 'not_connected', vehicles: [] }
                : { integration_status: name === 'gpsMapError' ? 'error' : 'active', refreshed: true, vehicles: mapVehicles, sync: { last_ok_at: '2026-11-18T09:55:00Z' } };
            if (name === 'gpsMapError') Object.assign(body, { refreshed: false, refresh_error: 'Wialon не відповів вчасно (ліміт 8 с). Показано останні відомі дані.', refresh_error_code: 'timeout' });
        }
        if (route === 'sync-units') body = { ok: true, counts: { total: 3, added: 1, deactivated: 0 }, groups: { synced: false, total: null, error: 'groups_store', message: 'Не вдалося зберегти групи Wialon. Юніти оновлено, групи — без змін.' }, units: [{ id: 'u2', suggested_vehicle_id: 'v2' }] };
        return new Response(JSON.stringify(body), { status });
    };
    const app = { supabase, context: { org_id: 'o1', org_name: 'Demo', role, control_plus: true }, user: { email: 'u@example.com', user_metadata: {} }, canWrite: true, canDelete: true, go() {}, openSite() {}, onPlanLost() {}, onCleanup() {}, closeWindow() {} };

    for (const id of ['t-2b2', 't-2b1', 't-2c1', 'kp-toast']) document.getElementById(id)?.remove();
    // Картки — на місці списку, а не вікном (вікна відкриває міст).
    window.kpWindowsOn = () => false;
    const box = document.createElement('div');
    box.id = 't-2c1';
    document.body.append(box);
    const wait = () => new Promise((r) => setTimeout(r, 150));
    const settle = async (n = 3) => { for (let i = 0; i < n; i += 1) await wait(); };
    const button = (...texts) => { const all = (window.__ruOf ? texts.flatMap((t) => [t, window.__ruOf[t]]).filter(Boolean) : texts); return [...box.querySelectorAll('button')].find((b) => all.includes(b.textContent.trim())); };
    const click = (...texts) => button(...texts).click();
    const set = (el, value, type = 'input') => { el.value = value; el.dispatchEvent(new Event(type, { bubbles: true })); };
    const rowClick = async (i = 0) => { await settle(); box.querySelectorAll('.kpg-row')[i].click(); await settle(); };
    const save = () => click('Зберегти', 'Save');

    if (name.startsWith('dash')) {
        const store = { getItem: () => null, setItem() {} };
        box.append(V.renderDashboard(app, { storage: store, today: () => '2026-11-18' }));
        if (name === 'dashBadPeriod') { await settle(); click('Свій', 'Custom'); await settle(); const [from] = box.querySelectorAll('.kpd-date'); set(from, '2026-12-30', 'change'); }
    }
    if (name.startsWith('car') || name.startsWith('trailer')) {
        box.append(V.renderFleetPage(app, name.startsWith('trailer') ? 'trailers' : 'cars'));
        if (name === 'carNew' || name === 'trailerNew' || name === 'carErrors' || name === 'trailerErrors') { await settle(); click('Додати авто', 'Add vehicle', 'Додати причіп', 'Add trailer'); await settle(1); }
        if (name === 'carCard' || name === 'trailerCard') await rowClick(0);
        if (name === 'trailerInactive') await rowClick(1);
        if (name === 'carErrors') { set(box.querySelectorAll('.kpg-card input')[3], '-1'); save(); }
        if (name === 'trailerErrors') {
            const inputs = [...box.querySelectorAll('.kpg-card input')];
            for (const input of inputs) if (input.inputMode === 'decimal') set(input, '500');
            save();
        }
    }
    if (name.startsWith('driver')) {
        box.append(V.renderDrivers(app));
        if (name === 'driverNew' || name === 'driverErrors') { await settle(); click('Додати водія', 'Add driver'); await settle(1); }
        if (name === 'driverCard' || name === 'driverNoDetails') await rowClick(0);
        if (name === 'driverErrors') {
            const inputs = [...box.querySelectorAll('.kpg-card input')];
            set(inputs[1], '***'); set(inputs[2], '12'); set(inputs[3], 'x'); set(inputs[4], '1'); save();
        }
    }
    if (name.startsWith('gps')) {
        box.append(V.renderGps(app));
        await settle(6);
        if (name === 'gpsSynced') { click('Оновити список юнітів', 'Update unit list'); await settle(6); }
        if (name === 'gpsFiltered') { set(box.querySelector('.gps-tsearch'), 'zzzz'); await settle(3); }
        if (name === 'gpsAgro') { set(box.querySelector('#gps-provider'), 'agrocontrol', 'change'); await settle(); }
        if (name === 'gpsNotConnected') { const token = box.querySelector('#gps-token'); set(token, 'short'); box.querySelector('.gps-form').requestSubmit(); await settle(); }
        if (name === 'gps') { box.querySelector('.gps-map-item').click(); await settle(4); }
        if (name === 'gpsMapSearch') { box.querySelector('.gps-filter .gps-multi input').click(); await settle(); set(box.querySelector('.gps-filter .gps-unit-search'), 'BC'); await settle(1); box.querySelector('.gps-unit-result').click(); await settle(); set(box.querySelector('.gps-filter .gps-unit-search'), 'AA'); await settle(1); }
    }
    if (name.startsWith('stats')) {
        box.append(V.renderStats(app));
        if (name === 'statsBadPeriod') { await settle(); set(box.querySelector('#kps-from'), '2026-12-30', 'change'); }
    }
    if (name.startsWith('report')) {
        if (name === 'reportDebts') box.append(V.renderReport(app, 'debts', document.createElement('div')));
        else {
            box.append(V.renderReport(app));
            await settle();
            if (name === 'reportVehicle') click('Авто', 'Vehicles');
            if (name === 'reportDirection') click('Напрямки (шаблони)', 'Lanes (templates)');
            if (name === 'reportBadPeriod') set(box.querySelector('#r-from'), '2027-01-01', 'change');
        }
    }
    await settle();
    // Тайли карти — зовнішні картинки, у знімок не беремо.
    box.querySelectorAll('.leaflet-tile-pane, .leaflet-proxy').forEach((el) => el.remove());
}

export function fieldValues2c1() {
    const values = [...document.querySelectorAll('#t-2c1 input, #t-2c1 select, #t-2c1 textarea')].map((el) => (el.tagName === 'SELECT' ? (el.selectedOptions[0] ? el.selectedOptions[0].textContent : '') : el.value) + (el.checked ? ' [x]' : ''));
    const toast = document.getElementById('kp-toast');
    return [...values, '### toast', ...(toast ? [toast.textContent] : [])];
}

// Тексти чистих функцій модулів фази (помилки, перевірки, підписи, CSV).
export function messages2c1(oct) {
    const { dashboardLib: D, fleetLib: F, statsLib: S, reportLib: R, gpsViewLib: G, gpsMapLib: M, gpsCatalogLib: C } = window.__kp.libs;
    const out = [];
    const add = (name, value) => out.push(name + ': ' + JSON.stringify(value));
    const now = Date.parse('2026-11-18T10:00:00Z');
    add('periods', D.PERIODS.map((p) => p.value + ':' + p.label));
    add('delta', [D.fmtDelta(D.delta(110, 100)), D.fmtDelta(D.delta(9, 12)), D.fmtDelta(D.delta(1, 1)), D.fmtShort(12500), D.fmtShort(1200000), D.fmtShort(15), D.fmtSum(1234567.4), D.fmtSum(10, 'USD')]);
    add('gaps', D.docGaps([{ id: 'a', status: 'done' }], [{ calculation_id: 'a', contract_id: 'k', contract_status: 'draft', docs: [] }]));
    add('vehicleErrors', [F.validateVehicleTtn({ vehicle_type: 'x'.repeat(101), trailer_make_model: 'a\u0001', length_m: 40, tare_t: 200 }).errors, F.validateVehicleTtn({ tare_t: 9, max_mass_t: 8 }).errors]);
    add('trailerErrors', [F.validateTrailerMasses({ tare_t: 'x', max_mass_t: 101 }).errors, F.validateTrailerMasses({ tare_t: 9, max_mass_t: 8 }).errors]);
    add('capacity', [F.trailerCapacityNote('', '', ''), F.trailerCapacityNote('7,5', '39', '20'), F.trailerCapacityNote(7, 39, 32)]);
    add('badge', [F.fleetBadge({ oscpv_on: '2026-01-01' }, '2026-11-18'), F.fleetBadge({ oscpv_on: '2026-11-20' }, '2026-11-18'), F.FLEET_DOCS.map((d) => d[1])]);
    add('driverErrors', [F.validateDriver({}).errors, F.validateDriver({ full_name: 'a'.repeat(201), license_no: '**' }).errors, F.validateDriverDetails({ phone: '1', passport: '1', ipn: '1', address: 'a'.repeat(301) }).errors]);
    add('months', Array.from({ length: 12 }, (_, i) => S.monthLabel('2026-' + String(i + 1).padStart(2, '0'))));
    add('compact', [S.compactMoney(1300000), S.compactMoney(128000), S.compactMoney(900)]);
    add('totals', R.totals(oct));
    add('notes', [R.noFactNote({ missing: 1, noFactPlan: 5 }, String), R.noFactNote({ missing: 3, noFactPlan: 5 }, String), R.noFactNote({ missing: 7, noFactPlan: 5 }, String), R.reportCards(R.totals([])).hint, R.directionHint('direction', [{ group_key: 'none' }])]);
    add('csv', R.reportCsv(oct, 'Логісти'));
    add('columns', R.COLUMNS.map(R.columnTitle));
    add('gpsStatus', ['active', 'pending', 'error_auth', 'error', 'disabled', 'zz'].map((s) => G.gpsStatusLabel(s)));
    add('gpsAgo', ['', '2026-11-18T09:59:59Z', '2026-11-18T09:00:01Z', '2026-11-18T02:00:00Z', '2026-11-01T02:00:00Z'].map((t) => [G.minutesAgo(t, now), M.minutesAgoText(t, now)]));
    add('gpsProviders', [G.GPS_PROVIDERS.map((p) => p.label), G.GPS_REGIONS.map((r) => r.label), G.TOKEN_FORM_HINT, G.tokenLink({ kind: 'local', localUrl: 'x' }), G.tokenLink({ kind: 'hosting' })]);
    add('mapNotice', [
        { networkError: true }, { status: 'pending', canManage: true }, { status: 'not_connected' }, { status: 'error_auth', canManage: true }, { status: 'error_auth' },
        { status: 'active', vehicles: [], refreshError: 'x', refreshErrorCode: 'tls' }, { status: 'active', vehicles: [], customSelection: true }, { status: 'active', vehicles: [], canManage: true },
        { status: 'active', vehicles: [] }, { status: 'active', vehicles: [{ lat: 1, lon: 1 }], refreshError: 'x' }, { status: 'active', vehicles: [{}] },
    ].map((x) => M.mapStateNotice(x)));
    add('mapTexts', [M.refreshStatusText({ refreshed: true }, now), M.refreshStatusText({ next_refresh_at: '2026-11-18T10:00:30Z' }, now), M.speedText(61.6), M.speedText(null),
        M.orderText(null), M.orderText({}), M.orderShort({}), M.kindText('van'), M.kindText(null)]);
    add('sync', ['active', 'error_auth', 'error', 'pending', 'not_connected'].map((s) => M.syncStatusText({ integration_status: s, sync: { last_ok_at: '2026-11-18T09:00:00Z', last_error_code: 'tls' } }, now)));
    add('table', [C.tableCountText(5, 5, 5), C.tableCountText(3, 3, 9), C.tableCountText(500, 200, 721), C.KIND_OPTIONS.map((o) => o.label), C.LINK_OPTIONS.map((o) => o.label)]);
    return out;
}

export async function snapshot2c1(page) {
    await page.clock.setFixedTime(new Date(NOW));
    const rows = makeRows();
    const out = {};
    for (const name of SCREENS) {
        await page.evaluate(mount2c1, [name, rows, OCT]).catch((e) => { throw new Error(name + ': ' + e.message); });
        out[name] = [...await serializeDom(page, ['#t-2c1']), '### values', ...await page.evaluate(fieldValues2c1)];
    }
    out.messages = await page.evaluate(messages2c1, OCT);
    return out;
}
