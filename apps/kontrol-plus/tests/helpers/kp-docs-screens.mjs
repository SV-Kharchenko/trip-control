// Документні екрани фази 2b-2 (список документів, рахунок / акт, ТТН, подорожній лист, «Інше», борги, лист на пошту) у браузерному
// харнесі kp-app.mjs з фіктивними app / Supabase і фіксованим часом. Використовують golden uk-DOM і en-тести.
import { serializeDom } from './kp-app.mjs';

export const SCREENS = [
    'listAll', 'listTtn', 'listActs', 'listInvoices', 'listTripSheets', 'listEmpty', 'listReadOnly', 'listNewForbidden', 'cancelReason',
    'formNoRequisites', 'formInvoice', 'formInvoiceErrors', 'formInvoiceUsd', 'formAct', 'formInvoiceTrips',
    'cardInvoice', 'cardAct', 'cardCancelled', 'email', 'emailOff',
    'ttnNew', 'ttnNewCalc', 'ttnNewNotAccepted', 'ttnNoRequisites', 'ttnCard', 'ttnCardCancelled',
    'tsNew', 'tsNewCalc', 'tsCardIssued', 'tsCardClosed', 'tsCardCancelled', 'tsCardReadOnly',
    'other', 'otherEmpty', 'otherForm', 'debts', 'debtsEmpty', 'requestNotice',
];

