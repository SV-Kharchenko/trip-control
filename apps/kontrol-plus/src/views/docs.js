// Вкладка «Документи» (етапи 4a, 4b): підвкладки Усі · Договори · ТТН / Подорожній лист · Акти · Інше (список рахунків, актів і ТТН, створення, картка).
// «Борги» живуть у «План/факт», «Авто й водії» — в «Автопарку» і «Водіях», «Реквізити» — у «Реквізитах компанії». Права — з kp_context(): пишуть owner / logist, анулює й змінює
// реквізити лише owner, director — перегляд. Кнопки без права приховані, але база однаково перевіряє кожну дію.
import { h, clear, spinner, notice, toast, confirmButton } from '../ui.js';
import { fmtUiDate as fmtDate, kyivDate, monthRange, daysBetween } from '../lib/format.js';
import {
    DOC_KIND_LABELS, docStatusKey, docStatusLabel, docsAccess, docErrorText, docNumberText, uiAmount as fmtAmount, isMissingFeature,
} from '../lib/docs.js';
import { ttnErrorText } from '../lib/ttn.js';
import { tsErrorText } from '../lib/trip-sheet.js';
import { downloadDocPdf, downloadDocXlsx, downloadTripSheetPdf, downloadTtnPdf } from '../lib/docs-pdf-client.js';
import { isPlanError } from '../lib/errors.js';
import { renderDocForm } from './docs-form.js';
import { renderDocCard } from './docs-card.js';
import { renderTtnForm } from './docs-ttn-form.js';
import { renderTtnCard } from './docs-ttn-card.js';
import { renderTripSheetForm } from './docs-ts-form.js';
import { renderTripSheetCard } from './docs-ts-card.js';
import { requestPicker } from './docs-request-picker.js';
import { TAB_DOC_KIND, filterRows, rememberDocsList } from '../lib/docs-requests.js';
import { statusOptions } from '../lib/docs-tabs.js';
import { renderContractsTab } from './docs-contracts.js';
import { renderOtherDocs } from './docs-other.js';
import { lazyPair, tr } from '../lib/i18n.js';

export function docsTabs() {
    return [
        { key: 'all', hash: '#/docs', label: tr('kpa.docs.tab_all', 'Усі') },
        { key: 'contracts', hash: '#/docs/tab/contracts', label: tr('kpa.docs.tab_contracts', 'Договори') },
        { key: 'ttn', hash: '#/docs/tab/ttn', label: tr('kpa.term.ttn', 'ТТН') },
        { key: 'acts', hash: '#/docs/tab/acts', label: tr('kpa.docs.tab_acts', 'Акти') },
        { key: 'invoices', hash: '#/docs/tab/invoices', label: tr('kpa.docs.tab_invoices', 'Рахунки') },
        { key: 'trip_sheets', hash: '#/docs/tab/trip_sheets', label: tr('kpa.docs.tab_ts', 'Подорожні листи') },
        { key: 'other', hash: '#/docs/tab/other', label: tr('kpa.docs.tab_other', 'Інше') },
    ];
}

// Кожна вкладка показує свій вид документів: ТТН, акти, рахунки, подорожні листи (вкладка «Усі» — усі разом).
const TAB_KIND = TAB_DOC_KIND;

// Документ за id і видом: рахунок / акт — kp_doc_get, ТТН — kp_ttn_get, подорожній лист — kp_trip_sheet_get.
async function fetchDoc(app, id, kind) {
    const fn = kind === 'ttn' ? 'kp_ttn_get' : kind === 'trip_sheet' ? 'kp_trip_sheet_get' : 'kp_doc_get';
    const { data, error } = await app.supabase.rpc(fn, kind === 'ttn' || kind === 'trip_sheet' ? { p_id: id } : { p_doc: id });
    if (error) throw error;
    return data;
}

function exportError(error, kind) {
    if (error && error.message && /font|fetch|import/i.test(error.message)) return tr('kpa.docs.prepare_failed', 'Не вдалося підготувати файл. Спробуйте ще раз.');
    if (kind === 'trip_sheet') return tsErrorText(error);
    return kind === 'ttn' ? ttnErrorText(error) : docErrorText(error);
}

