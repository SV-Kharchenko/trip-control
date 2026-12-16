// Мова на сервері (PR 1c): requestLang, serverT, plural, дата й гроші за мовою, localizeError.
// Без залежностей від інших lib-файлів; НЕ імпортується з lib/weekly-report.js (той модуль працює й у браузері).
// Словники мов — lib/i18n/<код>.js (статичний імпорт: Vercel не трасує динамічні шляхи). Додати мову: файл словника, import + рядок у DICTS і LANG_META.
import EN from './i18n/en.js';
import { UK_BODIES, UK_FIELDS } from './i18n/uk-bodies.js';

const KEY_BY_TEXT = Object.fromEntries(Object.entries(UK_BODIES).map(([key, text]) => [text, key]));

// Словники перекладу за кодом мови. uk — вихідна (дефолти в коді), словника не має.
// ru відомий серверу, але словника ще немає (ru-2): відповіді й листи для ru поки українською.
const DICTS = { en: EN };

// Властивості мови: intl — код для дат і множини; quote — лапки в листах; currency — суфікс суми в листах.
// Мова без словника поводиться як uk (див. effectiveLang).
const UK_META = { intl: 'uk-UA', quote: ['«', '»'], currency: ' грн', money: null }; // i18n-keep: «грн» у листі uk вербатим
const LANG_META = {
    uk: UK_META,
    en: { intl: 'en-GB', quote: ['“', '”'], currency: ' UAH', money: ' UAH' },
    ru: { intl: 'ru-RU', quote: UK_META.quote, currency: UK_META.currency, money: null } // ru-2: власні лапки й валюта разом зі словником
};

export const SERVER_LANGS = Object.keys(LANG_META);

// Мова, за якою реально працює сервер: без словника — uk (український текст, дата й гроші як у uk).
function effectiveLang(lang) { return DICTS[lang] ? lang : 'uk'; }

// Мова зі SERVER_LANGS; регістр і пробіли ігноруються, будь-що інше (pl, довгі рядки) → ''.
export function normLang(value) {
    const text = String(value == null ? '' : value).trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(LANG_META, text) ? text : '';
}

// Лапки й суфікс суми в листах за мовою (для мови без словника — як uk).
export function quoteFor(lang, value) {
    const q = LANG_META[effectiveLang(lang)].quote;
    return q[0] + value + q[1];
}
export function currencySuffix(lang) { return LANG_META[effectiveLang(lang)].currency; }

function headerValue(req, name) {
    const headers = req && req.headers;
    if (!headers) return '';
    if (typeof headers.get === 'function') return headers.get(name) || '';
    const raw = headers[name] !== undefined ? headers[name] : headers[name.toLowerCase()];
    return Array.isArray(raw) ? raw[0] : raw;
}

// Пріоритет: 1) X-TC-Lang; 2) user_metadata.lang авторизованого користувача; 3) uk. Однаково для всіх планів.
export function requestLang(req, user) {
    const explicit = normLang(headerValue(req, 'x-tc-lang'));
    if (explicit) return explicit;
    const meta = user && (user.user_metadata || user.userMetadata);
    return normLang(meta && meta.lang) || 'uk';
}

export function interpolate(text, params) {
    return String(text).replace(/\{(\w+)\}/g, (all, name) => (params && params[name] != null ? String(params[name]) : all));
}

function pluralCategory(lang, n) {
    try { return new Intl.PluralRules(LANG_META[effectiveLang(lang)].intl).select(Number(n)); } catch { return 'other'; }
}

// serverT('en', 'srv.err.auth.required', 'Необхідна авторизація.', { name }) → переклад або український дефолт (uk і невідомий ключ).
export function serverT(lang, key, ukDefault, params) {
    const dict = DICTS[lang];
    if (dict) {
        const value = dict[key];
        if (typeof value === 'string') return interpolate(value, params);
    }
    return interpolate(ukDefault, params);
}

// forms: { one, few, many, other } (uk) — інша мова бере форми зі свого словника за Intl.PluralRules.
export function serverPlural(lang, key, n, ukForms, params) {
    const p = Object.assign({}, params, { n });
    const dict = DICTS[lang];
    if (dict) {
        const value = dict[key];
        if (value && typeof value === 'object') return interpolate(value[pluralCategory(lang, n)] || value.other || '', p);
    }
    const form = ukForms[pluralCategory('uk', n)] || ukForms.other;
    return interpolate(form, p);
}

// Текст помилки мовою запиту. Без i18n або для uk — message як є (вербатим).
export function localizeError(lang, error) {
    if (!error) return '';
    if (!DICTS[lang]) return error.message;
    if (error.i18n && error.i18n.key) return serverT(lang, error.i18n.key, error.message, error.i18n.params);
    // Помилка без явного ключа (напр. текст із lib/approvals.js): шукаємо ключ за точним українським текстом.
    const key = KEY_BY_TEXT[error.message];
    return key ? serverT(lang, key, error.message) : error.message;
}

// Дата в поясі Europe/Kyiv: за intl-кодом мови (uk-UA, en-GB, ...); мова без словника — як uk.
export function formatKyivDate(lang, iso) {
    const at = new Date(iso);
    if (!Number.isFinite(at.getTime())) return '';
    return new Intl.DateTimeFormat(LANG_META[effectiveLang(lang)].intl, { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', year: 'numeric' }).format(at);
}

// uk: «1 234 грн» (як formatUah); мова з money-суфіксом (en): «1234 UAH»; мова без словника — як uk.
export function formatMoney(lang, value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return '—';
    const suffix = LANG_META[effectiveLang(lang)].money;
    if (suffix) return String(Math.round(n)) + suffix;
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

// Тіло відповіді { code, error, fields?, errors? } мовою запиту (змінює текст лише мова зі словником; форма й коди незмінні).
export function localizeBody(lang, body) {
    if (!DICTS[lang] || !body || typeof body !== 'object' || Array.isArray(body)) return body;
    const out = Object.assign({}, body);
    if (typeof body.error === 'string') {
        if ((body.code === 'MISSING_FIELDS' || body.code === 'BAD_FACT') && Array.isArray(body.fields)) {
            const fields = body.fields.map((k) => (UK_FIELDS[k] ? serverT(lang, 'srv.field.' + k, UK_FIELDS[k]) : String(k))).join(', ');
            out.error = body.code === 'BAD_FACT' ? serverT(lang, 'srv.err.calc.fact_check', body.error, { fields }) : serverT(lang, 'srv.err.calc.fill_in', body.error, { fields });
        } else {
            out.error = localizeText(lang, body.error);
        }
    }
    if (body.errors && typeof body.errors === 'object') {
        out.errors = Object.fromEntries(Object.entries(body.errors).map(([k, v]) => [k, typeof v === 'string' ? localizeText(lang, v) : v]));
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