// Увесь код нижче виконується в сторінці (функція Playwright): мережі й входу немає.
export async function mountDocs(name) {
    const V = window.__kp.views;
    const today = '2026-11-10';
    const clients = [
        { id: 'c1', name: 'Zerno Trade', email: 'jane@example.com', archived_at: null, payment_terms_days: null, contract_no: '7', contract_date: '2026-01-15' },
        { id: 'c2', name: 'Agro Demo', email: '', archived_at: '2026-01-01', payment_terms_days: 10, contract_no: '', contract_date: null },
    ];
    const party = { legal_name: 'Carrier LLC', edrpou: '12345678', ipn: '', iban: 'UA213223130000026007233566001', bank_name: 'Demo Bank', legal_address: 'Kyiv, 1', vat_payer: true, vat_number: '1234567890', signer_name: 'John', signer_position: 'CEO' };
    const buyer = { name: 'Zerno Trade', legal_name: 'Zerno Trade LLC', edrpou: '87654321', vat_payer: false, contract_no: '7', contract_date: '2026-01-15' };
    const requisites = { ...party, legal_form: 'tov', doc_place: 'Kyiv', invoice_prefix: 'INV-', act_prefix: 'ACT-', ttn_prefix: '', default_currency: 'UAH', default_vat_mode: 'net' };
    const listDocs = [
        { id: 'd1', kind: 'invoice', status: 'issued', doc_date: '2026-11-01', number: 5, number_text: 'INV-5', client_id: 'c1', client_name: 'Zerno Trade', total: 1200, paid: 200, debt: 1000, currency: 'UAH', due_date: '2026-11-06', pay_status: 'overdue' },
        { id: 'd2', kind: 'act', status: 'issued', doc_date: '2026-11-02', number: 2, number_text: 'ACT-2', client_id: 'c1', client_name: 'Zerno Trade', total: 900, paid: null, debt: null, currency: 'USD', due_date: null, pay_status: 'issued' },
        { id: 'd3', kind: 'invoice', status: 'cancelled', doc_date: '2026-11-03', number: 6, number_text: 'INV-6', client_id: 'c2', client_name: 'Agro Demo', total: 100, paid: 0, debt: 0, currency: 'UAH', due_date: null, pay_status: 'cancelled' },
    ];
    const ttnList = [{ id: 't1', status: 'issued', doc_date: '2026-11-04', number: 3, number_text: '3', client_id: 'c1', client_name: 'Zerno Trade', total_amount: 5000, vehicle_reg: 'AA0000AA', driver_name: 'Ivan P' }];
    const tsList = [{ id: 's1', status: 'closed', doc_date: '2026-11-05', number: 4, number_text: 'PL-4', client_id: 'c1', client_name: 'Zerno Trade', vehicle_reg: 'BB1111BB', driver_name: 'Petro S' }];
    const docFull = {
        id: 'd1', kind: 'invoice', status: 'issued', doc_date: '2026-11-01', number: 5, number_text: 'INV-5', client_id: 'c1', client_name: 'Zerno Trade', currency: 'USD', rate: 41.5, rate_date: '2026-11-01', total_uah: 49800,
        vat_rate: 20, vat_mode: 'net', subtotal: 1000, vat_amount: 200, total: 1200, paid: 200, debt: 1000, due_date: '2026-11-06', pay_status: 'partial', created_by_email: 'a@example.com',
        seller: party, buyer, lines: [{ sort: 1, title: 'Transport service', unit: 'послуга', qty: 1, price: 1000, amount: 1000, calculation_id: 'x1' }],
        payments: [{ id: 'p1', paid_on: '2026-11-03', amount: 200, note: 'part', voided_at: null }, { id: 'p2', paid_on: '2026-11-02', amount: 50, note: '', voided_at: '2026-11-04' }],
        children: [{ id: 'd2', number_text: 'ACT-2', status: 'cancelled' }],
    };
    const actFull = { ...docFull, id: 'd2', kind: 'act', number: 2, number_text: 'ACT-2', currency: 'UAH', vat_rate: 0, vat_mode: 'net', subtotal: 1000, vat_amount: 0, total: 1000, due_date: null, pay_status: 'issued', parent: { id: 'd1', number_text: 'INV-5' }, payments: [], children: [] };
    const cancelled = { ...docFull, id: 'd3', status: 'cancelled', pay_status: 'cancelled', currency: 'UAH', vat_mode: 'gross', cancelled_at: '2026-11-05', cancelled_by_email: 'b@example.com', cancelled_reason: 'dup', payments: [], children: [] };
    const ttnDoc = {
        id: 't1', status: 'issued', doc_date: '2026-11-04', number: 3, number_text: '3', client_id: 'c1', client_name: 'Zerno Trade', calculation_id: 'x1', created_by_email: 'a@example.com', place_of_issue: 'Kyiv',
        carrier: { name: 'Carrier LLC', code: '12345678', address: 'Kyiv' }, shipper: { name: 'Zerno Trade LLC', code: '87654321', address: 'Lviv' }, consignee: { name: 'Port', code: '1234567890', address: 'Odesa' },
        vehicle: { make_model: 'DAF XF', type: 'tractor', reg_number: 'AA0000AA', length_m: 16.5, width_m: 2.55, height_m: 4 }, driver: { full_name: 'Ivan P', license_no: 'ABC123' },
        tare_t: 15.75, cargo_gross_t: 24.09, total_mass_t: 39.84, max_mass_t: 40, places_count: 5, load_point: 'Lviv', unload_point: 'Odesa', released_by: 'A B', accepted_by: '', received_by: 'Ivan P',
        lines: [{ cargo_name: 'Wheat', unit: 'т', places: 5, price: 100, amount: 500, gross_t: 24.09, packaging: 'bulk', bulk: true }],
        operations: [{ op: 'load', gross_t: 39.84, tare_t: 15.75, net_t: 24.09, arrival: '08:00', departure: '09:00', idle: '1h' }],
    };
    const tsDoc = {
        id: 's1', status: 'issued', doc_date: '2026-11-05', number: 4, prefix: 'PL-', number_text: 'PL-4', client_id: 'c1', client_name: 'Zerno Trade', calculation_id: 'x1', created_by_email: 'a@example.com', created_at: '2026-11-05T06:00:00Z',
        valid_from: '2026-11-05', valid_to: '2026-11-06', carrier: { name: 'Carrier LLC', code: '12345678', address: 'Kyiv' },
        vehicle: { make_model: 'DAF XF', reg_number: 'BB1111BB', fuel_load: 35, fuel_empty: 25 }, driver: { full_name: 'Petro S', license_no: 'XYZ1' },
        task: { customer: 'Zerno Trade LLC', route_from: 'Lviv', route_to: 'Odesa', loaded_km: 400, tonnage: 22, via: ['Uman'] },
        depart_at: '2026-11-05T05:00:00Z', depart_odometer: 100000, depart_fuel_left: 100, fuel_issued: 200, fuel_kind: 'ДП',
        medical_by: 'Dr', medical_at: '2026-11-05T04:00:00Z', medical_ok: true, tech_by: 'Mech', tech_at: '2026-11-05T04:10:00Z', tech_ok: true, dispatcher_name: 'Disp',
        stages: [{ customer: 'Zerno', ttn_no: '3', load_point: 'Lviv', unload_point: 'Odesa', arrive_load_at: '2026-11-05T05:30:00Z', depart_load_at: '2026-11-05T06:30:00Z', loaded_km: 400, tonnage: 22, tkm: 8800 }],
        refuels: [{ refuel_at: '2026-11-05T08:00:00Z', place: 'WOG', liters: 100, price_per_l: 55.5, amount: 5550, pay_method: 'card', receipt_no: '1' }],
        totals: { loaded_km: 400, tkm: 8800, trips: 1, refuel_l: 100 },
    };
    const tsClosed = { ...tsDoc, id: 's2', status: 'closed', return_at: '2026-11-06T15:00:00Z', return_odometer: 100900, return_fuel_left: 80, distance_km: 900, fuel_actual: 320, fuel_norm: 265, fuel_diff: 55, closed_at: '2026-11-06T16:00:00Z', closed_by_email: 'a@example.com', medical_post_by: 'Dr', medical_post_at: '2026-11-06T16:00:00Z', medical_post_ok: true };
    const tsCancelled = { ...tsDoc, id: 's3', status: 'cancelled', cancelled_at: '2026-11-07', cancelled_reason: 'dup', stages: [], refuels: [], totals: null };
    const calcPre = {
        calculation: { id: 'x1', name: 'Kyiv run', trip_date: '2026-11-08' }, dates: { trip_date: '2026-11-08', days: 2 }, client: { id: 'c1', legal_name: 'Zerno Trade LLC' },
        route: { from: 'Lviv', to: 'Odesa', base: 'Base', via: ['Uman'], dist_km: 800, feed_km: 20 }, cargo: { name: 'Wheat', tonnage: 22, rate: 100 },
        vehicle_id: 'v1', vehicle: { make_model: 'DAF XF', reg_number: 'AA0000AA', fuel_load: 35, fuel_empty: 25 }, driver: { id: 'dr1', full_name: 'Ivan P', license_no: 'ABC123' }, plan_fuel_l: 300,
    };
    const ttnPre = {
        prefix: '', next_number: 4, place_of_issue: 'Kyiv', customer: { name: 'Zerno Trade LLC', code: '87654321', address: 'Lviv' }, carrier: { name: 'Carrier LLC', code: '12345678', address: 'Kyiv' },
        driver: { id: 'dr1', full_name: 'Ivan P', license_no: 'ABC123' }, vehicle_id: 'v1', vehicle: { make_model: 'DAF XF', type: 'tractor', reg_number: 'AA0000AA', length_m: 16.5, width_m: 2.55, height_m: 4 },
        tare_t: 15.75, max_mass_t: 40, cargo_net_t: 24.09, load_point: 'Lviv', unload_point: 'Odesa', vehicles: [{ id: 'v1' }, { id: 'v2' }],
    };
    const otherRows = [
        { id: 'o1', title: 'Policy', file_name: 'policy.pdf', file_path: 'o1/a/file-1.pdf', category: 'insurance', doc_date: '2026-10-01', valid_until: '2026-12-01', status: 'active', expiring_soon: true, expired: false, client_name: 'Zerno Trade', vehicle_label: 'AA0000AA', driver_name: '', calculation_id: 'x1' },
        { id: 'o2', title: 'Warrant', file_name: 'w.pdf', file_path: 'o1/b/file-2.pdf', category: 'power_of_attorney', doc_date: '2026-09-01', valid_until: null, status: 'cancelled', cancel_reason: 'old', expiring_soon: false, expired: false },
    ];
    const debts = [
        { client_id: 'c1', client_name: 'Zerno Trade', currency: 'UAH', invoices: 2, invoiced: 2000, paid: 500, debt: 1500, overdue: 500, overdue_days: 4, oldest_due: '2026-11-06' },
        { client_id: 'c2', client_name: 'Agro Demo', currency: 'USD', invoices: 1, invoiced: 900, paid: 0, debt: 900, overdue: 0, overdue_days: 0, oldest_due: null },
    ];
    const trips = [{ calculation_id: 'x2', can_link: true, trip_date: '2026-11-05', route_from: 'Lviv', route_to: 'Odesa', price: 1500, price_source: 'fact' }, { calculation_id: 'x3', trip_date: '2026-11-06', name: 'Local', price: 700, price_source: 'plan' }];
    const calcs = [{ calculation_id: 'x1', trip_date: '2026-11-08', name: 'Kyiv run', client_id: 'c1', client_name: 'Zerno Trade', route_from: 'Lviv', route_to: 'Odesa' }, { calculation_id: 'x9', trip_date: '2026-11-09', name: '', client_id: null, route_from: 'Kyiv', route_to: 'Dnipro' }];
    const calcDocs = [{ id: 'd2', kind: 'act', number_text: 'ACT-2', status: 'issued' }, { id: 't1', kind: 'ttn', number_text: '3', status: 'cancelled' }, { id: 's1', kind: 'trip_sheet', number_text: 'PL-4', status: 'issued' }];

    const empty = name === 'listEmpty' || name === 'otherEmpty' || name === 'debtsEmpty';
    const notAccepted = name === 'ttnNewNotAccepted';
    const noReq = name === 'formNoRequisites' || name === 'ttnNoRequisites';
    const rpc = {
        kp_requisites_get: () => (noReq ? [] : [requisites]),
        kp_doc_list: () => (empty ? [] : listDocs), kp_ttn_list: () => (empty ? [] : ttnList), kp_trip_sheet_list: () => (empty ? [] : tsList), kp_doc_signed: () => ['d2'],
        kp_doc_get: ({ p_doc }) => ({ d1: docFull, d2: actFull, d3: cancelled })[p_doc],
        kp_doc_email_log: () => [{ created_at: '2026-11-02T09:30:00Z', to_email: 'jane@example.com', sender_email: 'a@example.com', status: 'sent', error: null }, { created_at: '2026-11-03T09:30:00Z', to_email: 'x@example.com', sender_email: '', status: 'failed', error: 'x' }],
        kp_ttn_get: ({ p_id }) => (p_id === 't2' ? { ...ttnDoc, status: 'cancelled', cancelled_at: '2026-11-05', cancelled_reason: 'dup', calculation_id: null } : ttnDoc),
        kp_trip_sheet_get: ({ p_id }) => ({ s1: tsDoc, s2: tsClosed, s3: tsCancelled })[p_id],
        kp_calc_accepted_list: () => calcs, kp_calc_documents: () => calcDocs, kp_calc_doc_prefill: () => calcPre, kp_ttn_prefill: () => ttnPre,
        kp_driver_list: () => [{ id: 'dr1', full_name: 'Ivan P', license_no: 'ABC123', active: true }],
        kp_vehicles_list: () => [{ id: 'v1', label: 'AA0000AA', make_model: 'DAF XF', vehicle_type: 'tractor', tare_t: 8, max_mass_t: 18 }],
        kp_trailers_list: () => [{ id: 'tr1', plate: 'BB0000BB', make_model: 'Krone', type: 'grain', active: true, tare_t: null, max_mass_t: null }],
        kp_doc_next_number: () => 8, kp_ttn_next_number: () => 4, kp_trip_sheet_next_number: () => 5, kp_doc_trips_for_client: () => trips,
        kp_other_list: () => (empty ? [] : otherRows), kp_client_debts: () => (empty ? [] : debts), kp_contract_list_all: () => [],
    };
    const tables = {
        clients, fleet_vehicles: [{ id: 'v1', label: 'AA0000AA' }], kp_drivers: [{ id: 'dr1', full_name: 'Ivan P', active: true }],
        calculation_clients: [{ calculation_id: 'x1', client_id: 'c1' }], calculations: [{ id: 'x1', status: 'accepted' }],
    };
    const builder = (rows) => {
        let one = false;
        let list = rows || [];
        const q = {
            select: () => q, order: () => q, limit: () => q, insert: () => q, update: () => q, delete: () => q,
            eq: (key, value) => { list = list.filter((r) => r[key] === value); return q; },
            maybeSingle: () => { one = true; return q; },
            then: (ok, fail) => Promise.resolve({ data: one ? list[0] || null : list, error: null }).then(ok, fail),
        };
        return q;
    };
    const supabase = {
        from: (table) => builder(tables[table]),
        rpc: async (fn, args) => {
            if (notAccepted && fn === 'kp_calc_doc_prefill') return { data: null, error: { message: 'CALC_NOT_ACCEPTED' } };
            return { data: rpc[fn] ? rpc[fn](args || {}) : [], error: null };
        },
        storage: { from: () => ({ download: async () => ({ data: null, error: {} }), createSignedUrl: async () => ({ data: null, error: {} }), remove: async () => ({ error: null }) }) },
        auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
    };
    window.tcApiFetch = async (path) => new Response(JSON.stringify(path.includes('/rate') ? { rate: 41.5, rate_date: today } : { configured: name !== 'emailOff' }), { status: 200 });
    const role = name === 'listReadOnly' || name === 'listNewForbidden' || name === 'tsCardReadOnly' ? 'director' : 'owner';
    const app = { supabase, context: { org_id: 'o1', org_name: 'Demo', role, control_plus: true }, user: { email: 'u@example.com', user_metadata: { full_name: 'Ivan Petrenko' } }, canWrite: true, canDelete: true, go() {}, onPlanLost() {}, onCleanup() {} };

    document.getElementById('t-2b2')?.remove();
    document.getElementById('t-2b1')?.remove();
    const box = document.createElement('div');
    box.id = 't-2b2';
    document.body.append(box);
    const wait = () => new Promise((r) => setTimeout(r, 150));
    const click = (...texts) => { const all = (window.__ruOf ? texts.flatMap((t) => [t, window.__ruOf[t]]).filter(Boolean) : texts); [...box.querySelectorAll('button')].find((b) => all.includes(b.textContent.trim())).click(); };
    const docs = (route) => box.append(V.renderDocs(app, route));
    const list = (tab) => docs(tab ? { sub: 'list', tab } : { sub: 'list' });
    const set = (selector, value, type = 'input') => { const el = box.querySelector(selector); el.value = value; el.dispatchEvent(new Event(type, { bubbles: true })); };

    if (name === 'listAll' || name === 'listEmpty' || name === 'listReadOnly') list();
    if (name === 'listTtn') list('ttn');
    if (name === 'listActs') list('acts');
    if (name === 'listInvoices') list('invoices');
    if (name === 'listTripSheets') list('trip_sheets');
    if (name === 'listNewForbidden') docs({ sub: 'new', kind: 'invoice' });
    if (name === 'cancelReason') { list('invoices'); await wait(); await wait(); click('Анулювати…', 'Void…'); click('Анулювати', 'Void'); }
    if (name === 'formNoRequisites' || name === 'formInvoice') docs({ sub: 'new', kind: 'invoice', client: 'c1' });
    if (name === 'formAct') docs({ sub: 'new', kind: 'act' });
    if (name === 'formInvoiceErrors') { docs({ sub: 'new', kind: 'invoice' }); await wait(); await wait(); box.querySelector('form').requestSubmit(); }
    if (name === 'formInvoiceUsd') { docs({ sub: 'new', kind: 'invoice', client: 'c1' }); await wait(); await wait(); const cur = [...box.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'USD')); cur.value = 'USD'; cur.dispatchEvent(new Event('change', { bubbles: true })); }
    if (name === 'formInvoiceTrips') { docs({ sub: 'new', kind: 'invoice', client: 'c1' }); await wait(); await wait(); click('Показати рейси', 'Show trips'); await wait(); box.querySelector('.kpd-trips input[type=checkbox]').click(); click('+ Рядок', '+ Line'); }
    if (name === 'cardInvoice') docs({ sub: 'doc', id: 'd1' });
    if (name === 'cardAct') docs({ sub: 'doc', id: 'd2' });
    if (name === 'cardCancelled') docs({ sub: 'doc', id: 'd3' });
    if (name === 'email' || name === 'emailOff') { docs({ sub: 'doc', id: 'd1' }); await wait(); await wait(); click('Надіслати на пошту', 'Send by email'); await wait(); await wait(); if (name === 'email') { set('.kpd-email input[type=email]', 'bad'); click('Надіслати', 'Send'); } }
    if (name === 'ttnNew') { docs({ sub: 'new', kind: 'ttn' }); await wait(); await wait(); set('#t-client', 'c1', 'change'); await wait(); await wait(); box.querySelector('form').requestSubmit(); }
    if (name === 'ttnNewCalc' || name === 'ttnNewNotAccepted') docs({ sub: 'new', kind: 'ttn', calc: 'x1', client: 'c1' });
    if (name === 'ttnNoRequisites') docs({ sub: 'new', kind: 'ttn' });
    if (name === 'ttnCard') docs({ sub: 'ttn', id: 't1' });
    if (name === 'ttnCardCancelled') docs({ sub: 'ttn', id: 't2' });
    if (name === 'tsNew') { docs({ sub: 'new', kind: 'trip_sheet' }); await wait(); await wait(); box.querySelector('form').requestSubmit(); }
    if (name === 'tsNewCalc') { docs({ sub: 'new', kind: 'trip_sheet', calc: 'x1' }); await wait(); await wait(); const el = box.querySelector('input[maxlength="500"]'); el.value = 'changed'; el.dispatchEvent(new Event('input', { bubbles: true })); }
    if (name === 'tsCardIssued' || name === 'tsCardReadOnly') docs({ sub: 'trip_sheet', id: 's1' });
    if (name === 'tsCardClosed') docs({ sub: 'trip_sheet', id: 's2' });
    if (name === 'tsCardCancelled') docs({ sub: 'trip_sheet', id: 's3' });
    if (name === 'other' || name === 'otherEmpty') list('other');
    if (name === 'otherForm') { list('other'); await wait(); click('Додати файл', 'Add file'); await wait(); await wait(); click('Зберегти', 'Save'); }
    if (name === 'debts' || name === 'debtsEmpty') box.append(V.renderDebts(app));
    if (name === 'requestNotice') box.append(V.requestDocsNotice(app, 'act', 'x1'), V.requestDocsNotice(app, 'ttn', 'x1'));
    for (let i = 0; i < 4; i += 1) await wait();
}