// Excel за id: ті самі дані, що й PDF; модуль xlsx вантажиться лише по кнопці.
export function excelButton(app, id, kind, label = 'Excel', cls = 'btn btn-sm') {
    return h('button', {
        type: 'button', class: cls,
        onclick: async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            try {
                await downloadDocXlsx(await fetchDoc(app, id, kind));
            } catch (error) {
                toast(exportError(error, kind), 'error');
            } finally {
                button.disabled = false;
            }
        },
    }, label);
}

// Для актів: «Створено» / «Підписано» / «Анульовано»; для рахунків і ТТН — статус оплати як було.
export function statusBadge(status, kind = null, signed = false) {
    return h('span', { class: 'kpd-st kpd-st-' + docStatusKey(kind, status, signed) }, docStatusLabel(kind, status, signed));
}

// Які з актів підписані (kp_doc_signed); без міграції — порожньо.
export async function signedActs(app, rows) {
    const ids = (rows || []).filter((r) => r.kind === 'act').map((r) => r.id);
    if (!ids.length) return new Set();
    try {
        const { data, error } = await app.supabase.rpc('kp_doc_signed', { p_ids: ids });
        return error ? new Set() : new Set(data || []);
    } catch {
        return new Set();
    }
}

export function missingNotice() {
    return notice(tr('kpa.docs.not_enabled', 'Розділ «Документи» ще не ввімкнено для вашої компанії (міграцію бази не застосовано).'), 'info');
}

// Помилка запиту розділу: немає тарифу — екран Контроль+, немає міграції — пояснення, інакше — текст помилки.
export function showError(app, box, error) {
    if (isPlanError(error)) {
        app.onPlanLost();
        return;
    }
    clear(box, isMissingFeature(error) ? missingNotice() : notice(docErrorText(error)));
}

// PDF за id: документ з kp_doc_get / kp_ttn_get, підпис і печатка — зі Storage. ТТН — copies (1 або 3 примірники).
export function pdfButton(app, id, label = 'PDF', cls = 'btn btn-sm', kind = null, copies = () => 1) {
    return h('button', {
        type: 'button', class: cls,
        onclick: async (event) => {
            const button = event.currentTarget;
            button.disabled = true;
            try {
                const data = await fetchDoc(app, id, kind);
                if (kind === 'ttn') await downloadTtnPdf(app, data, { copies: copies() });
                else if (kind === 'trip_sheet') await downloadTripSheetPdf(data);
                else await downloadDocPdf(app, data);
            } catch (error) {
                toast(exportError(error, kind), 'error');
            } finally {
                button.disabled = false;
            }
        },
    }, label);
}

// Анулювання з причиною: перше натискання показує поле причини, далі — підтвердження другим натисканням.
// ТТН — kp_ttn_cancel, рахунок / акт — kp_doc_cancel.
export function cancelControl(app, doc, onDone) {
    const box = h('div', { class: 'kpd-cancel' });
    const open = () => {
        const reason = h('input', { type: 'text', maxlength: 500, placeholder: tr('kpa.doc.void_reason', 'Причина анулювання'), 'aria-label': tr('kpa.doc.void_reason', 'Причина анулювання'), class: 'grow' });
        const run = async () => {
            const text = reason.value.trim();
            if (!text) {
                toast(tr('kpa.doc.need_reason', 'Вкажіть причину анулювання'), 'error');
                reason.focus();
                return;
            }
            const isTtn = doc.kind === 'ttn';
            const isTs = doc.kind === 'trip_sheet';
            const { error } = await app.supabase.rpc(isTtn ? 'kp_ttn_cancel' : isTs ? 'kp_trip_sheet_cancel' : 'kp_doc_cancel', isTtn || isTs ? { p_id: doc.id, p_reason: text } : { p_doc: doc.id, p_reason: text });
            if (error) {
                toast(isTtn ? ttnErrorText(error) : isTs ? tsErrorText(error) : docErrorText(error), 'error');
                return;
            }
            toast(tr('kpa.docs.cancelled_toast', '{kind} № {number} анульовано', { kind: DOC_KIND_LABELS[doc.kind], number: docNumberText(doc) }));
            onDone();
        };
        clear(box, reason, confirmButton(tr('kpa.doc.void', 'Анулювати'), tr('kpa.doc.void_confirm', 'Точно анулювати?'), run, 'btn btn-sm btn-danger'),
            h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => clear(box, start()) }, tr('kpa.common.cancel', 'Скасувати')));
        reason.focus();
    };
    const start = () => h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: open }, tr('kpa.doc.void_ellipsis', 'Анулювати…'));
    clear(box, start());
    return box;
}

