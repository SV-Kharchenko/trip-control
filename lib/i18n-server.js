// Мова на сервері (PR 1c): requestLang, serverT, plural, дата й гроші за мовою, localizeError.
// Без залежностей від інших lib-файлів; НЕ імпортується з lib/weekly-report.js (той модуль працює й у браузері).
// Словник en — lib/i18n/en.js (статичний імпорт: Vercel не трасує динамічні шляхи).
import EN from './i18n/en.js';
import { UK_BODIES, UK_FIELDS } from './i18n/uk-bodies.js';

const KEY_BY_TEXT = Object.fromEntries(Object.entries(UK_BODIES).map(([key, text]) => [text, key]));

export const SERVER_LANGS = ['uk', 'en'];

// Лише uk | en; регістр і пробіли ігноруються, будь-що інше (ru, довгі рядки) → ''.
export function normLang(value) {
    const text = String(value == null ? '' : value).trim().toLowerCase();
    return text === 'uk' || text === 'en' ? text : '';
}

function headerValue(req, name) {
    const headers = req && req.headers;
    if (!headers) return '';
    if (typeof headers.get === 'function') return headers.get(name) || '';
    const raw = headers[name] !== undefined ? headers[name] : headers[name.toLowerCase()];
    return Array.isArray(raw) ? raw[0] : raw;
}

// Пріоритет: 1) X-TC-Lang; 2) user_metadata.lang авторизованого користувача; 3) uk. Компанії Контроль+ (plan === 'control_plus') — завжди uk.
export function requestLang(req, user, options = {}) {
    if (options.plan === 'control_plus') return 'uk';
    const explicit = normLang(headerValue(req, 'x-tc-lang'));
    if (explicit) return explicit;
    const meta = user && (user.user_metadata || user.userMetadata);
    return normLang(meta && meta.lang) || 'uk';
}

export function interpolate(text, params) {
    return String(text).replace(/\{(\w+)\}/g, (all, name) => (params && params[name] != null ? String(params[name]) : all));
}

function pluralCategory(lang, n) {
    try { return new Intl.PluralRules(lang === 'en' ? 'en-GB' : 'uk-UA').select(Number(n)); } catch { return 'other'; }
}

// serverT('en', 'srv.err.auth.required', 'Необхідна авторизація.', { name }) → переклад або український дефолт (uk і невідомий ключ).
export function serverT(lang, key, ukDefault, params) {
    if (lang === 'en') {
        const value = EN[key];
        if (typeof value === 'string') return interpolate(value, params);
    }
    return interpolate(ukDefault, params);
}

// forms: { one, few, many, other } (uk) — en бере one / other зі словника.
export function serverPlural(lang, key, n, ukForms, params) {
    const p = Object.assign({}, params, { n });
    if (lang === 'en') {
        const value = EN[key];
        if (value && typeof value === 'object') return interpolate(value[pluralCategory('en', n)] || value.other || '', p);
    }
    const form = ukForms[pluralCategory('uk', n)] || ukForms.other;
    return interpolate(form, p);
}

// Текст помилки мовою запиту. Без i18n або для uk — message як є (вербатим).
export function localizeError(lang, error) {
    if (!error) return '';
    if (lang !== 'en') return error.message;
    if (error.i18n && error.i18n.key) return serverT('en', error.i18n.key, error.message, error.i18n.params);
    // Помилка без явного ключа (напр. текст із lib/approvals.js): шукаємо ключ за точним українським текстом.
    const key = KEY_BY_TEXT[error.message];
    return key ? serverT('en', key, error.message) : error.message;
}

// Дата в поясі Europe/Kyiv: uk — як раніше (uk-UA), en — en-GB.
export function formatKyivDate(lang, iso) {
    const at = new Date(iso);
    if (!Number.isFinite(at.getTime())) return '';
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'uk-UA', { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', year: 'numeric' }).format(at);
}

// uk: «1 234 грн» (як formatUah); en: «1234 UAH».
export function formatMoney(lang, value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    if (lang === 'en') return String(Math.round(n)) + ' UAH';
    return new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 }).format(Math.round(n)).replace(/[\u00a0\u202f]/g, ' ') + ' грн'; // i18n-keep: канон: «грн» у форматі uk (байт-у-байт як formatUah)
}

export function escapeHtml(value) {
    return String(value == null ? '' : value)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Заголовки й теми листів: без керуючих символів (\r\n у Bcc-ін'єкції).
export function oneLineText(value, max) {
    return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max || 180);
}

function localizeText(lang, text) {
    const key = KEY_BY_TEXT[text];
    if (key) return serverT(lang, key, text);
    for (const [pattern, paramKey, param] of PARAMETRIC) {
        const found = pattern.exec(text);
        if (found) return serverT(lang, paramKey, text, { [param]: found[1] });
    }
    return text;
}

// i18n-uk-source:start українські шаблони відповідей із числом: зворотний пошук ключа за патерном (параметр підставляється в переклад)
const PARAMETRIC = [
    [/^Забагато точок маршруту\. Максимум (\d+)\.$/, 'srv.err.poi.too_many_points', 'max'],
    [/^Ліміт демо-режиму вичерпано: (\d+) розрахунків на добу\. Спробуйте завтра або отримайте повний доступ\.$/, 'srv.err.calc.demo_limit', 'limit']
];
// i18n-uk-source:end

// Тіло відповіді { code, error, fields?, errors? } мовою запиту (лише en змінює текст; форма й коди незмінні).
export function localizeBody(lang, body) {
    if (lang !== 'en' || !body || typeof body !== 'object' || Array.isArray(body)) return body;
    const out = Object.assign({}, body);
    if (typeof body.error === 'string') {
        if ((body.code === 'MISSING_FIELDS' || body.code === 'BAD_FACT') && Array.isArray(body.fields)) {
            const fields = body.fields.map((k) => (UK_FIELDS[k] ? serverT('en', 'srv.field.' + k, UK_FIELDS[k]) : String(k))).join(', ');
            out.error = body.code === 'BAD_FACT' ? serverT('en', 'srv.err.calc.fact_check', body.error, { fields }) : serverT('en', 'srv.err.calc.fill_in', body.error, { fields });
        } else {
            out.error = localizeText('en', body.error);
        }
    }
    if (body.errors && typeof body.errors === 'object') {
        out.errors = Object.fromEntries(Object.entries(body.errors).map(([k, v]) => [k, typeof v === 'string' ? localizeText('en', v) : v]));
    }
    return out;
}

// Обгортка res: res.status(n).json(body) і res.json(body) локалізують body за getLang() у момент відповіді
// (мова може уточнитись після авторизації: user_metadata.lang).
export function localizeResponse(res, getLang) {
    if (!res || res.__tcLocalized) return res;
    const wrapJson = (target) => {
        if (!target || typeof target.json !== 'function' || target.__tcJsonLocalized) return;
        const json = target.json.bind(target);
        target.json = (body) => json(localizeBody(getLang(), body));
        target.__tcJsonLocalized = true;
    };
    if (typeof res.status === 'function') {
        const status = res.status.bind(res);
        res.status = (code) => { const next = status(code); wrapJson(next); return next; };
    }
    wrapJson(res);
    res.__tcLocalized = true;
    return res;
}

// Залежність для lib/weekly-report.js (він не імпортує інших файлів): { lang, t, plural, money } мовою листа.
export function mailI18n(lang) {
    return {
        lang,
        t: (key, ukDefault, params) => serverT(lang, key, ukDefault, params),
        plural: (key, n, ukForms, params) => serverPlural(lang, key, n, ukForms, params),
        money: (value) => formatMoney(lang, value)
    };
}
