// Телематика: мапінг колонок файлу звіту й перетворення рядків у формат RPC tm_import_reports / tm_import_fuel_events.
// Валідація по рядках: порожні рядки пропускаємо, помилки збираємо списком { line, message } (номер рядка файлу), без alert.
import { lazyMap, lazyPair, tr } from '../i18n.js';
import { normPlate, parseDate, parseDateTime, parseEventKind, parseIdleMinutes, parseNumber } from './parse.js';

export const IMPORT_KINDS = lazyMap([
    lazyPair('reports', () => tr('kpa.tm.kind_reports', 'Денні звіти (пробіг, пальне, простій)')),
    lazyPair('fuel_events', () => tr('kpa.tm.kind_fuel', 'Заправки / зливи')),
]);

// Підписи полів мапінгу (мовою інтерфейсу); підказки hints — українські/англійські заголовки файлів, за якими колонки розпізнаються, не інтерфейс.
const LABEL = {
    date: () => tr('kpa.common.date', 'Дата'), plate: () => tr('kpa.tm.f_plate', 'Держномер'), mileage: () => tr('kpa.term.mileage', 'Пробіг'), fuel: () => tr('kpa.term.fuel_consumption', 'Пальне'),
    idle: () => tr('kpa.tm.f_idle', 'Простій'), engine: () => tr('kpa.term.engine_hours', 'Мотогодини'), ts: () => tr('kpa.tm.f_ts', 'Дата й час'), liters: () => tr('kpa.tm.f_liters', 'Літри'),
    kind: () => tr('kpa.tm.f_kind', 'Тип (заправка / злив)'), place: () => tr('kpa.tm.f_place', 'Місце'),
};