// ТТН у рядку загального списку (поля як у kp_doc_list; оплат і боргу немає).
export function ttnListRow(r) {
    return {
        ...r, kind: 'ttn', currency: 'UAH', total: r.total_amount, paid: null, debt: null, due_date: null,
        pay_status: r.status === 'cancelled' ? 'cancelled' : 'issued',
    };
}

// Подорожній лист у рядку загального списку (суми, оплат і боргу немає).
export function tsListRow(r) {
    return { ...r, kind: 'trip_sheet', currency: 'UAH', total: null, paid: null, debt: null, due_date: null, pay_status: r.status };
}

// Статус фільтра → p_status для kp_trip_sheet_list: issued | closed | cancelled; решта (оплати) подорожніх листів не стосуються.
export function tsStatusFilter(status) {
    if (!status) return { include: true, value: null };
    if (status === 'issued' || status === 'closed' || status === 'cancelled') return { include: true, value: status };
    return { include: false, value: null };
}

// Статус фільтра → p_status для kp_ttn_list; null — ТТН у вибірку не потрапляють (оплати бувають лише в рахунків).
export function ttnStatusFilter(status) {
    if (!status) return { include: true, value: null };
    if (status === 'issued' || status === 'cancelled') return { include: true, value: status };
    return { include: false, value: null };
}

// Кнопка створення за вкладкою «Документів»: на кожній вкладці — лише свій вид (рахунок, акт, ТТН, подорожній лист), на решті її немає.
// Створення договорів і файлів «Іншого» живе у власних вкладках (docs-contracts.js, docs-other.js).
const CREATE_BUTTONS = {
    invoices: lazyPair('#/docs/new/invoice', () => tr('kpa.client.new_invoice', 'Створити рахунок')),
    acts: lazyPair('#/docs/new/act', () => tr('kpa.client.new_act', 'Створити акт')),
    ttn: lazyPair('#/docs/new/ttn', () => tr('kpa.docs.create_ttn', 'Створити ТТН')),
    trip_sheets: lazyPair('#/docs/new/trip_sheet', () => tr('kpa.docs.create_ts', 'Створити подорожній лист')),
};
export function createButtonsFor(tab) {
    const entry = CREATE_BUTTONS[tab];
    return entry ? [h('a', { class: 'btn btn-primary', href: entry[0] }, entry[1])] : [];
}


// Підсумки списку окремо за валютами (лише активні рахунки).
export function listTotals(rows) {
    const out = {};
    for (const r of rows || []) {
        if (r.kind !== 'invoice' || r.status !== 'issued') continue;
        const t = out[r.currency] || (out[r.currency] = { total: 0, debt: 0 });
        t.total = Math.round((t.total + Number(r.total || 0)) * 100) / 100;
        t.debt = Math.round((t.debt + Number(r.debt || 0)) * 100) / 100;
    }
    return out;
}

// Компактне inline-поле фільтра: підпис зліва, поле за змістом.
const labeled = (text, control) => h('label', { class: 'kpd-f' }, h('span', null, text), control);

