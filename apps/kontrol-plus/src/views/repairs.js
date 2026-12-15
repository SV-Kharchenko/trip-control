// Вкладка «Ремонти» (етап 3a): підвкладки «Ремонти» (список + новий ремонт), «Склад», «Відповідальні»;
// етап 3b — «ТО» (статус, шаблон, одометр) і «Вартість на км».
// Права — з kp_repairs_context(); кнопки без права запису приховані, але база однаково забороняє запис.
import { h, clear, spinner, notice, toast, confirmButton } from '../ui.js';
import { fmtMoney, fmtNumber, fmtUiDate, kyivDate, monthRange } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import { repairsAccess, repairErrorText, REPAIR_ROLE_LABELS, unitText } from '../lib/repairs.js';
import { renderRepairForm, setRepairCopy } from './repairs-form.js';
import { renderStock } from './repairs-stock.js';
import { renderHandlers } from './repairs-handlers.js';
import { renderMaintenance } from './repairs-maintenance.js';
import { renderCost } from './repairs-cost.js';

const voidTitle = () => tr('kpa.repair.void_title', 'Ремонт сторновано, не враховується у витратах');
export const unstornoText = () => tr('kpa.repair.unstorno_text', 'Ремонт знову стане активним і враховуватиметься у витратах. Запчастини ремонту буде знову списано зі складу за тією самою собівартістю, що й до сторно; якщо їх не вистачає, дію буде відхилено. Пов\'язані документи (якщо їх коригували після сторно) автоматично не відновлюються — перевірте їх вручну.');

// Підтвердження — діалог сайту (tcModal, над вікнами, з напівпрозорим фоном). Без нього дію НЕ виконуємо ({ ok: false}).
function confirmDialog(options) {
    return typeof window !== 'undefined' && typeof window.tcModal === 'function' ? window.tcModal(options) : Promise.resolve({ ok: false });
}

export function repairsTabs(access) {
    return [
        { sub: 'list', hash: '#/repairs', label: tr('kpa.nav.repairs', 'Ремонти') },
        { sub: 'maintenance', hash: '#/repairs/maintenance', label: tr('kpa.term.maintenance', 'ТО') },
        { sub: 'cost', hash: '#/repairs/cost', label: tr('kpa.repair.tab_cost', 'Вартість на км') },
        { sub: 'stock', hash: '#/repairs/stock', label: tr('kpa.term.stock', 'Склад') },
        access.canManage ? { sub: 'handlers', hash: '#/repairs/handlers', label: tr('kpa.repair.tab_handlers', 'Відповідальні') } : null,
    ].filter(Boolean);
}

// Виконане ТО за ремонтами (kp_repair_maintenance_list): repair_id → «Масло, Фільтри».
export function maintenanceByRepair(rows) {
    const map = new Map();
    for (const r of rows || []) map.set(r.repair_id, (map.has(r.repair_id) ? map.get(r.repair_id) + ', ' : '') + r.type_name);
    return map;
}

export function partsSummary(parts) {
    return (parts || []).map((p) => p.name + ' × ' + fmtNumber(p.qty) + (p.unit ? ' ' + unitText(p.unit) : '')).join(', ');
}

