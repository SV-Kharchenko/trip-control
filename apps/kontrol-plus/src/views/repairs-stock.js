// Склад: залишки з середньою собівартістю й вартістю залишку, пошук, «Прихід», «Нова запчастина», імпорт і шаблон CSV,
// історія руху, «Коригування» (owner / director).
import { h, clear, spinner, notice, toast, download } from '../ui.js';
import { fmtMoney, fmtMoneyCents, fmtNumber, fmtUiDate, kyivDate } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import { repairErrorText, stockValue, unitText, unitCode } from '../lib/repairs.js';
import { importTemplateCsv } from '../lib/csv.js';
import { renderImport } from './repairs-import.js';

const historyKind = (kind) => ({ receipt: () => tr('kpa.stock.h_receipt', 'Прихід'), opening: () => tr('kpa.stock.h_opening', 'Початковий залишок'), writeoff: () => tr('kpa.stock.h_writeoff', 'Списання на ремонт'), adjustment: () => tr('kpa.stock.h_adjustment', 'Коригування') }[kind] || (() => kind))();

function field(id, label, input) {
    return h('div', { class: 'field' }, h('label', { for: id }, label), input);
}

export function filterParts(parts, query) {
    const q = String(query || '').trim().toLowerCase();
    return (parts || []).filter((p) => !q || (p.name + ' ' + (p.article || '')).toLowerCase().includes(q));
}