function renderDocList(app, access, presetKind = '', tab = '') {
    const range = monthRange(kyivDate());
    const from = h('input', { type: 'date', value: range.from, 'aria-label': tr('kpa.contract.period_from', 'Період з') });
    const to = h('input', { type: 'date', value: range.to, 'aria-label': tr('kpa.contract.period_to_label', 'Період по') });
    const kind = h('select', { 'aria-label': tr('kpa.docs.doc_type', 'Тип документа') },
        h('option', { value: '' }, tr('kpa.docs.all_docs', 'Усі документи')), h('option', { value: 'invoice' }, tr('kpa.docs.tab_invoices', 'Рахунки')), h('option', { value: 'act' }, tr('kpa.docs.tab_acts', 'Акти')),
        h('option', { value: 'ttn' }, tr('kpa.term.ttn', 'ТТН')), h('option', { value: 'trip_sheet' }, tr('kpa.docs.tab_ts', 'Подорожні листи')),
        h('option', { value: 'ttn_group' }, tr('kpa.docs.ttn_and_ts', 'ТТН і подорожні листи')));
    kind.value = presetKind;
    const number = h('input', { type: 'search', placeholder: '№', 'aria-label': tr('kpa.docs.number_aria', 'Номер документа'), size: 8 });
    const vehicle = h('input', { type: 'search', placeholder: tr('kpa.docs.vehicle_driver', 'Авто / водій'), 'aria-label': tr('kpa.docs.vehicle_or_driver', 'Авто або водій'), size: 12 });
    const status = h('select', { 'aria-label': tr('kpa.common.status', 'Статус') }, statusOptions(tab || 'all').map(([value, label]) => h('option', { value }, label)));
    const client = h('select', { 'aria-label': tr('kpa.common.client', 'Клієнт') }, h('option', { value: '' }, tr('kpa.contract.all_clients', 'Усі клієнти')));
    const list = h('div', { class: 'list' }, spinner());

    async function loadClients() {
        const { data } = await app.supabase.from('clients').select('id, name, archived_at').order('name', { ascending: true }).limit(2000);
        for (const c of data || []) client.append(h('option', { value: c.id }, c.name + (c.archived_at ? tr('kpa.doc.archived_tag', ' (архів)') : '')));
    }

    async function load() {
        if (!from.value || !to.value || from.value > to.value || daysBetween(from.value, to.value) > 731) {
            clear(list, notice(tr('kpa.ttn.e_period', 'Перевірте період: «з» не пізніше «по», не довше двох років.')));
            return;
        }
        clear(list, spinner());
        // Рахунки й акти — kp_doc_list, ТТН — kp_ttn_list (окрема таблиця 4b); «Усі документи» — обидва, за датою.
        const ttnFilter = ttnStatusFilter(status.value);
        const tsFilter = tsStatusFilter(status.value);
        const wantDocs = !['ttn', 'trip_sheet', 'ttn_group'].includes(kind.value);
        const wantTtn = ['', 'ttn', 'ttn_group'].includes(kind.value) && ttnFilter.include;
        const wantTs = ['', 'trip_sheet', 'ttn_group'].includes(kind.value) && tsFilter.include;
        const [docsRes, ttnRes, tsRes] = await Promise.all([
            wantDocs ? app.supabase.rpc('kp_doc_list', {
                p_kind: kind.value || null, p_from: from.value, p_to: to.value, p_client: client.value || null, p_status: status.value || null,
            }) : { data: [] },
            wantTtn ? app.supabase.rpc('kp_ttn_list', { p_from: from.value, p_to: to.value, p_client: client.value || null, p_status: ttnFilter.value }) : { data: [] },
            wantTs && !client.value ? app.supabase.rpc('kp_trip_sheet_list', { p_from: from.value, p_to: to.value, p_status: tsFilter.value }) : { data: [] },
        ]);
        if (docsRes.error) return showError(app, list, docsRes.error);
        // Міграцію 4b ще не застосовано: у «Усіх документах» — без ТТН, у фільтрі «ТТН» — пояснення.
        if (ttnRes.error && (kind.value === 'ttn' || !isMissingFeature(ttnRes.error))) {
            if (kind.value === 'ttn' && isMissingFeature(ttnRes.error)) return clear(list, notice(tr('kpa.docs.ttn_not_enabled', 'ТТН ще не ввімкнено для вашої компанії (міграцію бази етапу 4b не застосовано).'), 'info'));
            return showError(app, list, ttnRes.error);
        }
        // Міграції подорожніх листів ще немає: у «Усіх» їх просто не видно, у фільтрі «Подорожні листи» — пояснення.
        if (tsRes.error && (kind.value === 'trip_sheet' || !isMissingFeature(tsRes.error))) {
            if (kind.value === 'trip_sheet' && isMissingFeature(tsRes.error)) return clear(list, notice(tr('kpa.docs.ts_not_enabled', 'Подорожні листи ще не ввімкнено для вашої компанії (міграцію бази не застосовано).'), 'info'));
            return showError(app, list, tsRes.error);
        }
        const rows = filterRows([...(docsRes.data || []), ...(ttnRes.error ? [] : (ttnRes.data || []).map(ttnListRow)), ...(tsRes.error ? [] : (tsRes.data || []).map(tsListRow))],
            { number: number.value, vehicle: vehicle.value })
            .sort((a, b) => String(b.doc_date).localeCompare(String(a.doc_date)) || String(a.kind).localeCompare(String(b.kind)) || Number(b.number) - Number(a.number));
        if (!rows.length) {
            clear(list, h('div', { class: 'empty' }, h('p', null, tr('kpa.docs.empty_period', 'За цей період документів немає.')),
                access.canWrite && createButtonsFor(tab).length ? h('p', { class: 'muted small' }, tr('kpa.docs.empty_hint', 'Створіть документ кнопками вгорі.')) : null));
            return;
        }
        const totals = listTotals(rows);
        const signed = await signedActs(app, rows);
        clear(list,
            h('div', { class: 'table-wrap kpr-cards' }, h('table', { class: 'table' },
                h('thead', null, h('tr', null, [tr('kpa.common.date', 'Дата'), '№', tr('kpa.client.col_type', 'Тип'), tr('kpa.common.client', 'Клієнт'), tr('kpa.client.col_sum', 'Сума'), tr('kpa.pay.paid', 'Оплачено'), tr('kpa.client.col_debt', 'Борг'), tr('kpa.docs.due', 'Строк'), tr('kpa.common.status', 'Статус'), ''].map((t) => h('th', null, t)))),
                h('tbody', null, rows.map((r) => h('tr', { class: r.status === 'cancelled' ? 'is-archived' : '' },
                    h('td', { 'data-label': tr('kpa.common.date', 'Дата') }, fmtDate(r.doc_date)),
                    h('td', { 'data-label': '№', class: 'mono' }, h('a', { href: r.kind === 'ttn' ? '#/docs/ttn/' + r.id : r.kind === 'trip_sheet' ? '#/docs/trip_sheet/' + r.id : '#/docs/' + r.id }, docNumberText(r))),
                    h('td', { 'data-label': tr('kpa.client.col_type', 'Тип') }, r.kind === 'act' ? h('span', { class: 'kpd-kind kpd-kind-act' }, tr('kpa.common.act', 'Акт'))
                        : r.kind === 'trip_sheet' ? h('span', { class: 'kpd-kind kpd-kind-ts' }, tr('kpa.doc_kind.trip_sheet', 'Подорожній')) : (DOC_KIND_LABELS[r.kind] || r.kind),
                        (r.kind === 'ttn' || r.kind === 'trip_sheet') && r.vehicle_reg ? h('span', { class: 'muted small' }, ' · ' + r.vehicle_reg) : null),
                    h('td', { 'data-label': tr('kpa.common.client', 'Клієнт') }, h('a', { href: '#/clients/' + r.client_id }, r.client_name || '—')),
                    h('td', { 'data-label': tr('kpa.client.col_sum', 'Сума'), class: 'mono' }, r.total === null || r.total === undefined ? '—' : h('b', null, fmtAmount(r.total, r.currency))),
                    h('td', { 'data-label': tr('kpa.pay.paid', 'Оплачено'), class: 'mono' }, r.kind === 'invoice' ? fmtAmount(r.paid, r.currency) : '—'),
                    h('td', { 'data-label': tr('kpa.client.col_debt', 'Борг'), class: 'mono' }, r.debt === null || r.debt === undefined ? '—' : fmtAmount(r.debt, r.currency)),
                    h('td', { 'data-label': tr('kpa.docs.due', 'Строк') }, r.due_date ? fmtDate(r.due_date) : '—'),
                    h('td', { 'data-label': tr('kpa.common.status', 'Статус') }, statusBadge(r.pay_status, r.kind, signed.has(r.id))),
                    h('td', { 'data-label': '' }, h('div', { class: 'actions' },
                        pdfButton(app, r.id, 'PDF', 'btn btn-sm', r.kind === 'ttn' || r.kind === 'trip_sheet' ? r.kind : null),
                        excelButton(app, r.id, r.kind === 'ttn' || r.kind === 'trip_sheet' ? r.kind : null),
                        access.isOwner && r.status === 'issued' ? cancelControl(app, r, load) : null))))))),
            Object.keys(totals).length
                ? h('p', { class: 'muted small' }, tr('kpa.docs.active_invoices', 'Активні рахунки у списку: '), Object.entries(totals).map(([cur, t], i) => [
                    i ? ' · ' : '', h('b', null, fmtAmount(t.total, cur)), tr('kpa.docs.debt_inline', ', борг '), h('b', null, fmtAmount(t.debt, cur))]))
                : null);
    }

    for (const el of [from, to, kind, status, client]) el.addEventListener('change', load);
    for (const el of [number, vehicle]) el.addEventListener('input', () => { clearTimeout(el.timer); el.timer = setTimeout(load, 250); });
    loadClients().then(load, load);
    return h('div', null,
        h('div', { class: 'toolbar kpd-filters' }, labeled(tr('kpa.contract.period_from', 'Період з'), from), labeled(tr('kpa.doc.range_to', 'по'), to), presetKind ? null : labeled(tr('kpa.client.col_type', 'Тип'), kind), labeled(tr('kpa.common.status', 'Статус'), status), labeled(tr('kpa.common.client', 'Клієнт'), client),
            labeled(tr('kpa.ts.f_number', 'Номер'), number), ['ttn', 'trip_sheet'].includes(presetKind) ? labeled(tr('kpa.docs.vehicle_driver', 'Авто / водій'), vehicle) : null),
        access.canWrite && createButtonsFor(tab).length ? h('div', { class: 'toolbar' }, createButtonsFor(tab), requestPicker(app, presetKind, { compact: true })) : null,
        list);
}