function renderList(app, access) {
    const range = monthRange(kyivDate());
    const from = h('input', { type: 'date', value: range.from, 'aria-label': tr('kpa.contract.period_from', 'Період з') });
    const to = h('input', { type: 'date', value: range.to, 'aria-label': tr('kpa.contract.period_to_label', 'Період по') });
    const vehicle = h('select', { 'aria-label': tr('kpa.term.vehicle', 'Авто') }, h('option', { value: '' }, tr('kpa.repair.all_cars', 'Усі авто')));
    const list = h('div', { class: 'list' }, spinner());
    const message = h('div', { 'aria-live': 'polite' });

    async function loadVehicles() {
        const { data } = await app.supabase.rpc('kp_repair_vehicles');
        for (const v of data || []) vehicle.append(h('option', { value: v.id }, v.label));
    }

    async function load() {
        clear(list, spinner());
        const [{ data, error }, done] = await Promise.all([
            app.supabase.rpc('kp_repairs_list', { p_from: from.value, p_to: to.value, p_vehicle: vehicle.value || null }),
            // Без міграції 3b — просто без рядка «ТО».
            app.supabase.rpc('kp_repair_maintenance_list', { p_from: from.value, p_to: to.value }).then((r) => r, () => ({ data: null })),
        ]);
        const maintenance = maintenanceByRepair(done && !done.error ? done.data : null);
        if (error) {
            clear(list, notice(repairErrorText(error)));
            return;
        }
        const rows = data || [];
        if (!rows.length) {
            clear(list, h('div', { class: 'empty' }, h('p', null, tr('kpa.repair.none_period', 'За цей період ремонтів немає.')),
                access.canWrite ? h('a', { class: 'btn btn-primary', href: '#/repairs/new' }, tr('kpa.repair.new_btn', 'Новий ремонт')) : null));
            return;
        }
        const posted = rows.filter((r) => r.status === 'posted');
        const sum = posted.reduce((s, r) => s + Number(r.total || 0), 0);
        clear(list,
            h('div', { class: 'table-wrap kpr-cards' }, h('table', { class: 'table kpg-table' },
                h('thead', null, h('tr', null, [tr('kpa.common.date', 'Дата'), tr('kpa.term.vehicle', 'Авто'), tr('kpa.repair.col_odometer', 'Одометр'), tr('kpa.repair.col_works', 'Роботи'), tr('kpa.term.sto', 'СТО'), tr('kpa.repair.col_parts', 'Запчастини'), tr('kpa.repair.total_label', 'Разом'), ''].map((t) => h('th', null, t)))),
                h('tbody', null, rows.map((r) => h('tr', { class: r.status === 'void' ? 'is-archived is-void' : '' },
                    h('td', { 'data-label': tr('kpa.common.date', 'Дата') }, fmtUiDate(r.repair_date), r.status === 'void' ? h('span', { class: 'tag kpr-void-tag', title: voidTitle() }, tr('kpa.repair.void_tag', 'сторно')) : null),
                    h('td', { 'data-label': tr('kpa.term.vehicle', 'Авто') }, r.vehicle_label || '—'),
                    h('td', { 'data-label': tr('kpa.repair.col_odometer', 'Одометр'), class: 'mono' }, r.odometer_km === null ? '—' : tr('kpa.common.km_value', '{n} км', { n: fmtNumber(r.odometer_km) })),
                    h('td', { 'data-label': tr('kpa.repair.col_works', 'Роботи'), class: 'kpr-works' }, r.works,
                        maintenance.has(r.id) ? h('span', { class: 'hint kpr-done-to' }, tr('kpa.repair.done_to', 'ТО: {list}', { list: maintenance.get(r.id) })) : null),
                    h('td', { 'data-label': tr('kpa.term.sto', 'СТО') }, r.provider ? r.provider + ' · ' + fmtMoney(r.service_cost) : (Number(r.service_cost) ? fmtMoney(r.service_cost) : '—')),
                    h('td', { 'data-label': tr('kpa.repair.col_parts', 'Запчастини') }, r.parts && r.parts.length ? partsSummary(r.parts) + ' · ' + fmtMoney(r.parts_cost) : '—'),
                    h('td', { 'data-label': tr('kpa.repair.total_label', 'Разом'), class: 'mono' }, r.status === 'void'
                        ? h('s', { class: 'kpr-void-sum', title: voidTitle() }, fmtMoney(r.total)) : h('b', null, fmtMoney(r.total))),
                    // Сторнований: «Створити копію» (нова форма з цими даними) і «Скасувати сторно» (repair_unstorno: owner і repair_manager).
                    h('td', { 'data-label': '' }, access.canWrite && r.status === 'void'
                        ? h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { setRepairCopy(r); app.go('#/repairs/new'); } }, tr('kpa.repair.make_copy', 'Створити копію'))
                        : null,
                    access.canUnstorno && r.status === 'void'
                        ? h('button', { type: 'button', class: 'btn btn-sm', 'data-act': 'unstorno', onclick: async () => {
                            const answer = await confirmDialog({ title: tr('kpa.repair.unstorno_title', 'Скасувати сторно?'), text: unstornoText(), confirmText: tr('kpa.repair.unstorno', 'Скасувати сторно') });
                            if (!answer || !answer.ok) return;
                            const { error: unError } = await app.supabase.rpc('repair_unstorno', { p_repair_id: r.id });
                            if (unError) { clear(message, notice(repairErrorText(unError))); return; }
                            clear(message);
                            toast(tr('kpa.repair.unstorno_done', 'Сторно скасовано'));
                            await load();
                        } }, tr('kpa.repair.unstorno', 'Скасувати сторно'))
                        : null,
                    access.canWrite && r.can_void ? confirmButton(tr('kpa.repair.void', 'Сторнувати'), tr('kpa.repair.void_confirm', 'Точно сторнувати?'), async () => {
                        const { error: voidError } = await app.supabase.rpc('kp_repair_void', { p_repair: r.id, p_reason: null });
                        if (voidError) clear(message, notice(repairErrorText(voidError)));
                        else {
                            toast(tr('kpa.repair.void_done', 'Ремонт сторновано, запчастини повернуто на склад'));
                            await load();
                        }
                    }, 'btn btn-sm btn-danger') : null)))))),
            h('p', { class: 'muted small' }, tr('kpa.repair.period_sum', 'Разом за період (без сторнованих): '), h('b', null, fmtMoney(sum)), tr('kpa.repair.count_tail', ' · ремонтів: {n}', { n: posted.length })));
    }

    for (const el of [from, to, vehicle]) el.addEventListener('change', load);
    loadVehicles().then(load);
    return h('div', null,
        h('div', { class: 'toolbar' }, from, to, vehicle,
            access.canWrite ? h('a', { class: 'btn btn-primary', href: '#/repairs/new' }, tr('kpa.repair.new', '+ Новий ремонт')) : null),
        message, list);
}

