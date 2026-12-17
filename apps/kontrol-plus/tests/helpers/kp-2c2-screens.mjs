// Екрани фази 2c-2 (ремонти, ТО, склад, вартість на км, імпорт залишків, відповідальні) у браузерному харнесі kp-app.mjs
// з фіктивними app / Supabase / API і фіксованим часом. Використовують golden uk-DOM і en-тести.
import { serializeDom } from './kp-app.mjs';

export const NOW = '2026-11-18T10:00:00Z';

export const SCREENS = [
    'repairs', 'repairsEmpty', 'repairsError', 'repairsReadOnly', 'repairsManagerRole', 'repairsLogistRole',
    'repairNew', 'repairErrors', 'repairLines', 'repairShort', 'repairCopy', 'repairMaint', 'repairNoRight',
    'stock', 'stockEmpty', 'stockNone', 'stockReadOnly', 'stockNew', 'stockReceipt', 'stockReceiptErrors', 'stockAdjust', 'stockHistory', 'stockHistoryEmpty',
    'stockImport', 'stockImportPreview', 'stockImportErrors', 'stockImportXlsx', 'stockImportBig', 'stockImportBad',
    'maintenance', 'maintenanceEmpty', 'maintenanceNoCars', 'maintenanceReadOnly', 'maintenanceTemplate', 'maintenanceTypeNew', 'maintenanceTypeErrors',
    'maintenanceOdometer', 'maintenanceOdometerErrors', 'maintenanceOdometerConflict',
    'cost', 'costEmpty', 'costError', 'costCustom', 'costBadPeriod',
    'handlers', 'handlersEmpty', 'handlersLink', 'handlersMail', 'handlersNoRight',
];