// Поля мапінгу. required — без них імпорт неможливий.
export const FIELDS = {
    reports: [
        { key: 'date', get label() { return LABEL.date(); }, required: true, hints: ['дата', 'date', 'день'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
        { key: 'ref', get label() { return LABEL.plate(); }, required: true, hints: ['держномер', 'держ. номер', 'номер', 'авто', 'транспорт', 'машина', 'plate', 'vehicle', 'name'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
        { key: 'mileage', get label() { return LABEL.mileage(); }, hints: ['пробіг', 'пробег', 'відстань', 'mileage', 'distance', 'км'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
        { key: 'fuel', get label() { return LABEL.fuel(); }, hints: ['пальне', 'паливо', 'витрата', 'топливо', 'расход', 'fuel'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
        { key: 'idle', get label() { return LABEL.idle(); }, hints: ['простій', 'простои', 'простой', 'стоянка', 'idle'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
        { key: 'engine', get label() { return LABEL.engine(); }, hints: ['мотогодин', 'моточас', 'моточасы', 'engine'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
    ],
    fuel_events: [
        { key: 'ts', get label() { return LABEL.ts(); }, required: true, hints: ['дата', 'час', 'date', 'time'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
        { key: 'ref', get label() { return LABEL.plate(); }, required: true, hints: ['держномер', 'номер', 'авто', 'транспорт', 'машина', 'plate', 'vehicle'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
        { key: 'liters', get label() { return LABEL.liters(); }, required: true, hints: ['літр', 'литр', 'обсяг', 'об\'єм', 'кількість', 'volume', 'liters'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
        { key: 'kind', get label() { return LABEL.kind(); }, hints: ['тип', 'подія', 'событие', 'вид', 'type', 'event'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
        { key: 'location', get label() { return LABEL.place(); }, hints: ['місце', 'место', 'адреса', 'location', 'address', 'азс'] }, // i18n-keep: підказки — заголовки файлів, за якими розпізнаються колонки
    ],
};

const norm = (s) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

// Припущення мапінгу за заголовками: для кожного поля — перший заголовок, що містить підказку. Одна колонка — одному полю.
export function guessMapping(kind, headers) {
    const used = new Set();
    const mapping = {};
    for (const field of FIELDS[kind]) {
        const idx = headers.findIndex((h, i) => !used.has(i) && field.hints.some((hint) => norm(h).includes(hint)));
        if (idx >= 0) { mapping[field.key] = headers[idx]; used.add(idx); }
    }
    return mapping;
}

// Збережений шаблон діє, лише якщо всі його заголовки є у файлі; інакше — припущення за заголовками.
export function applyTemplate(kind, template, headers) {
    const has = (h) => headers.some((x) => norm(x) === norm(h));
    const entries = template && typeof template === 'object' ? Object.entries(template).filter(([k, v]) => FIELDS[kind].some((f) => f.key === k) && typeof v === 'string' && v) : [];
    if (!entries.length || !entries.every(([, v]) => has(v))) return guessMapping(kind, headers);
    const mapping = {};
    for (const [k, v] of entries) mapping[k] = headers.find((x) => norm(x) === norm(v));
    return mapping;
}

export function missingRequired(kind, mapping) {
    return FIELDS[kind].filter((f) => f.required && !mapping[f.key]).map((f) => f.label);
}

function columnOf(headers, name) {
    return name ? headers.findIndex((h) => norm(h) === norm(name)) : -1;
}

// records[0] — заголовки; решта — рядки даних. Ліміт рядків для RPC — 5000.
export const MAX_IMPORT_ROWS = 5000;

function emptyRow(cells) {
    return !cells.some((c) => String(c ?? '').trim() !== '');
}

function numberCell(cells, col, label, errors) {
    if (col < 0) return '';
    const v = parseNumber(cells[col]);
    if (v === null) errors.push(tr('kpa.tm.e_number', '«{field}»: «{v}» — не число', { field: label, v: String(cells[col]).trim() }));
    return v;
}

// → { rows, errors: [{ line, message }], empty }.
// options: { idleUnit: 'min' | 'h' }
export function buildReportRows(records, mapping, options = {}) {
    const headers = (records[0] ? records[0].cells : []).map((c) => String(c ?? '').trim());
    const col = Object.fromEntries(FIELDS.reports.map((f) => [f.key, columnOf(headers, mapping[f.key])]));
    const rows = [];
    const errors = [];
    let empty = 0;
    for (const rec of records.slice(1)) {
        if (emptyRow(rec.cells)) { empty += 1; continue; }
        const problems = [];
        const date = parseDate(rec.cells[col.date]);
        if (date === null) problems.push(tr('kpa.tm.e_date', '«Дата»: «{v}» — очікується дд.мм.рррр або рррр-мм-дд', { v: String(rec.cells[col.date]).trim() }));
        else if (date === '') problems.push(tr('kpa.tm.e_date_empty', '«Дата» порожня'));
        const ref = String(rec.cells[col.ref] ?? '').trim();
        if (!ref) problems.push(tr('kpa.tm.e_plate_empty', '«Держномер» порожній'));
        else if (ref.length > 40) problems.push(tr('kpa.tm.e_plate_long', '«Держномер» задовгий'));
        const mileage = numberCell(rec.cells, col.mileage, LABEL.mileage(), problems);
        const fuel = numberCell(rec.cells, col.fuel, LABEL.fuel(), problems);
        const engine = numberCell(rec.cells, col.engine, LABEL.engine(), problems);
        let idle = '';
        if (col.idle >= 0) {
            idle = parseIdleMinutes(rec.cells[col.idle], options.idleUnit);
            if (idle === null) problems.push(tr('kpa.tm.e_idle', '«Простій»: «{v}» — не число і не год:хв', { v: String(rec.cells[col.idle]).trim() }));
        }
        if (problems.length) { errors.push({ line: rec.line, message: problems.join('; ') }); continue; }
        rows.push({ date, ref, mileage_km: mileage, fuel_used_l: fuel, idle_minutes: idle, engine_hours: engine, raw: rawOf(headers, rec.cells) });
    }
    return { rows, errors, empty };
}

// options: { defaultKind: 'refuel' | 'drain' } — вид, якщо колонки «Тип» немає або в рядку порожньо.
export function buildFuelRows(records, mapping, options = {}) {
    const headers = (records[0] ? records[0].cells : []).map((c) => String(c ?? '').trim());
    const col = Object.fromEntries(FIELDS.fuel_events.map((f) => [f.key, columnOf(headers, mapping[f.key])]));
    const rows = [];
    const errors = [];
    let empty = 0;
    for (const rec of records.slice(1)) {
        if (emptyRow(rec.cells)) { empty += 1; continue; }
        const problems = [];
        const ts = parseDateTime(rec.cells[col.ts]);
        if (ts === null) problems.push(tr('kpa.tm.e_ts', '«Дата й час»: «{v}» — очікується дд.мм.рррр гг:хх або рррр-мм-дд', { v: String(rec.cells[col.ts]).trim() }));
        else if (ts === '') problems.push(tr('kpa.tm.e_ts_empty', '«Дата й час» порожні'));
        const ref = String(rec.cells[col.ref] ?? '').trim();
        if (!ref) problems.push(tr('kpa.tm.e_plate_empty', '«Держномер» порожній'));
        const liters = numberCell(rec.cells, col.liters, LABEL.liters(), problems);
        if (liters === '') problems.push(tr('kpa.tm.e_liters_empty', '«Літри» порожні'));
        else if (liters !== null && Number(liters) <= 0) problems.push(tr('kpa.tm.e_liters_pos', '«Літри» мають бути більше нуля'));
        let kind = col.kind >= 0 ? parseEventKind(rec.cells[col.kind]) : '';
        if (kind === null) problems.push(tr('kpa.tm.e_kind', '«Тип»: «{v}» — очікується «Заправка» або «Злив»', { v: String(rec.cells[col.kind]).trim() }));
        else if (!kind) kind = options.defaultKind || '';
        if (kind === '') problems.push(tr('kpa.tm.e_no_kind', 'не вказано тип події'));
        if (problems.length) { errors.push({ line: rec.line, message: problems.join('; ') }); continue; }
        rows.push({ ts, ref, kind, liters, location: col.location >= 0 ? String(rec.cells[col.location] ?? '').trim() : '', raw: rawOf(headers, rec.cells) });
    }
    return { rows, errors, empty };
}

// Оригінальний рядок файлу (заголовок → значення) зберігаємо в raw: короткі значення, не більше 12 колонок.
function rawOf(headers, cells) {
    const raw = {};
    headers.slice(0, 12).forEach((h, i) => { if (h) raw[h.slice(0, 60)] = String(cells[i] ?? '').slice(0, 120); });
    return raw;
}

// Пачки для RPC: рядки одного авто не розривають між пачками (тоді «незмеплено» по пачках додається без подвійного підрахунку).
export const IMPORT_CHUNK = 1000;
export function chunkByRef(rows, size = IMPORT_CHUNK) {
    const groups = new Map();
    for (const row of rows) {
        const key = normPlate(row.ref);
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(row);
    }
    const chunks = [];
    let current = [];
    for (const group of groups.values()) {
        if (current.length && current.length + group.length > size) { chunks.push(current); current = []; }
        current = current.concat(group);
    }
    if (current.length) chunks.push(current);
    return chunks;
}

export function partialImportText(done, total) {
    return tr('kpa.tm.partial', 'Імпортовано {done} з {total} рядків. Повторний імпорт цього ж файлу безпечний — дублікатів не буде.', { done, total });
}
