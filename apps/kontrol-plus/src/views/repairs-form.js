// Новий ремонт: авто, дата (сьогодні за Києвом), одометр, роботи, СТО, рядки запчастин (пошук, видно залишок).
// Підсумок «Запчастини / СТО / Разом» — за поточною середньою собівартістю, як спише сервер (усе або нічого).
// Ремонт, списання і «Виконане ТО» — один виклик kp_repair_save_with_maintenance (одна транзакція).
import { h, clear, notice, toast } from '../ui.js';
import { fmtUiDate, fmtMoney, fmtMoneyCents, fmtNumber, kyivDate } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import { labelHint } from '../lib/field-hint.js';
import { REPAIR_HINTS } from '../lib/form-hints.js';
import { repairTotals, validateRepairForm, repairPartsPayload, repairErrorText, unitText } from '../lib/repairs.js';

export function partOptionLabel(part) {
    return part.name + (part.article ? ' (' + part.article + ')' : '') + tr('kpa.repair.part_option', ' — залишок {qty} {unit}', { qty: fmtNumber(part.qty), unit: unitText(part.unit || '') });
}

// «Виконане ТО» (етап 3b): активні типи — лише коли обрано авто.
export function maintenanceChoices(types, vehicleId) {
    return vehicleId ? (types || []).filter((t) => t.is_active) : [];
}

// Обрані типи для kp_repair_save_with_maintenance: лише ті, що ще є серед варіантів.
export function maintenancePayload(checked, choices) {
    const ids = new Set((choices || []).map((t) => t.id));
    return [...new Set(checked || [])].filter((id) => ids.has(id));
}

// Аргументи kp_repair_save_with_maintenance для нового ремонту (p_repair NULL); типи ТО — лише якщо є що позначити.
export function repairSavePayload(values, typeIds) {
    return {
        p_repair: null,
        p_vehicle: values.vehicle_id,
        p_date: values.date,
        p_odometer: values.odometer === '' || values.odometer == null ? null : Number(values.odometer),
        p_works: String(values.works || '').trim(),
        p_provider: String(values.provider || '').trim() || null,
        p_service_cost: values.service_cost === '' || values.service_cost == null ? 0 : Number(values.service_cost),
        p_parts: repairPartsPayload(values.lines),
        p_type_ids: typeIds && typeIds.length ? typeIds : null,
    };
}

// «Створити копію» сторнованого ремонту: дані переходять у форму нового ремонту (дата — сьогодні, одометр порожній: його треба внести заново).
let pendingCopy = null;
export function repairCopyData(row) {
    if (!row) return null;
    return {
        vehicle_id: row.vehicle_id || '',
        works: row.works || '',
        provider: row.provider || '',
        service_cost: row.service_cost === null || row.service_cost === undefined || Number(row.service_cost) === 0 ? '' : String(row.service_cost),
        lines: (row.parts || []).filter((p) => p.part_id && Number(p.qty) > 0).map((p) => ({ part_id: p.part_id, qty: String(p.qty) })),
        from: row.repair_date || '',
    };
}
export function setRepairCopy(row) { pendingCopy = repairCopyData(row); }

