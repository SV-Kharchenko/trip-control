// Картка подорожнього листа в компактному стилі 1С (підпис зліва, значення поруч): Шапка, ТЗ і водій, Завдання, Виїзд,
// Повернення, Розрахунок. Видано → поля повернення можна зберігати до закриття («Зберегти повернення») і «Закрити лист» (пробіг і
// витрату рахує сервер, тут — той самий розрахунок наперед), Закрито / Анульовано — лише перегляд. Анулює лише owner. Нижче — ТТН цього ж рейсу.
import { h, clear, spinner, notice, toast, confirmButton } from '../ui.js';
import { fmtUiDate as fmtDate, shiftDate } from '../lib/format.js';
import { docNumberText } from '../lib/docs.js';
import { normNeedsLoadedKm, calcTripSheet, closePayload, fmtDateTime, isoToLocal, tsErrorText, tsHeading, tsSections } from '../lib/trip-sheet.js';
import { showError, statusBadge, pdfButton, excelButton, cancelControl } from './docs.js';
import { docsBackHash } from '../lib/docs-requests.js';
import {
    stageColumns, closeProblems, loadedKmWarning, marksFromDoc, marksPayload, pretripLocked, stageFromDoc, stageTotals, stagesPayload, tsBackSections, tsFrontMarks, tsStageRows,
    tsTotals, validateStages,
} from '../lib/trip-sheet-stages.js';
import { refuelColumns, refuelFromDoc, refuelsPayload, refuelsTotal, tsRefuelRows, validateRefuels } from '../lib/trip-sheet-refuels.js';
import { marksEditor, stagesEditor } from './docs-ts-stages.js';
import { refuelsEditor } from './docs-ts-refuels.js';
import { tr, uiDecimal } from '../lib/i18n.js';

const fmt1 = (n) => (n === null || n === undefined ? '—' : uiDecimal(n));