// Значення полів (властивості, а не атрибути DOM): тема й текст листа, вибрані пункти, заповнені з заявки поля.
export function fieldValues() {
    return [...document.querySelectorAll('#t-2b2 input, #t-2b2 select, #t-2b2 textarea')].map((el) => (el.tagName === 'SELECT' ? (el.selectedOptions[0] ? el.selectedOptions[0].textContent : '') : el.value) + (el.checked ? ' [x]' : ''));
}

// Тексти чистих функцій документних модулів (помилки, перевірки, підказки, підписи статусів і таблиць).
export function docMessages() {
    const { docsLib: D, ttnLib: T, ttnHints: H, tsLib: S, stagesLib: G, refuelsLib: R, otherLib: O, tabsLib: B, requestsLib: Q } = window.__kp.libs;
    const out = [];
    const add = (name, value) => out.push(name + ': ' + JSON.stringify(value));
    const codes = (text) => text.split(' ').map((message) => ({ message }));
    add('docStatus', ['invoice', 'act', 'trip_sheet', 'ttn'].flatMap((k) => ['issued', 'partial', 'paid', 'overdue', 'cancelled', 'closed'].map((s) => D.docStatusLabel(k, s) + '/' + D.docStatusLabel(k, s, true))));
    add('lines', [D.validateLines([]), D.validateLines(new Array(201).fill({ title: 'a', qty: 1, price: 1 })), D.validateLines([{ title: '', qty: 1, price: 1 }, { title: 'x'.repeat(501), qty: 1, price: 1 }, { title: 'a', qty: 0, price: 1 }, { title: 'a', qty: 1, price: -1 }, { title: 'a', qty: 1, price: 1, unit: 'u'.repeat(21) }])]);
    add('rate', [D.rateProblem('USD', '', '', today()), D.rateProblem('USD', '41', '', today()), D.rateProblem('USD', '41', '2026-11-11', today()), D.rateProblem('USD', '41', '2026-10-01', today())]);
    function today() { return '2026-11-10'; }
    add('requisites', [D.validateRequisites({}), D.validateRequisites({ legal_name: 'a'.repeat(301), legal_form: 'x', edrpou: '1', ipn: '1', vat_number: '1', vat_payer: true, iban: 'UA1', bank_name: 'b'.repeat(301), act_prefix: '#', default_currency: 'GBP', default_vat_mode: 'q' }), D.validateRequisites({ legal_name: 'a', edrpou: '12345678', ipn: '1234567890', vat_payer: true, iban: 'UA000000000000000000000000000' })]);
    add('asset', [{ type: 'image/gif' }, { type: 'image/png', size: 0 }, { type: 'image/png', size: 1e7 }, { type: 'image/png', size: 9, bytes: [1, 2, 3] }, { type: 'image/png', size: 9, bytes: [255, 216, 255] }].map((x) => D.assetProblem(x)));
    add('docErrors', codes('KP_FORBIDDEN REQUISITES_REQUIRED REQUISITES_ASSET_MISSING REQUISITES_BAD DOC_NUMBER_TAKEN DOC_BAD_NUMBER DOC_BAD_LINES DOC_ZERO_TOTAL DOC_TOTAL_TOO_LARGE DOC_TRIP_FORBIDDEN CALC_NOT_ACCEPTED TRIP_ALREADY_BILLED DOC_BAD_RATE DOC_BAD_CURRENCY DOC_BAD_VAT_MODE DOC_BAD_PARENT DOC_BAD_DUE_DATE DOC_BAD_KIND DOC_NOT_FOUND DOC_ALREADY_CANCELLED DOC_SIGN_ACT_ONLY DOC_CANCEL_REASON DOC_HAS_PAYMENTS DOC_CANCELLED DOC_BAD_STATUS PAYMENT_EXCEEDS PAYMENT_NOT_INVOICE PAYMENT_BAD_DATE PAYMENT_BAD_AMOUNT PAYMENT_BAD_NOTE PAYMENT_NOT_FOUND PAYMENT_ALREADY_VOIDED CLIENT_ARCHIVED BAD_DATE kp_documents_client_id_fkey DOC_ASSETS_NOT_COPIED zzz').map((e) => D.docErrorText(e)));
    add('ttnErrors', codes('KP_FORBIDDEN CALC_NOT_ACCEPTED REQUISITES_REQUIRED TTN_BAD_LINES TTN_MASS_MISMATCH TTN_DRIVER_FORBIDDEN TTN_VEHICLE_FORBIDDEN TTN_BAD_DATA DOC_TRIP_FORBIDDEN DOC_NUMBER_TAKEN DOC_BAD_NUMBER DOC_NOT_FOUND DOC_ALREADY_CANCELLED DOC_CANCEL_REASON DOC_ASSETS_NOT_COPIED CLIENT_NOT_FOUND CLIENT_ARCHIVED VEHICLE_NOT_FOUND VEHICLE_DRIVER_FORBIDDEN DRIVER_BAD_NAME DRIVER_BAD_LICENSE DRIVER_LIMIT DRIVER_BAD_PHONE DRIVER_BAD_PASSPORT DRIVER_BAD_IPN DRIVER_BAD_ADDRESS DRIVER_NOT_FOUND BAD_DATE BAD_PERIOD TTN_FIELD_REQUIRED:place_of_issue TTN_FIELD_INVALID:vehicle.type VEHICLE_FIELD_INVALID:reg_number').map((e) => T.ttnErrorText(e)));
    add('tsErrors', codes('KP_FORBIDDEN CALC_NOT_ACCEPTED TS_NOT_ISSUED TS_CLOSED_IMMUTABLE TS_ODOMETER_DECREASE TS_RETURN_BEFORE_DEPART TS_PRETRIP_LOCKED TS_FUEL_NEGATIVE TS_BAD_DATA DOC_IMMUTABLE DOC_NUMBER_TAKEN DOC_CANCEL_REASON DOC_NOT_FOUND TS_FIELD_REQUIRED:driver.full_name TS_FIELD_INVALID:stages.tonnage TTN_FIELD_INVALID:return_at DRIVER_NOT_FOUND').map((e) => S.tsErrorText(e)));
    add('ttnValid', [T.validateTtn({}), T.validateTtn({ place_of_issue: 'a\u0001', shipper: { code: 'x' }, customer: { address: 'a' }, forwarder: { name: 'a' }, vehicle: { trailer_reg_number: 'x', length_m: 40 }, tare_t: 'x', cargo_gross_t: 5, cargo_net_t: 9, places_count: 1.5, total_amount: -1, vat_amount: 5, lines: [{}, { cargo_name: 'a', owner_price: true, price: 1 }, { cargo_name: 'a', gross_t: 'x' }] }), T.validateTtn({ cargo_gross_t: 5, lines: [{ cargo_name: 'a', gross_t: 1 }] }), T.validateTtn({ lines: new Array(51).fill({ cargo_name: 'a' }) })]);
    add('masses', [T.massWarning(20, 30, 40), T.trainMasses({ tare_t: null, max_mass_t: null }, { tare_t: 1 }, true), T.trainMasses({ tare_t: 8, max_mass_t: 18 }, { tare_t: 7, max_mass_t: 22 }, true), T.trainMasses({ tare_t: 8, max_mass_t: 18 }, null, false)]);
    add('hints', ['client', 'doc_date', 'number', 'customer.name', 'customer.code', 'customer.address', 'shipper.name', 'consignee.name', 'vehicle_pick', 'driver_pick', 'trailer_pick', 'vehicle.make_model', 'vehicle.type', 'vehicle.reg_number', 'driver.full_name', 'driver.license_no', 'vehicle.trailer_make_model', 'vehicle.trailer_type', 'vehicle.trailer_reg_number', 'vehicle.length_m', 'vehicle.width_m', 'vehicle.height_m', 'transport_kind', 'vehicle_parking_place', 'place_of_issue', 'load_point', 'unload_point', 'readdressing', 'line.cargo_name', 'line.unit', 'line.places', 'line.price', 'line.amount', 'line.packaging', 'line.gross_t', 'line.owner_price', 'line.bulk', 'line.docs', 'line.temperature', 'line.animal_id', 'line.animal_kind', 'cargo_net_t', 'cargo_gross_t', 'tare_t', 'max_mass_t', 'total_mass', 'places_count', 'accompanying_docs', 'total_amount', 'vat_amount', 'seal_note', 'op_gross', 'op_tare', 'op_net', 'op_arrival', 'op_departure', 'op_idle', 'received_by', 'released_by', 'accepted_by'].map((k) => H.ttnHint(k)));
    add('tsValid', [S.validateTripSheet(S.emptyTripSheet('')), S.validateTripSheet({ ...S.emptyTripSheet('2026-11-10'), valid_to: '2026-11-01', depart: { odometer: -1 } })]);
    add('tsCalc', [S.calcTripSheet({}), S.calcTripSheet({ depart_odometer: 10, return_odometer: 5, depart_fuel_left: 1, return_fuel_left: 9 }), S.calcTripSheet({ depart_odometer: 1, return_odometer: 5, depart_fuel_left: 1, return_fuel_left: 9 }), S.NORM_NEEDS_LOADED_KM]);
    add('stages', [G.validateStages(new Array(51).fill({})), G.validateStages([{ loaded_km: -1, arrive_load_at: '2026-11-02T00:00', depart_load_at: '2026-11-01T00:00', arrive_unload_at: '2026-11-02T00:00', depart_unload_at: '2026-11-01T00:00' }])]);
    add('refuels', [R.validateRefuels(new Array(51).fill({})), R.validateRefuels([{ liters: '', place: 'a' }, { liters: -1, price_per_l: -1, pay_method: 'x' }]), R.PAY_METHODS]);
    add('close', [G.closeProblems({}), G.closeProblems({ return_at: '2026-11-01T00:00', return_odometer: -1 }, { depart_at: '2026-11-05T00:00:00Z' }), G.closeProblems({ return_at: '2026-11-01T00:00', return_odometer: 1 }, { depart_odometer: 10 })]);
    add('loadedKm', [G.loadedKmWarning(100, 50, true), G.loadedKmWarning(100, 50, false)]);
    add('totals', [G.totalsRows({ distance_km: 10, trips: 0, fuel_diff: 5 }), G.totalsRows({ distance_km: null, fuel_diff: -5, loaded_warning: 'w' }), G.totalsRows({ distance_km: 10, fuel_diff: 0, trips: 2, fuel_norm: 3 })]);
    const doc = { number: 4, status: 'closed', doc_date: '2026-11-05', return_at: '2026-11-06T15:00:00Z', carrier: { name: 'C', code: '1' }, task: {}, vehicle: {}, driver: {}, medical_by: 'a', medical_ok: true, tech_at: '2026-11-05T01:00:00Z', tech_ok: true, medical_post_ok: true, mech_return_by: 'b', mech_return_accepted: true };
    add('sections', [S.tsHeading(doc), S.tsSections(doc), S.tsSections({ ...doc, status: 'issued' })[4], S.tsSections({ ...doc, status: 'cancelled' })[4], G.tsFrontMarks(doc), G.tsBackSections(doc), G.STAGE_COLUMNS, R.REFUEL_COLUMNS, R.tsRefuelRows({ refuels: [{ pay_method: 'cash', liters: 1, price_per_l: 2 }] })]);
    add('files', [S.tsFileName(doc), D.docFileName({ kind: 'act', number: 1, doc_date: '2026-11-01', status: 'cancelled' }), T.ttnFileName({ number: 1, doc_date: '2026-11-01' })]);
    add('other', [null, { name: 'a.zip' }, { name: 'a.pdf', size: 0 }, { name: 'a.pdf', size: 1e8 }].map((f) => O.otherFileProblem(f)));
    add('otherErrors', ['OTHER_FILE_TOO_BIG', 'OTHER_FILE_MISSING', 'OTHER_FILE_BAD', 'OTHER_LINK_NOT_FOUND', 'OTHER_CANCELLED', 'OTHER_REASON', 'OTHER_FILE_STILL_THERE', 'OTHER_NOT_FOUND', 'OTHER_BAD', 'KP_FORBIDDEN', ''].map((m) => O.otherErrorText(m)));
    add('contractCancel', ['CONTRACT_REASON', 'CONTRACT_ALREADY_CANCELLED', 'CONTRACT_NOT_FOUND', 'KP_FORBIDDEN', ''].map((m) => O.contractCancelErrorText(m)));
    add('tabs', ['all', 'ttn', 'acts', 'invoices', 'trip_sheets', 'contracts', 'other'].map((t) => B.statusOptions(t)));
    add('badges', [{ status: 'cancelled' }, { expired: true }, { expiring_soon: true }, {}].map((r) => B.validityBadge(r)));
    add('requests', [Q.duplicateWarning('act', [{ kind: 'act', number_text: '1' }]), Q.duplicateWarning('trip_sheet', [{ kind: 'trip_sheet', number_text: '2' }]), Q.duplicateWarning('ttn', [{ kind: 'ttn', number_text: '1' }]), Q.duplicateWarning('invoice', [{ kind: 'invoice', number_text: '1' }]), Q.requestOptionLabel({}, String), ['ttn', 'act', 'invoice', 'trip_sheet', 'zz'].map((k) => Q.docKindNoun(k))]);
    return out;
}

export async function snapshot2b2(page) {
    await page.clock.setFixedTime(new Date('2026-11-10T10:00:00Z'));
    const out = {};
    for (const name of SCREENS) {
        await page.evaluate(mountDocs, name);
        out[name] = [...await serializeDom(page, ['#t-2b2']), '### values', ...await page.evaluate(fieldValues)];
    }
    out.messages = await page.evaluate(docMessages);
    return out;
}
