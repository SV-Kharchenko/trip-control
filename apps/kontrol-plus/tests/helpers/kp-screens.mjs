// Екрани фази 2b-1 (клієнти, договори, реквізити, автопарк-шаблон, реєстр заявок, вікно заявки) у браузерному харнесі kp-app.mjs
// з фіктивними app / Supabase і фіксованим часом. Використовують golden uk-DOM і en-тести.
import { serializeDom } from './kp-app.mjs';

// Усе нижче виконується в сторінці (рядок-функція Playwright): мережі й входу немає.
export async function mount(name) {
    const V = window.__kp.views;
    const client = {
        id: 'c1', org_id: 'o1', name: 'Zerno Trade', legal_name: 'Zerno Trade LLC', legal_form: 'tov', edrpou: '12345678', ipn: '', vat_payer: true, vat_number: '',
        iban: 'UA213223130000026007233566001', bank_name: 'Demo Bank', legal_address: 'Kyiv, 1', postal_address: 'Lviv, 2', signer_name: 'John Doe',
        signer_position: 'CEO', contact_name: 'Jane', phone: '+380 50 000 00 00', email: 'jane@example.com', notes: 'note', contract_no: '7', contract_date: '2026-01-15',
        payment_terms_days: null, archived_at: null, created_at: '2026-02-03T10:00:00Z',
    };
    const data = {
        clients: [client, { ...client, id: 'c2', name: 'Agro Demo', legal_form: 'fop', edrpou: '', ipn: '1234567890', vat_payer: false }, { ...client, id: 'c3', name: 'Old', legal_form: 'other', archived_at: '2026-01-01' }],
        requisites: { legal_name: 'Carrier LLC', legal_form: 'tov', edrpou: '123', ipn: '', vat_payer: true, vat_number: '', iban: '', bank_name: 'Demo Bank', legal_address: 'Kyiv', doc_place: 'Kyiv', signer_name: 'John', signer_position: 'CEO', invoice_prefix: 'INV-', act_prefix: '', ttn_prefix: '', default_currency: 'UAH', default_vat_mode: 'net', signature_path: null, stamp_path: null },
        contracts: [
            { id: 'k1', client_id: 'c1', client_name: 'Zerno Trade', number: '7', contract_date: '2026-01-15', subject: 'Transport', valid_until: '2026-12-31', status: 'draft', file_path: 'o1/k1/scan.pdf', signed_path: null, sig_path: null, file_name: 'scan.pdf', sign_method: null, expired: false, expiring_soon: false },
            { id: 'k2', client_id: 'c1', client_name: 'Zerno Trade', number: '8', contract_date: '2025-01-15', subject: '', valid_until: '2025-12-31', status: 'signed', file_path: 'o1/k2/scan.pdf', signed_path: 'o1/k2/signed.pdf', sig_path: 'o1/k2/sig.p7s', file_name: null, sign_method: 'kep', signed_at: '2025-02-01', expired: true, expiring_soon: false },
            { id: 'k3', client_id: 'c2', client_name: 'Agro Demo', number: '9', contract_date: '2025-03-01', subject: 'x', valid_until: null, status: 'cancelled', cancel_reason: 'dup', file_path: null, signed_path: null, sig_path: null, expired: false, expiring_soon: false },
        ],
        history: [
            { calculation_id: 't1', trip_date: '2026-11-03', name: 'Kyiv run', status: 'accepted', rate: 700, distance_km: 540, tonnage: 22, plan_revenue: 90000, plan_profit: 10000, fact_revenue: 91000, fact_profit: 9000, author_email: 'a@example.com' },
            { calculation_id: 't2', trip_date: '2026-11-04', name: '', route_from: 'Lviv', route_to: 'Odesa', status: 'pending', rate: null, distance_km: null, tonnage: null, plan_revenue: null, plan_profit: null, fact_revenue: null, fact_profit: null, author_email: '' },
        ],
        trips: [{ calculation_id: 't3', can_link: true, trip_date: '2026-11-05', name: 'Free trip', status: 'done', plan_revenue: 1000, plan_profit: 100 }],
        docs: [{ id: 'd1', kind: 'invoice', status: 'issued', doc_date: '2026-11-01', number: 5, number_text: 'INV-5', total: 1000, currency: 'UAH', debt: 500, pay_status: 'partial' }],
        debts: [{ client_id: 'c1', currency: 'UAH', debt: 500, overdue: 200, overdue_days: 12 }],
    };
    const rpc = {
        kp_requisites_get: () => [data.requisites], kp_contract_list: () => data.contracts.filter((c) => c.client_id === 'c1'), kp_contract_list_all: () => data.contracts,
        client_history: () => data.history, kp_trips: () => data.trips, kp_doc_list: () => data.docs, kp_client_debts: () => data.debts,
    };
    const builder = (rows) => {
        let one = false;
        let list = rows;
        const q = {
            select: () => q, order: () => q, limit: () => q, insert: () => q, update: () => q, delete: () => q,
            eq: (key, value) => { list = list.filter((r) => r[key] === value); return q; },
            maybeSingle: () => { one = true; return q; },
            then: (ok, fail) => Promise.resolve({ data: one ? list[0] || null : list, error: null }).then(ok, fail),
        };
        return q;
    };
    const supabase = {
        from: (table) => builder(table === 'clients' ? data.clients : []),
        rpc: async (fn) => ({ data: rpc[fn] ? rpc[fn]() : [], error: null }),
        storage: { from: () => ({ download: async () => ({ data: null, error: {} }), createSignedUrl: async () => ({ data: null, error: {} }) }) },
        auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) },
    };
    window.tcApiFetch = async () => new Response(JSON.stringify({ kep: { widget_url: null, sign_url: 'https://id.gov.ua/sign' } }), { status: 200 });
    const role = name === 'requisitesReadOnly' ? 'logist' : 'owner';
    const app = { supabase, context: { org_id: 'o1', org_name: 'Demo', role, control_plus: true }, canWrite: true, canDelete: true, go() {}, onPlanLost() {}, onCleanup() {} };
    document.getElementById('t-2b1')?.remove();
    const box = document.createElement('div');
    box.id = 't-2b1';
    document.body.append(box);
    const wait = () => new Promise((r) => setTimeout(r, 120));
    const set = (selector, value, type = 'input') => { const el = box.querySelector(selector); el.value = value; el.dispatchEvent(new Event(type, { bubbles: true })); };
    const click = (...texts) => { const all = (window.__ruOf ? texts.flatMap((t) => [t, window.__ruOf[t]]).filter(Boolean) : texts); [...box.querySelectorAll('button')].find((b) => all.includes(b.textContent)).click(); };

    if (name === 'clients') box.append(V.renderClients(app));
    if (name === 'clientsEmpty') box.append(V.renderClients({ ...app, supabase: { ...supabase, from: () => builder([]) }, canWrite: false }));
    if (name === 'clientCard') box.append(V.renderClientCard(app, 'c1'));
    if (name === 'clientNew') { box.append(V.renderClientForm(app, null)); box.querySelector('form').requestSubmit(); }
    if (name === 'clientInvalid') {
        box.append(V.renderClientForm(app, null));
        for (const [id, value] of [['#f-name', 'x'.repeat(201)], ['#f-edrpou', '123'], ['#f-ipn', '1111111111'], ['#f-vat_number', '1'], ['#f-iban', 'UA00'], ['#f-email', 'bad'], ['#f-payment_terms_days', '999']]) set(id, value);
        box.querySelector('form').requestSubmit();
    }
    if (name === 'requisites' || name === 'requisitesReadOnly') box.append(V.renderCabinetRequisites(app));
    if (name === 'contracts') { box.append(V.renderContracts(app, client)); await wait(); click('Додати договір', 'Add contract'); await wait(); click('Зберегти', 'Save'); }
    if (name === 'contractsTab') { box.append(V.renderContractsTab(app, { canWrite: true, isOwner: true })); await wait(); click('Додати договір', 'Add contract'); await wait(); click('Зберегти', 'Save'); }
    if (name === 'fleetCards') {
        for (const [title, specs] of [['A', V.VEHICLE_FIELDS], ['B', V.TRAILER_FIELDS], ['C', V.DRIVER_FIELDS]]) {
            box.append(V.cardLayout({ title, fields: specs.map((s) => (s.section ? V.sectionTitle(s.section) : V.cardField(s, '').row)), back() {} }));
        }
        box.append(V.renderRegistry(app, { id: 'kpv', title: 'T', searchLabel: 'S', searchPlaceholder: 'p', addLabel: '+', canAdd: true, emptyText: 'empty', columns: [{ label: 'N', cell: (r) => r.n }], load: async () => [{ n: '1' }], match: () => true, rowTitle: (r) => r.n, renderCard: () => '', onError() {} }));
    }
    if (name === 'linkClient') { box.append(V.linkClientPanel(app, { kind: 'ttn', calcId: 't1', onLinked() {} })); await wait(); box.querySelector('button').click(); }
    await wait();
    await wait();
}