export function renderTripSheetCard(app, access, id) {
    const box = h('div', null, spinner());

    async function load() {
        const { data, error } = await app.supabase.rpc('kp_trip_sheet_get', { p_id: id });
        if (error) return showError(app, box, error);
        draw(data);
        if (data.calculation_id) loadRelated(data);
    }

    // ТТН цього ж рейсу (за calculation_id) — посилання зі статусами.
    async function loadRelated(doc) {
        const holder = box.querySelector('.kpts-related-box');
        if (!holder) return;
        const { data, error } = await app.supabase.rpc('kp_ttn_list', {
            p_from: shiftDate(doc.doc_date, -365), p_to: shiftDate(doc.doc_date, 365), p_client: null, p_status: null, p_calculation: doc.calculation_id,
        });
        if (error || !(data || []).length) return;
        clear(holder, h('h3', { class: 'section-title' }, tr('kpa.ts.ttn_of_trip', 'ТТН цього рейсу')),
            h('ul', { class: 'kpts-related' }, data.map((t) => h('li', null,
                h('a', { href: '#/docs/ttn/' + t.id }, tr('kpa.ts.ttn_link', 'ТТН № {number}', { number: t.number_text || t.number })), tr('kpa.doc.of_date', ' від {date}', { date: fmtDate(t.doc_date) }) + ' · ',
                statusBadge(t.status === 'cancelled' ? 'cancelled' : 'issued')))));
    }

    function closeForm(doc, ctx) {
        const saved = (value) => (value === null || value === undefined ? '' : String(value).replace('.', ','));
        const at = h('input', { type: 'datetime-local', value: isoToLocal(doc.return_at || new Date().toISOString()), 'aria-label': tr('kpa.ts.return_at', 'Дата і час повернення') });
        const odo = h('input', { type: 'text', inputmode: 'numeric', value: saved(doc.return_odometer), 'aria-label': tr('kpa.ts.return_odo_aria', 'Спідометр при поверненні') });
        const left = h('input', { type: 'text', inputmode: 'decimal', value: saved(doc.return_fuel_left), 'aria-label': tr('kpa.ts.return_fuel_aria', 'Залишок пального при поверненні') });
        const preview = h('div', { class: 'kpr-totals', 'aria-live': 'polite' });
        const message = h('div', { 'aria-live': 'polite' });
        const task = doc.task || {};
        const veh = doc.vehicle || {};
        const current = () => calcTripSheet({
            depart_odometer: doc.depart_odometer, depart_fuel_left: doc.depart_fuel_left, fuel_issued: doc.fuel_issued,
            return_odometer: odo.value, return_fuel_left: left.value, fuel_refueled: ctx.refuelL ? ctx.refuelL() : 0,
            loaded_km: ctx.loadedKm ? ctx.loadedKm() : task.loaded_km, fuel_load: veh.fuel_load, fuel_empty: veh.fuel_empty,
        });
        const redraw = () => {
            const r = current();
            if (r.distance_km === null) return clear(preview, h('span', { class: 'muted small' }, tr('kpa.ts.enter_return', 'Внесіть спідометр і залишок пального — покажемо пробіг і витрату.')));
            const loadedKm = ctx.loadedKm ? ctx.loadedKm() : task.loaded_km;
            const noLoaded = r.fuel_norm === null && !String(loadedKm ?? '').trim();
            const kmWarn = loadedKmWarning(loadedKm, r.distance_km, Boolean(ctx.loadedFromStages && ctx.loadedFromStages()), tr);
            clear(preview,
                h('span', null, tr('kpa.ts.norms', 'Норми: '), h('b', null, tr('kpa.ts.norms_value', '{load} / {empty} л/100 км', { load: fmt1(veh.fuel_load), empty: fmt1(veh.fuel_empty) })), tr('kpa.ts.norms_note', ' (з вантажем / порожній)')),
                h('span', null, tr('kpa.ts.distance', 'Пробіг: '), h('b', null, tr('kpa.ts.val_km', '{value} км', { value: fmt1(r.distance_km) }))),
                h('span', null, tr('kpa.ts.refuels_label', 'Дозаправки: '), h('b', null, tr('kpa.ts.val_l', '{value} л', { value: fmt1(ctx.refuelL ? ctx.refuelL() : 0) }))),
                h('span', null, tr('kpa.ts.fact', 'Факт: '), h('b', null, tr('kpa.ts.val_l', '{value} л', { value: fmt1(r.fuel_actual) })), h('span', { class: 'muted small' }, tr('kpa.ts.fact_formula', ' = виїзд + видано + дозаправки − залишок'))),
                h('span', { title: noLoaded ? normNeedsLoadedKm(tr) : null }, tr('kpa.ts.by_norm', 'За нормою: '), h('b', null, r.fuel_norm === null ? '—' : tr('kpa.ts.val_l', '{value} л', { value: fmt1(r.fuel_norm) })),
                    noLoaded ? h('small', { class: 'muted' }, ' ' + normNeedsLoadedKm(tr)) : null),
                h('span', null, tr('kpa.ts.diff', 'Різниця: '), h('b', null, r.fuel_diff === null ? '—' : tr('kpa.ts.val_l', '{value} л', { value: (r.fuel_diff > 0 ? '+' : '') + fmt1(r.fuel_diff) }))),
                kmWarn ? h('span', { class: 'hint hint-warn', role: 'status' }, tr('kpa.ts.warn_close', '{warning} (попередження, закрити можна)', { warning: kmWarn })) : null,
                Object.values(r.errors).length ? h('span', { class: 'hint hint-error' }, Object.values(r.errors)[0]) : null);
        };
        ctx.redraw = redraw;
        const sync = () => { redraw(); ctx.onInput(odo.value, left.value); };
        odo.addEventListener('input', sync);
        left.addEventListener('input', sync);
        const row = (label, control, cls) => h('div', { class: 'field kpc-row' }, h('label', null, label), h('span', { class: 'kpc-box ' + cls }, control));
        const values = () => closePayload({ return_at: at.value, return_odometer: odo.value, return_fuel_left: left.value });
        // Зберегти повернення без закриття: поля редагуються, доки лист «Видано». Порожнє поле очищає збережене значення.
        const saveDraft = async () => {
            clear(message);
            const saved1 = await ctx.saveExtra();
            if (!saved1.ok) return clear(message, saved1.node);
            const { error } = await app.supabase.rpc('kp_trip_sheet_return_save', { p_id: doc.id, p_data: values() });
            if (error) return clear(message, notice(tsErrorText(error)));
            toast(tr('kpa.ts.return_saved', 'Дані повернення збережено'));
            load();
        };
        const run = async () => {
            clear(message);
            const r = current();
            // Те саме, що перевіряє сервер: без дати/часу й одометра повернення лист не закривається.
            const need = closeProblems({ return_at: at.value, return_odometer: odo.value, return_fuel_left: left.value }, doc);
            if (Object.keys(need).length) return clear(message, notice(Object.values(need)[0]));
            if (Object.keys(r.errors).length) return clear(message, notice(Object.values(r.errors)[0]));
            const saved2 = await ctx.saveExtra();
            if (!saved2.ok) return clear(message, saved2.node);
            const { error } = await app.supabase.rpc('kp_trip_sheet_close', { p_id: doc.id, p_data: values() });
            if (error) return clear(message, notice(tsErrorText(error)));
            toast(tr('kpa.ts.closed_toast', 'Лист закрито'));
            load();
        };
        redraw();
        ctx.onInput(odo.value, left.value);
        return h('div', { class: 'card kpc' },
            h('h3', { class: 'kpc-section' }, tr('kpa.ts.return_title', 'Повернення (змінюється до закриття листа)')),
            row(tr('kpa.ts.return_at', 'Дата і час повернення'), at, 'kpc-w-m'), row(tr('kpa.ts.odometer', 'Спідометр, км'), odo, 'kpc-w-s'), row(tr('kpa.ts.fuel_left', 'Залишок пального, л'), left, 'kpc-w-s'),
            preview, message,
            h('div', { class: 'actions kpc-actions' },
                h('button', { type: 'button', class: 'btn', onclick: saveDraft }, tr('kpa.ts.save_return', 'Зберегти повернення')),
                confirmButton(tr('kpa.ts.close', 'Закрити лист'), tr('kpa.ts.close_confirm', 'Після закриття лист не змінюється. Закрити?'), run, 'btn btn-primary')));
    }

    const sectionCard = (section) => h('div', { class: 'card kpc-view' },
        h('h3', { class: 'kpc-section' }, section.title),
        h('dl', { class: 'kpt-dl' }, section.rows.map(([label, value]) => h('div', { class: 'kv' }, h('dt', null, label), h('dd', null, value)))));

    // Лицьовий бік (шапка … виїзд, допуск до рейсу) і повернення з розрахунком; у режимі редагування відмітки й підсумки — в блоках нижче.
    function viewSections(doc, editable) {
        const base = tsSections(doc, tr);
        const out = [...base.slice(0, 4), ...(editable ? [] : [tsFrontMarks(doc, tr)]), ...base.slice(4)];
        return out.map(sectionCard);
    }

    // Таблиця етапів + відмітки після рейсу + підсумки для читання (закритий / анульований лист або режим перегляду).
    function stageView(doc) {
        const rows = tsStageRows(doc, tr);
        const totals = tsTotals(doc, { tr });
        const stageCols = stageColumns(tr);
        const refuelCols = refuelColumns(tr);
        return h('div', null,
            h('div', { class: 'card kpc-view' }, h('h3', { class: 'kpc-section' }, tr('kpa.ts.back_stages', 'Зворотний бік: етапи')),
                rows.length
                    ? h('div', { class: 'table-wrap kpr-cards kpts-table' }, h('table', { class: 'table' },
                        h('thead', null, h('tr', null, stageCols.map(([t]) => h('th', null, t)))),
                        h('tbody', null, rows.map((row) => h('tr', null, row.map((cell, i) => h('td', { 'data-label': stageCols[i][0], class: i >= 7 ? 'mono' : '' }, cell)))))))
                    : h('p', { class: 'muted' }, tr('kpa.ts.no_stages_entered', 'Етапів не внесено.'))),
            h('div', { class: 'card kpc-view' }, h('h3', { class: 'kpc-section' }, tr('kpa.ts.refuels_title', 'Дозаправки в дорозі')),
                (doc.refuels || []).length
                    ? h('div', { class: 'table-wrap kpr-cards kpts-table' }, h('table', { class: 'table' },
                        h('thead', null, h('tr', null, refuelCols.map(([t]) => h('th', null, t)))),
                        h('tbody', null, tsRefuelRows(doc, tr).map((row) => h('tr', null, row.map((cell, i) => h('td', { 'data-label': refuelCols[i][0], class: i >= 3 && i <= 5 ? 'mono' : '' }, cell)))))))
                    : h('p', { class: 'muted' }, tr('kpa.ts.no_refuels_view', 'Дозаправок у дорозі не було.'))),
            tsBackSections(doc, totals, tr).map(sectionCard));
    }

    // Редактор відміток і етапів + форма закриття + живі підсумки (лист «Видано»).
    function editBlocks(doc) {
        const marks = marksFromDoc(doc);
        const totalsBox = h('div', { class: 'card kpc-view' });
        let editor = null;
        let refEditor = null;
        const closeCtx = {};
        let ret = { odo: doc.return_odometer, left: doc.return_fuel_left };
        const refresh = () => {
            const t = tsTotals(doc, { stages: editor.get(), refuels: refEditor.get(), returnOdometer: ret.odo, returnFuelLeft: ret.left, tr });
            clear(totalsBox, h('h3', { class: 'kpc-section' }, tr('kpa.ts.totals', 'Підсумки')),
                h('dl', { class: 'kpt-dl' }, tsBackSections(doc, t, tr)[1].rows.map(([label, value]) => h('div', { class: 'kv' }, h('dt', null, label), h('dd', null, value)))));
        };
        refEditor = refuelsEditor((doc.refuels || []).map(refuelFromDoc), () => { refresh(); if (closeCtx.redraw) closeCtx.redraw(); });
        editor = stagesEditor((doc.stages || []).map(stageFromDoc), () => { refresh(); if (closeCtx.redraw) closeCtx.redraw(); });
        const message = h('div', { 'aria-live': 'polite' });
        // Зберігає відмітки й етапи; повертає { ok, node } — node з помилкою для показу.
        const saveExtra = async () => {
            const bad = validateStages(editor.get());
            if (Object.keys(bad).length) return { ok: false, node: notice(tr('kpa.ts.check_stages', 'Перевірте етапи: числа не менше 0, вибуття не раніше прибуття.')) };
            if (Object.keys(validateRefuels(refEditor.get())).length) return { ok: false, node: notice(tr('kpa.ts.check_refuels', 'Перевірте дозаправки: літри обов’язкові й більші за 0, ціна не менше 0.')) };
            const { error } = await app.supabase.rpc('kp_trip_sheet_extra_save', { p_id: doc.id, p_data: { ...marksPayload(marks, { locked: pretripLocked(doc) }), stages: stagesPayload(editor.get()) } });
            if (error) return { ok: false, node: notice(tsErrorText(error)) };
            const refuelSave = await app.supabase.rpc('kp_trip_sheet_refuels_save', { p_id: doc.id, p_rows: refuelsPayload(refEditor.get()) });
            return refuelSave.error ? { ok: false, node: notice(tsErrorText(refuelSave.error)) } : { ok: true };
        };
        const save = h('button', { type: 'button', class: 'btn btn-primary', onclick: async () => {
            clear(message);
            const res = await saveExtra();
            if (!res.ok) return clear(message, res.node);
            toast(tr('kpa.ts.marks_saved', 'Відмітки, етапи й дозаправки збережено'));
            return load();
        } }, tr('kpa.ts.save_marks', 'Зберегти відмітки, етапи й дозаправки'));
        Object.assign(closeCtx, {
            saveExtra, onInput: (odo, left) => { ret = { odo, left }; refresh(); },
            refuelL: () => refuelsTotal(refEditor.get()),
            // Км з вантажем для норми: сума з етапів, якщо вони внесені (як у kp_trip_sheet_close), інакше план із завдання.
            loadedKm: () => { const st = stageTotals(editor.get()); return st.loaded_km !== null && st.loaded_km > 0 ? st.loaded_km : (doc.task || {}).loaded_km; },
            loadedFromStages: () => { const st = stageTotals(editor.get()); return st.loaded_km !== null && st.loaded_km > 0; },
        });
        const close = access.canWrite ? closeForm(doc, closeCtx) : null;
        refresh();
        return h('div', null,
            h('div', { class: 'card kpc' }, h('h3', { class: 'kpc-section' }, tr('kpa.ts.marks_title', 'Відмітки (допуск до рейсу, механік, диспетчер)')), marksEditor(marks, () => {}, { locked: pretripLocked(doc) })),
            h('div', { class: 'card kpc' }, h('h3', { class: 'kpc-section' }, tr('kpa.ts.back_stages', 'Зворотний бік: етапи')), editor.node),
            h('div', { class: 'card kpc' }, h('h3', { class: 'kpc-section' }, tr('kpa.ts.refuels_title', 'Дозаправки в дорозі')), refEditor.node),
            h('div', { class: 'actions kpc-actions' }, save), message,
            close, totalsBox);
    }

    function draw(doc) {
        const issued = doc.status === 'issued';
        const editable = issued && access.canWrite;
        clear(box,
            h('a', { class: 'back', href: docsBackHash('trip_sheet') }, tr('kpa.doc.back', '← До документів')),
            h('div', { class: 'page-head' },
                h('div', null,
                    h('h2', null, tsHeading(doc, tr), tr('kpa.doc.of_date', ' від {date}', { date: fmtDate(doc.doc_date) }), ' ', statusBadge(doc.status, 'trip_sheet')),
                    h('p', { class: 'muted' }, doc.client_name ? [tr('kpa.ts.customer_label', 'Замовник: '), h('a', { href: '#/clients/' + doc.client_id }, doc.client_name), ' · '] : null,
                        doc.created_by_email ? tr('kpa.ts.issued_by', 'видав(ла) {who}', { who: doc.created_by_email }) : '', doc.closed_at ? tr('kpa.ts.closed_by', ' · закрив(ла) {when}', { when: fmtDateTime(doc.closed_at, fmtDate) }) : '')),
                h('div', { class: 'actions' },
                    pdfButton(app, doc.id, tr('kpa.doc.download_pdf', 'Завантажити PDF'), 'btn btn-primary', 'trip_sheet'),
                    excelButton(app, doc.id, 'trip_sheet', 'Excel', 'btn'))),
            doc.status === 'cancelled' ? notice(tr('kpa.doc.cancelled_note', 'Анульовано {date}{who}: {reason}. Номер не використовується повторно.', {
                date: fmtDate(doc.cancelled_at), who: doc.cancelled_by_email ? ' (' + doc.cancelled_by_email + ')' : '', reason: doc.cancelled_reason || '—' }), 'error') : null,
            ...viewSections(doc, editable),
            editable ? editBlocks(doc) : stageView(doc),
            h('div', { class: 'kpts-related-box' }),
            access.isOwner && issued ? h('div', { class: 'card kpd-danger' }, h('h3', null, tr('kpa.doc.voiding', 'Анулювання')),
                h('p', { class: 'small muted' }, tr('kpa.ts.about_void', 'Лист не видаляється: він лишається в списку з позначкою «Анульовано», номер не повторюється. Закритий лист анулювати не можна.')),
                cancelControl(app, { ...doc, kind: 'trip_sheet', number_text: docNumberText(doc) }, load)) : null);
    }

    load();
    return box;
}