// Увесь код нижче виконується в сторінці (функція Playwright): мережі й входу немає.
export async function mount2c2([name]) {
    const V = window.__kp.views;
    window.__rpcCalls = [];
    for (const key of Object.keys(localStorage)) if (/^kp[.-]/.test(key)) localStorage.removeItem(key);

    const empty = ['repairsEmpty', 'stockEmpty', 'maintenanceEmpty', 'costEmpty', 'handlersEmpty'].includes(name);
    const readOnly = ['repairsReadOnly', 'repairNoRight', 'stockReadOnly', 'maintenanceReadOnly'].includes(name);
    const role = { repairsManagerRole: 'repair_manager', repairsLogistRole: 'logist', repairsReadOnly: 'logist', handlersNoRight: 'logist' }[name] || 'owner';
    const canManage = !readOnly && !['repairsLogistRole', 'repairsManagerRole', 'handlersNoRight'].includes(name);
    const repairs = { org_id: 'o1', role, can_write: !readOnly, can_manage_handlers: canManage };

    const vehicles = name === 'maintenanceNoCars' ? [] : [{ id: 'v1', label: 'AA0001KA' }, { id: 'v2', label: 'BC5678CE' }];
    const parts = [
        { id: 'p1', name: 'Oil filter', article: 'OF-1', unit: 'шт', qty: 5, avg_cost: 120.5, archived_at: null },
        { id: 'p2', name: 'Brake pads', article: '', unit: 'компл', qty: 0, avg_cost: 2150, archived_at: null },
        { id: 'p3', name: 'Old belt', article: 'B-7', unit: 'шт', qty: 2.5, avg_cost: 80, archived_at: '2026-10-01T00:00:00Z' },
    ];
    const repairRows = empty ? [] : [
        { id: 'r1', repair_date: '2026-11-05', status: 'posted', vehicle_id: 'v1', vehicle_label: 'AA0001KA', odometer_km: 250000, works: 'Oil change', provider: 'Garage One', service_cost: 1500, parts: [{ part_id: 'p1', name: 'Oil filter', qty: 2, unit: 'шт' }], parts_cost: 241, total: 1741, can_void: true },
        { id: 'r2', repair_date: '2026-11-02', status: 'void', vehicle_id: 'v2', vehicle_label: 'BC5678CE', odometer_km: null, works: 'Brakes', provider: '', service_cost: 0, parts: [{ part_id: 'p2', name: 'Brake pads', qty: 1, unit: 'компл' }], parts_cost: 2150, total: 2150, can_void: false },
        { id: 'r3', repair_date: '2026-11-01', status: 'posted', vehicle_id: 'v2', vehicle_label: 'BC5678CE', odometer_km: 120000, works: 'Diagnostics', provider: '', service_cost: 800, parts: [], parts_cost: 0, total: 800, can_void: false },
    ];
    const types = name === 'maintenanceEmpty' ? [] : [
        { id: 't1', name: 'Oil change', interval_km: 20000, interval_months: 12, is_active: true, sort: 1 },
        { id: 't2', name: 'Tachograph check', interval_km: null, interval_months: 24, is_active: true, sort: 2 },
        { id: 't3', name: 'Old type', interval_km: 5000, interval_months: null, is_active: false, sort: 3 },
    ];
    const status = [
        { vehicle_id: 'v1', vehicle_label: 'AA0001KA', type_id: 't1', type_name: 'Oil change', interval_km: 20000, interval_months: 12, status: 'red', reason: 'km', left_km: -1200, left_days: 90, last_on: '2026-05-01', last_km: 230000, last_source: 'repair', overridden: false, odometer_km: 251200 },
        { vehicle_id: 'v1', vehicle_label: 'AA0001KA', type_id: 't2', type_name: 'Tachograph check', interval_km: null, interval_months: 24, status: 'yellow', reason: 'time', left_km: null, left_days: 10, last_on: '2024-11-28', last_km: null, last_source: 'start', overridden: true, odometer_km: 251200 },
        { vehicle_id: 'v2', vehicle_label: 'BC5678CE', type_id: 't1', type_name: 'Oil change', interval_km: 20000, interval_months: 12, status: 'unknown', reason: null, left_km: null, left_days: null, last_on: null, last_km: null, last_source: null, overridden: false, odometer_km: null },
        { vehicle_id: 'v2', vehicle_label: 'BC5678CE', type_id: 't2', type_name: 'Tachograph check', interval_km: null, interval_months: 24, status: 'ok', reason: 'time', left_km: null, left_days: 0, last_on: '2026-01-10', last_km: 100000, last_source: 'repair', overridden: false, odometer_km: 100500 },
        { vehicle_id: 'v2', vehicle_label: 'BC5678CE', type_id: 't3', type_name: 'Old type', interval_km: 5000, interval_months: null, status: 'ok', reason: 'km', left_km: 4000, left_days: -3, last_on: '2026-10-01', last_km: 99000, last_source: 'manual', overridden: false, odometer_km: 100500 },
    ];
    const odometer = [
        { id: 'o1', read_on: '2026-11-10', odometer_km: 251000, source: 'manual', note: 'Dashboard photo', created_at: '2026-11-10T08:00:00Z' },
        { id: 'o2', read_on: '2026-10-01', odometer_km: 240000, source: 'repair', note: null, created_at: '2026-10-01T08:00:00Z' },
        { id: 'o3', read_on: '2026-09-01', odometer_km: 230000, source: 'gps', note: null, created_at: '2026-09-01T08:00:00Z' },
    ];
    const cost = empty ? [] : [
        { vehicle_label: 'AA0001KA', repairs_count: 2, parts_cost: 241, service_cost: 1500, cost: 1741, km: 4200.5, cost_per_km: 0.41 },
        { vehicle_label: 'BC5678CE', repairs_count: 1, parts_cost: 0, service_cost: 800, cost: 800, km: 0, cost_per_km: null },
    ];
    const history = name === 'stockHistoryEmpty' ? [] : [
        { kind: 'receipt', on_date: '2026-10-01', qty: 10, unit_cost: 100, total: 1000, ref: 'INV-1', reversed: false },
        { kind: 'writeoff', on_date: '2026-11-05', qty: -2, unit_cost: 120.5, total: 241, ref: null, reversed: false },
        { kind: 'opening', on_date: '2026-09-01', qty: 3, unit_cost: 90, total: 270, ref: null, reversed: true },
        { kind: 'adjustment', on_date: '2026-11-06', qty: -1, unit_cost: 120.5, total: 120.5, ref: 'stocktake', reversed: false },
    ];
    const handlers = empty ? [] : [
        { user_id: 'u1', name: 'Ivan Petrenko', kind: 'logist', email: 'ivan@example.com', created_at: '2026-10-01T08:00:00Z' },
        { user_id: 'u2', name: null, kind: 'repair_manager', email: 'repair@example.com', created_at: '2026-10-05T08:00:00Z' },
    ];
    const csvError = name === 'stockImportErrors';
    const rpc = {
        kp_repair_vehicles: () => vehicles,
        kp_repairs_list: () => repairRows,
        kp_repair_maintenance_list: () => (empty ? [] : [{ repair_id: 'r1', type_name: 'Oil change' }, { repair_id: 'r1', type_name: 'Tachograph check' }]),
        kp_maintenance_status: () => (empty ? [] : status),
        kp_maintenance_seed_defaults: () => types,
        kp_odometer_list: () => odometer,
        kp_vehicle_mileage: () => [{ odometer_km: 251200, source: 'manual', base_read_on: '2026-11-10', base_km: 251000, trips_km: 200 }],
        kp_repair_cost_per_km: () => cost,
        kp_part_history: () => history,
        kp_repair_handlers_list: () => handlers,
        kp_repair_logist_candidates: () => [{ user_id: 'u3', email: 'logist@example.com' }],
        kp_parts_import: () => ({
            summary: { total: 3, new_parts: csvError ? 0 : 1, receipts_existing: csvError ? 0 : 1, errors: csvError ? 2 : 0 },
            rows: [
                { line: 2, status: csvError ? 'error' : 'new_part', errors: csvError ? ['Назва: 1–200 символів', 'Кількість: число більше 0'] : [] },
                { line: 3, status: csvError ? 'ok' : 'receipt_existing', errors: [] },
                { line: 4, status: csvError ? 'error' : 'new_part', errors: csvError ? ['Артикул повторюється у файлі', 'Дата: ДД.ММ.РРРР або РРРР-ММ-ДД', 'Забагато запчастин (понад 5000)'] : [] },
            ],
        }),
    };
    const tables = { parts: name === 'stockEmpty' ? [] : name === 'stockNone' ? parts : parts, maintenance_types: types, vehicle_maintenance_overrides: [{ type_id: 't1', interval_km: 15000, interval_months: null, disabled: false }, { type_id: 't2', interval_km: null, interval_months: null, disabled: true }] };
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
            (window.__rpcCalls ||= []).push([fn, args]);
            if (name === 'repairsError' && fn === 'kp_repairs_list') return { data: null, error: { message: 'REPAIRS_FORBIDDEN' } };
            if (name === 'costError' && fn === 'kp_repair_cost_per_km') return { data: null, error: { message: 'PERIOD_TOO_LONG' } };
            if (name === 'repairShort' && fn === 'kp_repair_save_with_maintenance') return { data: null, error: { message: 'STOCK_INSUFFICIENT', details: 'Oil filter' } };
            return { data: rpc[fn] ? rpc[fn](args || {}) : [], error: null };
        },
        auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
    };
    window.tcApiFetch = async (path, init) => {
        let body = { ok: true };
        const request = init && init.body ? JSON.parse(init.body) : {};
        if (request.action === 'list') body = { ok: true, seats: { used: 1, limit: 2, pending: 1 }, invites: empty ? [] : [
            { id: 'i1', email: 'new@example.com', status: 'sent', expires_at: '2026-11-25T00:00:00Z' },
            { id: 'i2', email: 'old@example.com', status: 'expired', expires_at: '2026-10-25T00:00:00Z' },
            { id: 'i3', email: 'no@example.com', status: 'declined', expires_at: '2026-10-25T00:00:00Z' },
            { id: 'i4', email: 'ok@example.com', status: 'accepted', expires_at: '2026-10-25T00:00:00Z' },
        ] };
        if (request.action === 'create') body = name === 'handlersMail' ? { ok: true, mail_sent: true, invite: { email: request.email } } : { ok: true, mail_sent: false, link: 'https://example.com/invite/abc', invite: { email: request.email } };
        return new Response(JSON.stringify(body), { status: 200 });
    };
    const app = { supabase, context: { org_id: 'o1', org_name: 'Demo', role: 'owner', control_plus: true }, repairs, user: { email: 'u@example.com', user_metadata: {} }, canWrite: true, canDelete: true, go() {}, openSite() {}, onMaintenance() {}, refreshMaintenance() {} };

    for (const id of ['t-2c2', 't-2c1', 't-2b2', 't-2b1', 'kp-toast']) document.getElementById(id)?.remove();
    window.kpWindowsOn = () => false;
    const box = document.createElement('div');
    box.id = 't-2c2';
    document.body.append(box);
    const wait = () => new Promise((r) => setTimeout(r, 120));
    const settle = async (n = 3) => { for (let i = 0; i < n; i += 1) await wait(); };
    const button = (...texts) => { const all = (window.__ruOf ? texts.flatMap((t) => [t, window.__ruOf[t]]).filter(Boolean) : texts); return [...box.querySelectorAll('button, a.btn')].find((b) => all.includes(b.textContent.trim())); };
    const click = (...texts) => { const b = button(...texts); if (!b) throw new Error('немає кнопки ' + texts.join(' / ')); b.click(); };
    const set = (el, value, type = 'input') => { el.value = value; el.dispatchEvent(new Event(type, { bubbles: true })); };
    const submit = (selector) => box.querySelector(selector).requestSubmit();
    const pickFile = async (fileName, content) => {
        const input = box.querySelector('#kpr-i-file');
        const dt = new DataTransfer();
        dt.items.add(new File([content], fileName, { type: 'text/csv' }));
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
        await settle(4);
    };

    const sub = name.startsWith('repair') && name !== 'repairs' && !name.startsWith('repairsE') && !name.startsWith('repairsR') && !name.startsWith('repairsL') && !name.startsWith('repairsM') ? 'new'
        : name.startsWith('stock') ? 'stock' : name.startsWith('maintenance') ? 'maintenance' : name.startsWith('cost') ? 'cost' : name.startsWith('handlers') ? 'handlers' : undefined;
    box.append(V.renderRepairs(app, sub));
    await settle(4);

    if (name === 'repairNoRight') { /* лише повідомлення */ }
    if (name === 'repairErrors') { submit('.kpr-form'); }
    if (name === 'repairLines') {
        click('+ Запчастина зі складу', '+ Part from stock');
        const [search, select, qty] = box.querySelectorAll('.kpr-line input, .kpr-line select');
        set(select, 'p1', 'change'); set(qty, '9');
        search.value = '';
        const vehicle = box.querySelector('#kpr-vehicle'); set(vehicle, 'v1', 'change');
        set(box.querySelector('#kpr-service'), '300');
        await settle();
    }
    if (name === 'repairShort') {
        click('+ Запчастина зі складу', '+ Part from stock');
        const select = box.querySelector('.kpr-line select'); set(select, 'p1', 'change');
        set(box.querySelector('#kpr-vehicle'), 'v1', 'change'); set(box.querySelector('#kpr-works'), 'Work');
        submit('.kpr-form'); await settle(3);
    }
    if (name === 'repairCopy') {
        V.setRepairCopy({ vehicle_id: 'v1', works: 'Copied works', provider: 'Garage One', service_cost: 700, parts: [{ part_id: 'p1', qty: 1 }], repair_date: '2026-11-02' });
        box.replaceChildren(V.renderRepairs(app, 'new'));
        await settle(4);
    }
    if (name === 'repairMaint') { set(box.querySelector('#kpr-vehicle'), 'v1', 'change'); await settle(); }
    if (name === 'stockNew') click('Нова запчастина', 'New spare part');
    if (name === 'stockReceipt') click('Прихід', 'Receipt');
    if (name === 'stockReceiptErrors') { click('Прихід', 'Receipt'); await settle(1); submit('.kpr-panel form'); }
    if (name === 'stockAdjust') { click('Коригування', 'Adjustment'); }
    if (name === 'stockHistory' || name === 'stockHistoryEmpty') { click('Історія', 'History'); await settle(2); }
    if (name === 'stockNone') set(box.querySelector('input[type="search"]'), 'zzzz');
    if (name.startsWith('stockImport')) {
        click('Імпорт CSV', 'Import CSV');
        await settle(1);
        if (name === 'stockImportPreview' || csvError) await pickFile('stock.csv', 'Назва;Артикул;Одиниця;Кількість;Ціна за одиницю\nOil filter;OF-1;шт;4;385,50\nBrake pads;;компл;2;abc\nBelt;B-7;шт;1;50\n');
        if (name === 'stockImportErrors') { box.querySelector('#kpr-i-errors').click(); await settle(1); }
        if (name === 'stockImportXlsx') await pickFile('stock.xlsx', 'x');
        if (name === 'stockImportBig') await pickFile('big.csv', 'a'.repeat(1100000));
        if (name === 'stockImportBad') await pickFile('bad.csv', 'a;"b');
    }
    if (name === 'maintenanceTemplate') { click('Шаблон ТО', 'Maintenance template'); await settle(3); }
    if (name === 'maintenanceTypeNew' || name === 'maintenanceTypeErrors') {
        click('Шаблон ТО', 'Maintenance template'); await settle(2); click('+ Тип ТО', '+ Maintenance type'); await settle(1);
        if (name === 'maintenanceTypeErrors') submit('.kpr-panel form');
    }
    if (name.startsWith('maintenanceOdometer')) {
        click('Одометр', 'Odometer'); await settle(2);
        set(box.querySelector('#kpr-od-vehicle'), 'v1', 'change'); await settle(3);
        if (name === 'maintenanceOdometerErrors') { set(box.querySelector('#kpr-od-date'), '2027-01-01', 'change'); submit('.kpr-panel form'); }
        if (name === 'maintenanceOdometerConflict') { set(box.querySelector('#kpr-od-date'), '2026-11-12'); set(box.querySelector('#kpr-od-km'), '100'); submit('.kpr-panel form'); }
    }
    if (name === 'costCustom' || name === 'costBadPeriod') {
        click('Свій період', 'Custom period'); await settle(1);
        if (name === 'costBadPeriod') { const [from] = box.querySelectorAll('input[type="date"]'); set(from, '2030-01-01', 'change'); }
    }
    if (name === 'handlersLink' || name === 'handlersMail') {
        set(box.querySelector('#kpr-h-email'), 'new@example.com'); box.querySelector('#kpr-h-email').closest('form').requestSubmit(); await settle(3);
    }
    await settle(2);
}