// Реєстр заявок і вікно заявки: код сайту (index.html, лише Контроль+).
export async function mountRegistry() {
    currentOrgRole = 'owner';
    currentWorkMode = 'team';
    currentUserId = 'u1';
    registryDocs = {
        a1: { contract_no: '7', client_id: 'c1', docs: [{ id: 'd1', kind: 'invoice', status: 'issued', number: 'INV-5' }, { id: 'd2', kind: 'act', status: 'cancelled', number: 'ACT-1' }], invoice_total: 1000 },
        a2: { docs: [] },
    };
    const rows = [
        { id: 'a1', registry_no: '12', trip_date: '2026-11-03', route_name: 'Kyiv run', status: 'accepted', client_name: 'Zerno Trade', vehicles: [], user_id: 'u1', distance_km: 540, revenue: 90000, profit: 10000, fact_profit: 9000 },
        { id: 'a2', registry_no: '13', trip_date: '2026-11-04', route_name: 'Lviv run', status: 'cancelled', cancel_reason: '', client_name: '', vehicles: [], user_id: 'u1', distance_km: null, revenue: null, profit: null, fact_profit: null },
    ];
    registryState.rows = rows;
    registryState.total = 2;
    registryState.loaded = true;
    registryState.totals = { count: 2, cancelled: 1, revenue: 90000, profit_plan: 10000, profit_fact: 9000, fact_count: 1, distance: 540 };
    document.getElementById('registry-section').classList.remove('kp-reg');
    for (const id of ['registry-quick', 'registry-cols-btn', 'registry-cols-menu', 'registry-csv-mode']) document.getElementById(id)?.closest('#registry-quick, .kp-reg-cols, #registry-csv-mode')?.remove();
    registryKpEnhance();
    registryRender();
    registryColsMenuToggle();
}

