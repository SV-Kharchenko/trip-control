// Переклад у модулях Контроль+: тонка обгортка над наявним рантаймом сайту (window.TcI18n, assets/i18n/i18n.js). Свого рантайму тут немає.
// Тексти: tr(ключ kpa.<область>.<елемент>, український текст, параметри); словник en — assets/i18n/en/kp.js. Без TcI18n (node-тести) — українською.
const interpolate = (text, params) => String(text).replace(/\{(\w+)\}/g, (all, name) => (params && params[name] != null ? String(params[name]) : all));
const runtime = () => globalThis.TcI18n || null;

export function tr(key, uk, params) {
    const rt = runtime();
    return rt ? rt.t(key, uk, params) : interpolate(uk, params);
}

// Множина: forms — українські { one, few, many, other }, у тексті {n} і параметри; en бере форми зі словника (TcI18n.plural).
export function trn(key, n, forms, params) {
    const rt = runtime();
    if (rt && rt.plural) return rt.plural(key, n, forms, params);
    const cat = new Intl.PluralRules('uk-UA').select(Number(n));
    return interpolate(forms[cat] || forms.other, { ...params, n });
}

// Українською завжди, незалежно від мови інтерфейсу: типове значення параметра tr у функціях, спільних для екрана й документа.
export const ukTr = (key, uk, params) => interpolate(uk, params);

export function locale() {
    const rt = runtime();
    return rt && rt.locale ? rt.locale() : 'uk-UA';
}

// Код мови інтерфейсу (uk | en | ru …) з intl-коду рантайму.
export function uiLang() {
    return String(locale()).slice(0, 2).toLowerCase();
}

// Правило формату за мовою: uk і ru — десяткова кома й дд.мм; en (та інші) — крапка й мм/дд.
const COMMA_LANGS = ['uk', 'ru'];
export function usesComma() {
    return COMMA_LANGS.includes(uiLang());
}

// Шлях головної сторінки сайту мовою інтерфейсу: uk — «/», en — «/en», ru — «/ru» (за localizedPath рантайму).
export function siteHomePath() {
    const rt = runtime();
    const lang = uiLang();
    return rt && rt.localizedPath ? rt.localizedPath('/', lang) : lang === 'uk' ? '/' : '/' + lang;
}

// Мова віджета Wialon (token-форма): мова інтерфейсу, якщо Wialon її має (uk | en | ru), інакше en.
export function wialonLang() {
    const lang = uiLang();
    return lang === 'uk' || lang === 'ru' ? lang : 'en';
}

// Десятковий знак на екрані: uk і ru — кома, en — крапка. Документи (tr === ukTr) — завжди кома.
export function uiDecimal(value, t = tr) {
    return String(value).replace('.', t === ukTr || usesComma() ? ',' : '.');
}

// Пара [значення, підпис] і словник із таких пар, де підпис обчислюється під час читання (мова може змінитися).
export const lazyPair = (value, text) => Object.defineProperty([value, ''], 1, { get: text, enumerable: true });
export function lazyMap(pairs) {
    const out = {};
    for (const pair of pairs) Object.defineProperty(out, pair[0], { get: () => pair[1], enumerable: true, configurable: true });
    return out;
}

export function fmtNum(value, options = { maximumFractionDigits: 1 }) {
    const n = Number(value);
    return value === null || value === undefined || value === '' || !Number.isFinite(n) ? '—' : new Intl.NumberFormat(locale(), options).format(n);
}

// Дата YYYY-MM-DD на екрані: uk — 03.11.2026, en — 03/11/2026. Лише інтерфейс: документи форматує lib/format.js (завжди uk).
export function fmtDay(value) {
    if (!value) return '—';
    const date = new Date(String(value).slice(0, 10) + 'T00:00:00Z');
    if (Number.isNaN(date.getTime())) return String(value);
    return new Intl.DateTimeFormat(locale(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(date);
}

export function onLangChange(fn) {
    const rt = runtime();
    if (rt && rt.onChange) rt.onChange(fn);
}

// Чекає словники стартової мови, щоб каркас не малювався українською перед англійською. Fail-open: не довше за timeoutMs.
export function whenLangReady(timeoutMs = 1500) {
    const rt = runtime();
    if (!rt || !rt.whenReady) return Promise.resolve();
    return new Promise((resolve) => {
        const timer = setTimeout(resolve, timeoutMs);
        rt.whenReady(() => { clearTimeout(timer); resolve(); });
    });
}

// Підписи постійних вузлів (меню, шапка, вікна): bind(el, paint) малює одразу й повторно після зміни мови.
export function createBinder() {
    const list = [];
    const bind = (el, paint) => { list.push([el, paint]); paint(el); return el; };
    bind.repaint = () => { for (const [el, paint] of list) paint(el); };
    bind.forget = (el) => { for (let i = list.length - 1; i >= 0; i -= 1) if (list[i][0] === el) list.splice(i, 1); };
    return bind;
}

// Атрибут title та aria-label одним текстом.
export const hint = (el, text) => { el.setAttribute('title', text); el.setAttribute('aria-label', text); };