export function renderDocs(app, route) {
    const access = docsAccess(app.context);
    const sub = route.sub || 'list';
    // Картки й форми ТТН / подорожнього листа лежать у підвкладці «ТТН / Подорожній лист», а не в «Усі».
    const cardTab = { ttn: 'ttn', trip_sheet: 'trip_sheets', act: 'acts', invoice: 'invoices' }[sub === 'new' ? route.kind : sub];
    const currentKey = route.tab || cardTab || 'all';
    if (sub === 'list') rememberDocsList(route.tab ? '#/docs/tab/' + route.tab : '#/docs');
    let body;
    if (sub === 'new' && !access.canWrite) body = notice(tr('kpa.docs.create_forbidden', 'Створювати документи можуть директор і логіст.'), 'info');
    else if (sub === 'new' && route.kind === 'ttn') body = renderTtnForm(app, access, route);
    else if (sub === 'new' && route.kind === 'trip_sheet') body = renderTripSheetForm(app, access, route);
    else if (sub === 'new') body = renderDocForm(app, access, route);
    else if (sub === 'doc') body = renderDocCard(app, access, route.id);
    else if (sub === 'ttn') body = renderTtnCard(app, access, route.id);
    else if (sub === 'trip_sheet') body = renderTripSheetCard(app, access, route.id);
    else if (route.tab === 'contracts') body = renderContractsTab(app, access);
    else if (route.tab === 'other') body = renderOtherDocs(app, access);
    else body = renderDocList(app, access, TAB_KIND[route.tab] || '', route.tab || '');
    return h('section', { class: 'page kpr-page kpd-page' },
        h('div', { class: 'page-head' }, h('h1', null, tr('kpa.common.documents', 'Документи'))),
        h('nav', { class: 'kpr-tabs', 'aria-label': tr('kpa.docs.sections', 'Розділи документів') }, docsTabs().map((t) =>
            h('a', { href: t.hash, class: 'kpr-tab' + (t.key === currentKey ? ' on' : ''), 'aria-current': t.key === currentKey ? 'page' : null }, t.label))),
        access.canWrite ? null : notice(tr('kpa.docs.view_mode', 'Режим перегляду: менеджер бачить документи, ТТН, оплати, борги й авто, але не змінює їх.'), 'info'),
        body);
}