export function fieldValues2c2() {
    const values = [...document.querySelectorAll('#t-2c2 input, #t-2c2 select, #t-2c2 textarea')].map((el) => (el.tagName === 'SELECT' ? (el.selectedOptions[0] ? el.selectedOptions[0].textContent : '') : el.value) + (el.checked ? ' [x]' : '') + (el.placeholder ? ' {' + el.placeholder + '}' : ''));
    const toast = document.getElementById('kp-toast');
    return [...values, '### toast', ...(toast ? [toast.textContent] : [])];
}

// Тексти чистих функцій модулів фази (помилки, перевірки, підписи, CSV).
export function messages2c2() {
    const { repairsLib: R, maintenanceLib: M } = window.__kp.libs;
    const out = [];
    const add = (name, value) => out.push(name + ': ' + JSON.stringify(value));
    const parts = new Map([['p1', { id: 'p1', name: 'Oil filter', qty: 5, unit: 'шт', avg_cost: 100 }]]);
    add('access', [R.repairsAccess({ org_id: 'o', role: 'owner', can_write: true }, { control_plus: true }), R.repairsAccess(null, null)]);
    add('roles', Object.entries(R.REPAIR_ROLE_LABELS));
    add('totals', R.repairTotals([{ part_id: 'p1', qty: '2' }], parts, '50'));
    add('validEmpty', R.validateRepairForm({ lines: [] }, parts, '2026-11-18'));
    add('validBad', R.validateRepairForm({ vehicle_id: 'v', date: '2027-01-01', odometer: '1.5', works: 'x'.repeat(2001), provider: 'x'.repeat(201), service_cost: '-1', lines: [{ part_id: '', qty: '1' }, { part_id: 'p1', qty: '0' }, { part_id: 'p1', qty: '9' }] }, parts, '2026-11-18'));
    add('validEmptyRepair', R.validateRepairForm({ vehicle_id: 'v', date: '2026-11-01', works: '', lines: [] }, parts, '2026-11-18'));
    add('payload', R.repairPartsPayload([{ part_id: 'p1', qty: '2' }, { part_id: '', qty: '1' }]));
    const codes = ['REPAIRS_FORBIDDEN', 'REPAIR_VOID_EXPIRED', 'REPAIR_ALREADY_VOID', 'REPAIR_NOT_VOID', 'RECEIPT_ALREADY_USED', 'RECEIPT_ALREADY_REVERSED', 'PART_ARTICLE_EXISTS', 'PARTS_LIMIT', 'PART_NOT_FOUND', 'REPAIR_VEHICLE_NOT_FOUND', 'REPAIR_WORKS', 'REPAIR_BAD_PARTS', 'BAD_DATE', 'IMPORT_HAS_ERRORS', 'IMPORT_TOO_LARGE', 'REPAIR_MANAGER_LIMIT', 'REPAIR_HANDLER_NOT_LOGIST', 'REPAIR_HANDLER_EXISTS', 'ADJUST_REASON', 'MAINT_TYPE_EXISTS', 'MAINT_TYPE_ARCHIVED', 'MAINT_TYPE_NOT_FOUND', 'MAINT_TYPE_NAME', 'MAINT_TYPE_INTERVAL', 'MAINT_TYPES_LIMIT', 'MAINT_BAD_TYPES', 'ODOMETER_BAD_VALUES', 'ODOMETER_LIMIT', 'REPAIR_NOT_FOUND', 'PERIOD_TOO_LONG', 'BAD_PERIOD', 'CONTROL_PLUS_REQUIRED', 'Failed to fetch', 'zzz'];
    add('errors', codes.map((c) => R.repairErrorText({ message: c })));
    add('errors2', [R.repairErrorText(null), R.repairErrorText({ message: 'STOCK_INSUFFICIENT' }), R.repairErrorText({ message: 'STOCK_INSUFFICIENT', details: 'Oil filter' }), R.repairErrorText({ code: '42501', message: 'x' })]);
    add('invites', [Object.entries(R.INVITE_STATUS_LABELS), R.seatsText({ used: 1, limit: 2, pending: 0 }), R.seatsText({ used: 2, limit: 2, pending: 1 }), R.seatsText(null)]);
    add('importStatus', ['new_part', 'receipt_existing', 'error'].map((s) => R.importStatusLabel(s)));
    add('stockValue', R.stockValue({ qty: 2.5, avg_cost: 10.1 }));
    add('maintEval', [M.maintenanceEval(null, null), M.maintenanceEval(5000, 100), M.maintenanceEval(5001, 14), M.maintenanceEval(100, -1), M.maintenanceEval(0, null)]);
    add('statusText', M.STATUS_TEXT);
    add('badge', [M.badgeTitle(null), M.badgeTitle({ kind: 'red', count: 3 }), M.badgeTitle({ kind: 'yellow', count: 2 })]);
    add('interval', [M.intervalText(20000, 12), M.intervalText(20000, null), M.intervalText(null, 6), M.intervalText(null, null)]);
    add('left', [M.leftKmText({ left_km: null, interval_km: 1 }), M.leftKmText({ left_km: null, interval_km: null }), M.leftKmText({ left_km: -1200 }), M.leftKmText({ left_km: 1500 }),
        M.leftDaysText({ left_days: null }), M.leftDaysText({ left_days: -3 }), M.leftDaysText({ left_days: 0 }), M.leftDaysText({ left_days: 10 })]);
    add('last', [M.lastText({}), M.lastText({ last_on: '2026-05-01', last_km: 230000, last_source: 'repair' }), M.lastText({ last_on: '2026-05-01', last_km: null, last_source: 'start' })]);
    add('periods', M.PERIODS.map((p) => p.value + ':' + p.label));
    add('periodErrors', [M.periodError(null), M.periodError({ from: '2026-11-02', to: '2026-11-01' }), M.periodError({ from: '2020-01-01', to: '2026-01-01' }), M.periodError({ from: '2026-01-01', to: '2026-02-01' })]);
    add('costTotals', M.costTotals([{ cost: 10, km: 5 }]));
    add('perKm', [M.perKmText(null), M.perKmText(0.4), M.perKmText(1234.5)]);
    add('costCsv', [M.COST_CSV_HEADER, M.costCsvRows([{ vehicle_label: 'A', repairs_count: 1, parts_cost: 1, service_cost: 2, cost: 3, km: 4, cost_per_km: 0.75 }])]);
    add('typeErrors', [M.validateTypeForm({}), M.validateTypeForm({ name: 'x'.repeat(81), interval_km: '0', interval_months: '121' }), M.validateTypeForm({ name: 'A', interval_km: '1.5', interval_months: '' })]);
    add('odoConflict', [M.odometerConflict([{ read_on: '2026-11-10', odometer_km: 100, source: 'manual' }], '2026-11-12', 50), M.odometerConflict([{ read_on: '2026-11-10', odometer_km: 100, source: 'manual' }], '2026-11-01', 500)]);
    add('odoSources', M.ODOMETER_SOURCE_TEXT);
    add('odoErrors', [M.validateOdometerForm({}, '2026-11-18'), M.validateOdometerForm({ vehicle_id: 'v', date: '2027-01-01', km: '1.5' }, '2026-11-18')]);
    const V = window.__kp.views;
    add('summary', [V.partsSummary([{ name: 'Oil filter', qty: 2, unit: 'шт' }, { name: 'Belt', qty: 1 }]), V.partOptionLabel({ name: 'Oil filter', article: 'OF-1', qty: 5, unit: 'шт' }), V.partOptionLabel({ name: 'Belt', qty: 1.5 })]);
    add('tabs', [V.repairsTabs({ canManage: true }).map((t) => t.label), V.repairsTabs({ canManage: false }).map((t) => t.label)]);
    add('importCommit', [V.importCanCommit(null), V.importCanCommit({ summary: { errors: 0, total: 2 } }), V.importCanCommit({ summary: { errors: 1, total: 2 } })]);
    return out;
}

export async function snapshot2c2(page) {
    await page.clock.setFixedTime(new Date(NOW));
    const out = {};
    for (const name of SCREENS) {
        await page.evaluate(mount2c2, [name]).catch((e) => { throw new Error(name + ': ' + e.message); });
        out[name] = [...await serializeDom(page, ['#t-2c2']), '### values', ...await page.evaluate(fieldValues2c2)];
    }
    out.messages = await page.evaluate(messages2c2);
    return out;
}
