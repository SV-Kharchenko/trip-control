// «Борги клієнтів»: активні рахунки на дату (за замовчуванням — сьогодні за Києвом). Окремий рядок на кожну валюту
// клієнта; прострочено — строк оплати минув, а борг лишився. Сортування — за прострочкою, боргом, днями або назвою.
import { h, clear, spinner } from '../ui.js';
import { fmtUiDate as fmtDate, kyivDate } from '../lib/format.js';
import { debtTotals, uiAmount as fmtAmount, sortDebts } from '../lib/docs.js';
import { showError } from './docs.js';
import { tr } from '../lib/i18n.js';

const SORTS = [
    { value: 'overdue', get label() { return tr('kpa.debt.s_overdue', 'Прострочка'); } },
    { value: 'debt', get label() { return tr('kpa.client.col_debt', 'Борг'); } },
    { value: 'days', get label() { return tr('kpa.debt.s_days', 'Днів прострочки'); } },
    { value: 'name', get label() { return tr('kpa.common.client', 'Клієнт'); } },
];

export function renderDebts(app) {
    const onDate = h('input', { type: 'date', value: kyivDate(), 'aria-label': tr('kpa.debt.on_date', 'Борги на дату') });
    const sort = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': tr('kpa.debt.sorting', 'Сортування') });
    const onlyDebt = h('input', { type: 'checkbox', id: 'kpd-only-debt', checked: true });
    const list = h('div', { class: 'list' }, spinner());
    let current = 'overdue';
    let rows = [];

    function drawSort() {
        clear(sort, SORTS.map((s) => h('button', {
            type: 'button', role: 'radio', 'aria-checked': String(s.value === current), class: s.value === current ? 'is-on' : '',
            onclick: () => { current = s.value; drawSort(); draw(); },
        }, s.label)));
    }

    function draw() {
        const visible = sortDebts(rows.filter((r) => !onlyDebt.checked || Number(r.debt) > 0), current);
        if (!visible.length) {
            clear(list, h('p', { class: 'muted empty' }, rows.length ? tr('kpa.debt.none', 'Боргів немає — усі рахунки оплачено.') : tr('kpa.debt.no_invoices', 'Активних рахунків ще немає.')));
            return;
        }
        const totals = debtTotals(visible);
        clear(list, h('div', { class: 'table-wrap kpr-cards' }, h('table', { class: 'table kpd-debts' },
            h('thead', null, h('tr', null, [tr('kpa.common.client', 'Клієнт'), tr('kpa.debt.currency', 'Валюта'), tr('kpa.debt.invoices', 'Рахунків'), tr('kpa.pay.issued', 'Виставлено'), tr('kpa.pay.paid', 'Оплачено'), tr('kpa.client.col_debt', 'Борг'), tr('kpa.pay.overdue', 'Прострочено'), tr('kpa.debt.oldest_col', 'Найстаріша прострочка')].map((t) => h('th', null, t)))),
            h('tbody', null, visible.map((r) => h('tr', { class: Number(r.overdue) > 0 ? 'kpr-row-red' : '' },
                h('td', { 'data-label': tr('kpa.common.client', 'Клієнт') }, h('a', { href: '#/clients/' + r.client_id }, r.client_name)),
                h('td', { 'data-label': tr('kpa.debt.currency', 'Валюта') }, r.currency),
                h('td', { 'data-label': tr('kpa.debt.invoices', 'Рахунків'), class: 'mono' }, String(r.invoices)),
                h('td', { 'data-label': tr('kpa.pay.issued', 'Виставлено'), class: 'mono' }, fmtAmount(r.invoiced, r.currency)),
                h('td', { 'data-label': tr('kpa.pay.paid', 'Оплачено'), class: 'mono' }, fmtAmount(r.paid, r.currency)),
                h('td', { 'data-label': tr('kpa.client.col_debt', 'Борг'), class: 'mono' }, h('b', null, fmtAmount(r.debt, r.currency))),
                h('td', { 'data-label': tr('kpa.pay.overdue', 'Прострочено'), class: 'mono' + (Number(r.overdue) > 0 ? ' neg' : '') }, Number(r.overdue) > 0 ? fmtAmount(r.overdue, r.currency) : '—'),
                h('td', { 'data-label': tr('kpa.debt.oldest_col', 'Найстаріша прострочка') }, r.oldest_due ? tr('kpa.debt.oldest', '{date} ({days} дн.)', { date: fmtDate(r.oldest_due), days: r.overdue_days }) : '—')))),
            h('tfoot', null, Object.entries(totals).map(([cur, t]) => h('tr', null,
                h('td', { 'data-label': '' }, tr('kpa.debt.total_cur', 'Разом, {cur}', { cur })), h('td', { 'data-label': tr('kpa.debt.currency', 'Валюта') }, cur), h('td', { 'data-label': '' }, ''),
                h('td', { 'data-label': tr('kpa.pay.issued', 'Виставлено'), class: 'mono' }, fmtAmount(t.invoiced, cur)),
                h('td', { 'data-label': tr('kpa.pay.paid', 'Оплачено'), class: 'mono' }, fmtAmount(t.paid, cur)),
                h('td', { 'data-label': tr('kpa.client.col_debt', 'Борг'), class: 'mono' }, fmtAmount(t.debt, cur)),
                h('td', { 'data-label': tr('kpa.pay.overdue', 'Прострочено'), class: 'mono' }, fmtAmount(t.overdue, cur)),
                h('td', { 'data-label': '' }, '')))))));
    }

    async function load() {
        clear(list, spinner());
        const { data, error } = await app.supabase.rpc('kp_client_debts', { p_on: onDate.value || null });
        if (error) return showError(app, list, error);
        rows = data || [];
        draw();
    }

    onDate.addEventListener('change', load);
    onlyDebt.addEventListener('change', draw);
    drawSort();
    load();
    return h('div', null,
        h('div', { class: 'toolbar' }, h('label', null, tr('kpa.debt.as_of', 'На дату '), onDate), sort,
            h('label', { class: 'check', for: 'kpd-only-debt' }, onlyDebt, tr('kpa.debt.only_debt', ' Лише з боргом'))),
        list,
        h('p', { class: 'muted small' }, tr('kpa.debt.about', 'Рахуються активні (не анульовані) рахунки й оплати до обраної дати. Суми різних валют не додаються.')));
}