export function renderRepairs(app, sub) {
    const access = repairsAccess(app.repairs, app.context);
    const current = sub === 'new' ? 'list' : sub || 'list';
    let body;
    if (sub === 'new') body = access.canWrite ? renderRepairForm(app) : notice(tr('kpa.repair.no_right', 'Немає права вносити ремонти.'), 'info');
    else if (sub === 'stock') body = renderStock(app, access);
    else if (sub === 'maintenance') body = renderMaintenance(app, access);
    else if (sub === 'cost') body = renderCost(app);
    else if (sub === 'handlers') body = access.canManage ? renderHandlers(app, access) : notice(tr('kpa.repair.handlers_only', 'Розділ доступний директору і менеджеру.'), 'info');
    else body = renderList(app, access);
    return h('section', { class: 'page kpr-page kpg-page' },
        h('div', { class: 'page-head' }, h('h1', null, tr('kpa.repair.title', 'Ремонти і склад')),
            // Роль owner / director вже в шапці Контроль+; тут — лише роль, специфічна для ремонтів.
            access.role === 'repair_manager' ? h('span', { class: 'badge' }, REPAIR_ROLE_LABELS.repair_manager)
                : access.role === 'logist' && access.canWrite ? h('span', { class: 'badge' }, REPAIR_ROLE_LABELS.repair_manager) : null),
        h('nav', { class: 'kpr-tabs', 'aria-label': tr('kpa.repair.nav_aria', 'Розділи ремонтів') }, repairsTabs(access).map((t) =>
            h('a', { href: t.hash, class: 'kpr-tab' + (t.sub === current ? ' on' : ''), 'aria-current': t.sub === current ? 'page' : null }, t.label))),
        access.canWrite ? null : notice(tr('kpa.repair.view_only', 'Режим перегляду: вносити ремонти й приходи можуть директор, менеджер і призначені відповідальні.'), 'info'),
        body);
}
