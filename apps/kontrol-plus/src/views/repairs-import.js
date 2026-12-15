// Імпорт початкових залишків з CSV: «Файл → Перевірка (помилкові рядки червоним, фільтр «лише помилки») → Імпортувати».
// Лише CSV UTF-8 (Excel → Зберегти як → CSV UTF-8); .xlsx не розбираємо. Перевірку й запис робить kp_parts_import.
import { h, clear, spinner, notice } from '../ui.js';
import { fmtMoneyCents, fmtNumber } from '../lib/format.js';
import { buildImportRows, CSV_MAX_BYTES, CsvError } from '../lib/csv.js';
import { repairErrorText, importStatusLabel, importErrorText, unitText } from '../lib/repairs.js';
import { tr } from '../lib/i18n.js';

export function importCanCommit(result) {
    return Boolean(result && result.summary && result.summary.errors === 0 && result.summary.total > 0);
}

export function renderImport(app, { onDone } = {}) {
    const state = { rows: [], result: null };
    const file = h('input', { id: 'kpr-i-file', type: 'file', accept: '.csv,text/csv' });
    const onlyErrors = h('input', { id: 'kpr-i-errors', type: 'checkbox' });
    const preview = h('div', { 'aria-live': 'polite' });
    const commit = h('button', { type: 'button', class: 'btn btn-primary', disabled: true }, tr('kpa.import.commit', 'Імпортувати'));

    function draw() {
        const result = state.result;
        if (!result) return;
        const byLine = new Map((result.rows || []).map((r) => [r.line, r]));
        const rows = state.rows.filter((r) => !onlyErrors.checked || (byLine.get(r.line) || {}).status === 'error');
        commit.disabled = !importCanCommit(result);
        const s = result.summary;
        clear(preview,
            h('p', { class: s.errors ? 'notice notice-error' : 'notice notice-info' },
                tr('kpa.import.summary', 'Рядків: {total} · нових запчастин: {new} · приходів до наявних: {existing} · помилок: {errors}', { total: s.total, new: s.new_parts, existing: s.receipts_existing, errors: s.errors })
                + (s.errors ? tr('kpa.import.fix_file', '. Виправте файл і завантажте ще раз — імпорт можливий лише без помилок.') : '.')),
            h('div', { class: 'table-wrap kpr-cards' }, h('table', { class: 'table' },
                h('thead', null, h('tr', null, [tr('kpa.import.col_line', 'Рядок'), tr('kpa.import.col_name', 'Назва'), tr('kpa.import.col_article', 'Артикул'), tr('kpa.doc.quantity', 'Кількість'), tr('kpa.doc.col_price', 'Ціна'), tr('kpa.import.col_result', 'Результат')].map((t) => h('th', null, t)))),
                h('tbody', null, rows.map((r) => {
                    const check = byLine.get(r.line) || { status: 'error', errors: [] };
                    return h('tr', { class: check.status === 'error' ? 'kpr-error-row' : '' },
                        h('td', { 'data-label': tr('kpa.import.col_line', 'Рядок'), class: 'mono' }, String(r.line)),
                        h('td', { 'data-label': tr('kpa.import.col_name', 'Назва') }, r.name || '—'),
                        h('td', { 'data-label': tr('kpa.import.col_article', 'Артикул'), class: 'mono' }, r.article || '—'),
                        h('td', { 'data-label': tr('kpa.doc.quantity', 'Кількість'), class: 'mono' }, /^\d/.test(r.qty) ? fmtNumber(r.qty) + (r.unit ? ' ' + unitText(r.unit) : '') : r.qty || '—'),
                        h('td', { 'data-label': tr('kpa.doc.col_price', 'Ціна'), class: 'mono' }, /^\d/.test(r.unit_price) ? fmtMoneyCents(r.unit_price) : r.unit_price || '—'),
                        h('td', { 'data-label': tr('kpa.import.col_result', 'Результат') }, importStatusLabel(check.status),
                            (check.errors || []).length ? h('div', { class: 'hint hint-error' }, check.errors.map(importErrorText).join('; ')) : null));
                })))));
    }

    file.addEventListener('change', async () => {
        state.result = null;
        commit.disabled = true;
        const f = file.files && file.files[0];
        if (!f) return;
        if (f.size > CSV_MAX_BYTES) {
            clear(preview, notice(tr('kpa.import.too_big', 'Файл більший за 1 МБ.')));
            return;
        }
        if (/\.xlsx?$/i.test(f.name)) {
            clear(preview, notice(tr('kpa.import.need_csv', 'Потрібен CSV: в Excel — «Файл → Зберегти як → CSV UTF-8 (розділювач-кома)».')));
            return;
        }
        clear(preview, spinner(tr('kpa.import.checking', 'Перевіряємо файл…')));
        try {
            state.rows = buildImportRows(await f.text()).rows;
        } catch (error) {
            clear(preview, notice(error instanceof CsvError ? error.message : tr('kpa.import.unreadable', 'Не вдалося прочитати файл.')));
            return;
        }
        const { data, error } = await app.supabase.rpc('kp_parts_import', { p_rows: state.rows, p_commit: false });
        if (error) {
            clear(preview, notice(repairErrorText(error)));
            return;
        }
        state.result = data;
        draw();
    });
    onlyErrors.addEventListener('change', draw);
    commit.addEventListener('click', async () => {
        if (!importCanCommit(state.result)) return;
        commit.disabled = true;
        const { error } = await app.supabase.rpc('kp_parts_import', { p_rows: state.rows, p_commit: true });
        if (error) {
            commit.disabled = false;
            clear(preview, notice(repairErrorText(error)));
            return;
        }
        if (onDone) onDone();
    });

    return h('div', { class: 'card kpr-import' },
        h('h3', null, tr('kpa.import.title', 'Імпорт початкових залишків (CSV)')),
        h('p', { class: 'muted small' },
            tr('kpa.import.help_1', 'Excel → «Файл → Зберегти як → CSV UTF-8». Колонки: {columns} ', { columns: 'Назва, Артикул, Одиниця, Кількість, Ціна за одиницю, Дата, Постачальник, Примітка' }) + // i18n-keep: назви колонок файлу — як у шаблоні
            tr('kpa.import.help_2', '(порядок — будь-який; обовʼязкові — {required}). До 2000 рядків і 1 МБ. Наявний артикул — прихід до наявної запчастини.', { required: 'Назва, Кількість, Ціна' })), // i18n-keep: назви колонок файлу — як у шаблоні
        h('div', { class: 'toolbar' }, h('label', { for: 'kpr-i-file', class: 'kpr-label' }, tr('kpa.import.file', 'Файл CSV')), file,
            h('label', { class: 'check', for: 'kpr-i-errors' }, onlyErrors, tr('kpa.import.only_errors', ' Лише помилки')), commit),
        preview);
}