export const SCREENS = ['clients', 'clientsEmpty', 'clientCard', 'clientNew', 'clientInvalid', 'requisites', 'requisitesReadOnly', 'contracts', 'contractsTab', 'fleetCards', 'linkClient'];

export async function snapshot2b1(page) {
    await page.clock.setFixedTime(new Date('2026-11-10T10:00:00Z'));
    const out = {};
    for (const name of SCREENS) {
        await page.evaluate(mount, name);
        out[name] = await serializeDom(page, ['#t-2b1']);
    }
    await page.evaluate(() => document.getElementById('t-2b1')?.remove());
    await page.evaluate(mountRegistry);
    out.registry = await serializeDom(page, ['#registry-section']);
    out.requestWindow = await page.evaluate(async () => {
        const box = document.createElement('div');
        box.id = 't-2b1';
        document.body.append(box);
        const info = await kpRequestInfo('a1');
        box.append(window.__kp.views.drawRequest(info, { close: async () => {} }, () => {}));
        const info2 = await kpRequestInfo('a2');
        box.append(window.__kp.views.drawRequest(info2, { close: async () => {} }, () => {}));
        return true;
    }).then(() => serializeDom(page, ['#t-2b1']));
    out.messages = await page.evaluate(() => window.__kp.messages());
    return out;
}