export function renderStock(app, access) {
    const state = { parts: [] };
    const search = h('input', { type: 'search', class: 'grow', placeholder: tr('kpa.stock.ph_search', 'Пошук: назва або артикул'), 'aria-label': tr('kpa.stock.search_aria', 'Пошук запчастин') });
    const list = h('div', { class: 'list' }, spinner());
    const panel = h('div', { class: 'kpr-panel' });
    const message = h('div', { 'aria-live': 'polite' });

    const fail = (error) => clear(message, notice(repairErrorText(error)));
    const done = async (text) => {
        clear(panel);
        clear(message);
        toast(text);
        await load();
    };

    function partSelect(id, selected) {
        return h('select', { id }, h('option', { value: '' }, tr('kpa.repair.pick_part', '— запчастина —')),
            state.parts.filter((p) => !p.archived_at).map((p) => h('option', { value: p.id, selected: p.id === selected }, p.name + (p.article ? ' (' + p.article + ')' : ''))));
    }

    function newPartForm() {
        const name = h('input', { id: 'kpr-p-name', maxlength: '200' });
        const article = h('input', { id: 'kpr-p-article', maxlength: '64' });
        const unit = h('input', { id: 'kpr-p-unit', maxlength: '16', value: tr('kpa.unit.pcs', 'шт') });
        clear(panel, h('form', { class: 'card', onsubmit: async (e) => {
            e.preventDefault();
            const { error } = await app.supabase.rpc('kp_part_upsert', { p_id: null, p_name: name.value, p_article: article.value, p_unit: unitCode(unit.value),
                p_min_qty: null, p_notes: null, p_archived: false });
            if (error) fail(error); else done(tr('kpa.stock.part_added', 'Запчастину додано'));
        } }, h('h3', null, tr('kpa.repair.status_new_part', 'Нова запчастина')),
        h('div', { class: 'form' }, field('kpr-p-name', tr('kpa.import.col_name', 'Назва'), name), field('kpr-p-article', tr('kpa.import.col_article', 'Артикул'), article), field('kpr-p-unit', tr('kpa.doc.unit', 'Одиниця'), unit),
            h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn btn-primary' }, tr('kpa.common.save', 'Зберегти')),
                h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => clear(panel) }, tr('kpa.common.cancel', 'Скасувати'))))));
    }

    function receiptForm(partId) {
        const part = partSelect('kpr-r-part', partId);
        const qty = h('input', { id: 'kpr-r-qty', type: 'number', inputmode: 'decimal', min: '0', step: '0.001' });
        const price = h('input', { id: 'kpr-r-price', type: 'number', inputmode: 'decimal', min: '0', step: '0.01' });
        const date = h('input', { id: 'kpr-r-date', type: 'date', value: kyivDate(), max: kyivDate() });
        const supplier = h('input', { id: 'kpr-r-supplier', maxlength: '200' });
        const doc = h('input', { id: 'kpr-r-doc', maxlength: '64' });
        const opening = h('input', { id: 'kpr-r-opening', type: 'checkbox' });
        clear(panel, h('form', { class: 'card', onsubmit: async (e) => {
            e.preventDefault();
            if (!part.value || !(Number(qty.value) > 0) || !(Number(price.value) >= 0) || price.value === '') {
                clear(message, notice(tr('kpa.stock.receipt_check', 'Оберіть запчастину, кількість більше 0 і ціну від 0.')));
                return;
            }
            const { error } = await app.supabase.rpc('kp_part_receive', { p_part: part.value, p_qty: Number(qty.value), p_unit_price: Number(price.value),
                p_date: date.value, p_supplier: supplier.value || null, p_doc: doc.value || null, p_note: null, p_kind: opening.checked ? 'opening' : 'receipt' });
            if (error) fail(error); else done(tr('kpa.stock.receipt_saved', 'Прихід збережено'));
        } }, h('h3', null, tr('kpa.stock.h_receipt', 'Прихід')),
        h('div', { class: 'form' }, field('kpr-r-part', tr('kpa.term.spare_part', 'Запчастина'), part), field('kpr-r-qty', tr('kpa.doc.quantity', 'Кількість'), qty), field('kpr-r-price', tr('kpa.stock.f_price', 'Ціна за одиницю, ₴'), price),
            field('kpr-r-date', tr('kpa.common.date', 'Дата'), date), field('kpr-r-supplier', tr('kpa.doc.supplier', 'Постачальник'), supplier), field('kpr-r-doc', tr('kpa.stock.f_doc', 'Документ (№ накладної)'), doc),
            h('div', { class: 'field field-check' }, h('label', { for: 'kpr-r-opening' }, opening, tr('kpa.stock.f_opening', ' Початковий залишок'))),
            h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn btn-primary' }, tr('kpa.stock.save_receipt', 'Зберегти прихід')),
                h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => clear(panel) }, tr('kpa.common.cancel', 'Скасувати'))))));
    }

    function adjustForm(p) {
        const delta = h('input', { id: 'kpr-a-qty', type: 'number', inputmode: 'decimal', step: '0.001', placeholder: tr('kpa.stock.ph_delta', '+2 або -1') });
        const cost = h('input', { id: 'kpr-a-cost', type: 'number', inputmode: 'decimal', min: '0', step: '0.01', placeholder: fmtMoneyCents(p.avg_cost) });
        const reason = h('input', { id: 'kpr-a-reason', maxlength: '500', placeholder: tr('kpa.stock.ph_reason', 'Інвентаризація, брак…') });
        clear(panel, h('form', { class: 'card', onsubmit: async (e) => {
            e.preventDefault();
            const { error } = await app.supabase.rpc('kp_stock_adjust', { p_part: p.id, p_qty_delta: Number(delta.value),
                p_unit_cost: cost.value === '' ? null : Number(cost.value), p_reason: reason.value });
            if (error) fail(error); else done(tr('kpa.stock.adjust_saved', 'Коригування збережено'));
        } }, h('h3', null, tr('kpa.stock.adjust_title', 'Коригування: {name}', { name: p.name })),
        h('p', { class: 'muted small' }, tr('kpa.stock.adjust_hint', 'Залишок {qty} {unit}. Плюс — за вказаною ціною (порожньо — поточна середня), мінус — за середньою.', { qty: fmtNumber(p.qty), unit: unitText(p.unit) })),
        h('div', { class: 'form' }, field('kpr-a-qty', tr('kpa.stock.f_delta', 'Зміна кількості'), delta), field('kpr-a-cost', tr('kpa.stock.f_cost_plus', 'Ціна за одиницю (для +), ₴'), cost),
            field('kpr-a-reason', tr('kpa.stock.f_reason', 'Причина'), reason),
            h('div', { class: 'actions' }, h('button', { type: 'submit', class: 'btn btn-primary' }, tr('kpa.common.save', 'Зберегти')),
                h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => clear(panel) }, tr('kpa.common.cancel', 'Скасувати'))))));
    }

    async function history(p) {
        clear(panel, spinner());
        const { data, error } = await app.supabase.rpc('kp_part_history', { p_part: p.id });
        if (error) return fail(error);
        clear(panel, h('div', { class: 'card' }, h('div', { class: 'page-head' }, h('h3', null, tr('kpa.stock.hist_title', 'Рух: {name}', { name: p.name })),
            h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => clear(panel) }, tr('kpa.win.close', 'Закрити'))),
        (data || []).length ? h('div', { class: 'table-wrap kpr-cards' }, h('table', { class: 'table kpg-table' },
            h('thead', null, h('tr', null, [tr('kpa.common.date', 'Дата'), tr('kpa.stock.hist_col_move', 'Рух'), tr('kpa.doc.quantity', 'Кількість'), tr('kpa.stock.hist_col_cost', 'Ціна / собівартість'), tr('kpa.stock.hist_col_total', 'Сума'), tr('kpa.stock.hist_col_details', 'Деталі')].map((t) => h('th', null, t)))),
            h('tbody', null, data.map((m) => h('tr', { class: m.reversed ? 'is-archived' : '' },
                h('td', { 'data-label': tr('kpa.common.date', 'Дата') }, fmtUiDate(m.on_date)),
                h('td', { 'data-label': tr('kpa.stock.hist_col_move', 'Рух') }, historyKind(m.kind), m.reversed ? h('span', { class: 'tag' }, tr('kpa.repair.void_tag', 'сторно')) : null),
                h('td', { 'data-label': tr('kpa.doc.quantity', 'Кількість'), class: 'mono ' + (Number(m.qty) < 0 ? 'neg' : 'pos') }, (Number(m.qty) > 0 ? '+' : '') + fmtNumber(m.qty)),
                h('td', { 'data-label': tr('kpa.doc.col_price', 'Ціна'), class: 'mono' }, fmtMoneyCents(m.unit_cost)),
                h('td', { 'data-label': tr('kpa.stock.hist_col_total', 'Сума'), class: 'mono' }, fmtMoney(m.total)),
                h('td', { 'data-label': tr('kpa.stock.hist_col_details', 'Деталі') }, m.ref || '—')))))) : h('p', { class: 'muted' }, tr('kpa.stock.hist_none', 'Руху ще не було.'))));
    }

    function draw() {
        const rows = filterParts(state.parts, search.value);
        if (!state.parts.length) {
            clear(list, h('div', { class: 'empty' }, h('p', null, tr('kpa.stock.empty', 'Склад порожній. Додайте запчастини або імпортуйте початкові залишки з CSV.'))));
            return;
        }
        const total = state.parts.reduce((s, p) => s + stockValue(p), 0);
        clear(list,
            h('div', { class: 'table-wrap kpr-cards' }, h('table', { class: 'table kpg-table' },
                h('thead', null, h('tr', null, [tr('kpa.term.spare_part', 'Запчастина'), tr('kpa.import.col_article', 'Артикул'), tr('kpa.stock.col_left', 'Залишок'), tr('kpa.stock.col_avg', 'Середня собівартість'), tr('kpa.stock.col_value', 'Вартість залишку'), ''].map((t) => h('th', null, t)))),
                h('tbody', null, rows.map((p) => h('tr', { class: p.archived_at ? 'is-archived' : '' },
                    h('td', { 'data-label': tr('kpa.term.spare_part', 'Запчастина') }, p.name),
                    h('td', { 'data-label': tr('kpa.import.col_article', 'Артикул'), class: 'mono' }, p.article || '—'),
                    h('td', { 'data-label': tr('kpa.stock.col_left', 'Залишок'), class: 'mono' + (Number(p.qty) === 0 ? ' muted' : '') }, fmtNumber(p.qty) + ' ' + unitText(p.unit)),
                    h('td', { 'data-label': tr('kpa.stock.col_avg_short', 'Собівартість'), class: 'mono' }, fmtMoneyCents(p.avg_cost)),
                    h('td', { 'data-label': tr('kpa.stock.col_value_short', 'Вартість'), class: 'mono' }, fmtMoney(stockValue(p))),
                    h('td', { 'data-label': '' }, h('div', { class: 'actions' },
                        h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onclick: () => history(p) }, tr('kpa.stock.history', 'Історія')),
                        access.canWrite ? h('button', { type: 'button', class: 'btn btn-sm', onclick: () => receiptForm(p.id) }, tr('kpa.stock.h_receipt', 'Прихід')) : null,
                        access.canManage ? h('button', { type: 'button', class: 'btn btn-sm', onclick: () => adjustForm(p) }, tr('kpa.stock.h_adjustment', 'Коригування')) : null))))))),
            h('p', { class: 'muted small' }, tr('kpa.stock.total_value', 'Вартість складу: '), h('b', null, fmtMoney(total)), tr('kpa.stock.items_tail', ' · позицій: {n}', { n: state.parts.length })));
    }

    async function load() {
        const { data, error } = await app.supabase.from('parts').select('id, name, article, unit, qty, avg_cost, archived_at').order('name', { ascending: true }).limit(5000);
        if (error) {
            clear(list, notice(repairErrorText(error)));
            return;
        }
        state.parts = data || [];
        draw();
    }

    search.addEventListener('input', draw);
    load();
    return h('div', null,
        h('div', { class: 'toolbar' }, search,
            access.canWrite ? h('button', { type: 'button', class: 'btn btn-primary', onclick: () => receiptForm('') }, tr('kpa.stock.h_receipt', 'Прихід')) : null,
            access.canWrite ? h('button', { type: 'button', class: 'btn', onclick: newPartForm }, tr('kpa.repair.status_new_part', 'Нова запчастина')) : null,
            access.canWrite ? h('button', { type: 'button', class: 'btn', onclick: () => clear(panel, renderImport(app, { onDone: () => done(tr('kpa.stock.import_done', 'Імпорт завершено')) })) }, tr('kpa.stock.import_csv', 'Імпорт CSV')) : null,
            h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => download('shablon_zalyshky.csv', importTemplateCsv()) }, tr('kpa.stock.template_csv', 'Шаблон CSV'))),
        message, panel, list);
}