export function renderRepairForm(app) {
    const copy = pendingCopy;
    pendingCopy = null;
    const state = { parts: [], partsById: new Map(), lines: [], types: [], checked: new Set() };
    const maintenanceBox = h('div', { class: 'field kpr-wide', hidden: true });
    const vehicle = h('select', { id: 'kpr-vehicle', required: true }, h('option', { value: '' }, tr('kpa.repair.pick_vehicle', '— оберіть авто —')));
    const date = h('input', { id: 'kpr-date', type: 'date', value: kyivDate(), max: kyivDate() });
    const odometer = h('input', { id: 'kpr-odometer', type: 'number', inputmode: 'numeric', min: '0', step: '1', placeholder: tr('kpa.unit.km', 'км') });
    const works = h('textarea', { id: 'kpr-works', rows: '3', maxlength: '2000', placeholder: tr('kpa.repair.ph_works', 'Що зроблено') });
    const provider = h('input', { id: 'kpr-provider', type: 'text', maxlength: '200', placeholder: tr('kpa.repair.ph_provider', 'Назва СТО (якщо ремонт на стороні)') });
    const service = h('input', { id: 'kpr-service', type: 'number', inputmode: 'decimal', min: '0', step: '0.01', placeholder: '0' });
    const linesBox = h('div', { class: 'kpr-lines' });
    const totals = h('div', { class: 'kpr-totals', 'aria-live': 'polite' });
    const message = h('div', { 'aria-live': 'polite' });
    const save = h('button', { type: 'submit', class: 'btn btn-primary' }, tr('kpa.repair.save', 'Зберегти ремонт'));

    function drawTotals() {
        const t = repairTotals(state.lines, state.partsById, service.value);
        clear(totals,
            h('span', null, tr('kpa.repair.sum_parts', 'Запчастини: '), h('b', null, fmtMoney(t.parts))),
            h('span', null, tr('kpa.repair.sum_service', 'СТО: '), h('b', null, fmtMoney(t.service))),
            h('span', null, tr('kpa.repair.sum_total', 'Разом: '), h('b', null, fmtMoney(t.total))));
    }

    function lineRow(line, index) {
        const search = h('input', { type: 'search', placeholder: tr('kpa.repair.line_search', 'Пошук запчастини'), 'aria-label': tr('kpa.repair.line_search_aria', 'Пошук запчастини, рядок {n}', { n: index + 1 }) });
        const select = h('select', { 'aria-label': tr('kpa.repair.line_part_aria', 'Запчастина, рядок {n}', { n: index + 1 }) });
        const qty = h('input', { type: 'number', inputmode: 'decimal', min: '0', step: '0.001', value: line.qty, 'aria-label': tr('kpa.repair.line_qty_aria', 'Кількість, рядок {n}', { n: index + 1 }) });
        const info = h('span', { class: 'hint' });
        function fill() {
            const q = search.value.trim().toLowerCase();
            const options = state.parts.filter((p) => !p.archived_at && (Number(p.qty) > 0 || p.id === line.part_id))
                .filter((p) => !q || (p.name + ' ' + (p.article || '')).toLowerCase().includes(q)).slice(0, 200);
            clear(select, h('option', { value: '' }, tr('kpa.repair.pick_part', '— запчастина —')),
                options.map((p) => h('option', { value: p.id, selected: p.id === line.part_id }, partOptionLabel(p))));
        }
        function sync() {
            const part = state.partsById.get(line.part_id);
            const need = Number(line.qty);
            info.className = 'hint' + (part && need > Number(part.qty) ? ' hint-error' : '');
            info.textContent = part ? tr('kpa.repair.line_stock', 'Залишок {qty} {unit} · {price} за од.', { qty: fmtNumber(part.qty), unit: unitText(part.unit || ''), price: fmtMoneyCents(part.avg_cost) })
                + (need > Number(part.qty) ? tr('kpa.repair.line_short', ' — не вистачає') : '') : '';
            drawTotals();
        }
        search.addEventListener('input', fill);
        select.addEventListener('change', () => { line.part_id = select.value; sync(); });
        qty.addEventListener('input', () => { line.qty = qty.value; sync(); });
        fill();
        sync();
        return h('div', { class: 'kpr-line' }, search, select, qty,
            h('button', { type: 'button', class: 'btn btn-sm btn-ghost', 'aria-label': tr('kpa.repair.line_remove', 'Прибрати рядок {n}', { n: index + 1 }), onclick: () => {
                state.lines.splice(index, 1);
                drawLines();
            } }, '×'), info);
    }

    function drawMaintenance() {
        const choices = maintenanceChoices(state.types, vehicle.value);
        maintenanceBox.hidden = !choices.length;
        clear(maintenanceBox, h('span', { class: 'kpr-label', id: 'kpr-to-label' }, tr('kpa.repair.done_maint', 'Виконане ТО')),
            h('div', { class: 'kpr-to', role: 'group', 'aria-labelledby': 'kpr-to-label' }, choices.map((t) => h('label', { class: 'check' },
                h('input', { type: 'checkbox', value: t.id, checked: state.checked.has(t.id),
                    onchange: (e) => { if (e.target.checked) state.checked.add(t.id); else state.checked.delete(t.id); } }),
                ' ' + t.name))),
            h('p', { class: 'hint' }, tr('kpa.repair.done_maint_hint', 'Відлік цих ТО почнеться з дати й одометра ремонту (без одометра — з розрахункового пробігу).')));
    }

    function drawLines() {
        clear(linesBox, state.lines.map(lineRow),
            h('button', { type: 'button', class: 'btn btn-sm', onclick: () => { state.lines.push({ part_id: '', qty: '1' }); drawLines(); } }, tr('kpa.repair.add_part', '+ Запчастина зі складу')));
        drawTotals();
    }

    async function load() {
        const [vehicles, parts] = await Promise.all([
            app.supabase.rpc('kp_repair_vehicles'),
            app.supabase.from('parts').select('id, name, article, unit, qty, avg_cost, archived_at').order('name', { ascending: true }).limit(5000),
        ]);
        if (vehicles.error || parts.error) {
            clear(message, notice(repairErrorText(vehicles.error || parts.error)));
            return;
        }
        for (const v of vehicles.data || []) vehicle.append(h('option', { value: v.id }, v.label));
        state.parts = parts.data || [];
        state.partsById = new Map(state.parts.map((p) => [p.id, p]));
        if (copy) {
            if ((vehicles.data || []).some((v) => v.id === copy.vehicle_id)) vehicle.value = copy.vehicle_id;
            works.value = copy.works;
            provider.value = copy.provider;
            service.value = copy.service_cost;
            state.lines = copy.lines.filter((l) => state.partsById.has(l.part_id));
            clear(message, notice(tr('kpa.repair.copy_note', 'Копія сторнованого ремонту{from}: дата — сьогодні, одометр внесіть заново. Перевірте дані перед збереженням.', { from: copy.from ? tr('kpa.repair.copy_from', ' від {date}', { date: fmtUiDate(copy.from) }) : '' }), 'info'));
        }
        drawLines();
        // Без міграції 3b (або без типів ТО) блок «Виконане ТО» просто не показується.
        const types = await app.supabase.from('maintenance_types').select('id, name, is_active, sort').eq('is_active', true)
            .order('sort', { ascending: true }).limit(200).then((r) => r, () => ({ data: null }));
        state.types = types && !types.error ? types.data || [] : [];
        drawMaintenance();
    }

    const form = h('form', { class: 'card kpr-form', novalidate: true, onsubmit: async (event) => {
        event.preventDefault();
        const values = { vehicle_id: vehicle.value, date: date.value, odometer: odometer.value, works: works.value, provider: provider.value,
            service_cost: service.value, lines: state.lines };
        const errors = validateRepairForm(values, state.partsById, kyivDate());
        if (errors.length) {
            clear(message, h('div', { class: 'notice notice-error', role: 'alert' }, h('ul', { class: 'kpr-errors' }, errors.map((e) => h('li', null, e.text)))));
            return;
        }
        save.disabled = true;
        clear(message);
        const typeIds = maintenancePayload([...state.checked], maintenanceChoices(state.types, vehicle.value));
        // Помилка (нестача на складі, тип ТО в архіві, одометр менший за попередній) — не збережено нічого.
        const { error } = await app.supabase.rpc('kp_repair_save_with_maintenance', repairSavePayload({
            vehicle_id: vehicle.value, date: date.value, odometer: odometer.value, works: works.value, provider: provider.value,
            service_cost: service.value, lines: state.lines,
        }, typeIds));
        save.disabled = false;
        if (error) {
            clear(message, notice(repairErrorText(error)));
            return;
        }
        if (typeIds.length && app.refreshMaintenance) app.refreshMaintenance();
        toast(typeIds.length ? tr('kpa.repair.saved_with_to', 'Ремонт і виконане ТО збережено') : tr('kpa.repair.saved', 'Ремонт збережено'));
        app.go('#/repairs');
    } },
    h('h2', null, tr('kpa.repair.new_btn', 'Новий ремонт')),
    h('div', { class: 'form' },
        h('div', { class: 'field' }, labelHint(h('label', { for: 'kpr-vehicle' }, tr('kpa.term.vehicle', 'Авто')), REPAIR_HINTS.vehicle), vehicle),
        h('div', { class: 'field' }, labelHint(h('label', { for: 'kpr-date' }, tr('kpa.common.date', 'Дата')), REPAIR_HINTS.date), date),
        h('div', { class: 'field' }, labelHint(h('label', { for: 'kpr-odometer' }, tr('kpa.repair.f_odometer', 'Одометр, км')), REPAIR_HINTS.odometer), odometer),
        h('div', { class: 'field kpr-wide' }, labelHint(h('label', { for: 'kpr-works' }, tr('kpa.repair.col_works', 'Роботи')), REPAIR_HINTS.works), works),
        h('div', { class: 'field' }, labelHint(h('label', { for: 'kpr-provider' }, tr('kpa.term.sto', 'СТО')), REPAIR_HINTS.provider), provider),
        h('div', { class: 'field' }, labelHint(h('label', { for: 'kpr-service' }, tr('kpa.repair.f_service_cost', 'Вартість СТО, ₴')), REPAIR_HINTS.service), service),
        maintenanceBox,
        h('div', { class: 'field kpr-wide' }, h('span', { class: 'kpr-label' }, tr('kpa.repair.f_parts_stock', 'Запчастини зі складу')), linesBox)),
    totals,
    message,
    h('div', { class: 'actions kpr-sticky' }, save, h('a', { class: 'btn btn-ghost', href: '#/repairs' }, tr('kpa.common.cancel', 'Скасувати'))));
    service.addEventListener('input', drawTotals);
    vehicle.addEventListener('change', drawMaintenance);
    load();
    return form;
}
