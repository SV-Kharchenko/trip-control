import { fmtDay, locale, tr } from './i18n.js';

// Числа, гроші й дати на екрані — мовою інтерфейсу (Intl); валюта лишається ₴. Документи беруть лише fmtDate (завжди uk).
const formatters = new Map();
function intl(name, options) {
    const key = locale() + ':' + name;
    if (!formatters.has(key)) formatters.set(key, new Intl.NumberFormat(locale(), options));
    return formatters.get(key);
}
const money = () => intl('money', { maximumFractionDigits: 0 });
const number = () => intl('number', { maximumFractionDigits: 1 });

export function num(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

export function fmtMoney(value) {
    const n = num(value);
    return n === null ? '—' : money().format(n) + ' ₴';
}

// Гроші з копійками (ціна одиниці, середня собівартість).
const money2 = () => intl('money2', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function fmtMoneyCents(value) {
    const n = num(value);
    return n === null ? '—' : money2().format(n) + ' ₴';
}

export function fmtNumber(value) {
    const n = num(value);
    return n === null ? '—' : number().format(n);
}

export function fmtPct(value) {
    const n = num(value);
    return n === null ? '—' : (n > 0 ? '+' : '') + number().format(n) + '%';
}

export function fmtDate(value) {
    if (!value) return '—';
    const [y, m, d] = String(value).slice(0, 10).split('-');
    return d && m && y ? `${d}.${m}.${y}` : String(value);
}

// Дата на екрані мовою інтерфейсу. fmtDate вище лишається українською: ним користуються юридичні документи.
export function fmtUiDate(value) {
    return locale().startsWith('uk') ? fmtDate(value) : fmtDay(value);
}

export const STATUS_LABELS = {
    get draft() { return tr('kpa.status.draft', 'Чернетка'); },
    get proposed() { return tr('kpa.status.proposed', 'Запропоновано'); },
    get pending() { return tr('kpa.status.pending', 'На погодженні'); },
    get accepted() { return tr('kpa.status.accepted', 'Прийнято'); },
    get rejected() { return tr('kpa.status.rejected', 'Відхилено'); },
    get done() { return tr('kpa.status.done', 'Виконано'); },
    get cancelled() { return tr('kpa.status.cancelled', 'Скасовано'); },
};

// Дата YYYY-MM-DD у київському часі (так само рахує trip_date на сервері).
export function kyivDate(date = new Date()) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

export function monthRange(today = kyivDate()) {
    const [y, m] = today.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mm = String(m).padStart(2, '0');
    return { from: `${y}-${mm}-01`, to: `${y}-${mm}-${String(last).padStart(2, '0')}` };
}

export function daysBetween(from, to) {
    return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
}

// Дата YYYY-MM-DD ± днів (UTC-арифметика, без зсуву часових поясів).
export function shiftDate(iso, days) {
    return new Date(Date.parse(iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}
