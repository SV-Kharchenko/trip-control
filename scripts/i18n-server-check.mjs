// Серверний режим i18n:check: ключі srv.* у api/** і lib/** проти словників lib/i18n/<код>.js (усі мови, що там є; uk-bodies.js — українські тексти, не мова).
// Перевіряє: кожен ключ з коду є в словнику й навпаки (без сиріт); формат і довжина ключа (≤ 56); HTML у значеннях заборонений;
// правила за мовою (langRules): латинські мови — без кирилиці й ы э ъ ё, кириличні (ru) — кирилиця можлива, українських літер і ї є ґ немає;
// plural-форми повні за Intl.PluralRules мови; набори {параметрів} збігаються з params у коді (де вони там задані); дефолт у serverT не порожній.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const RU = /[ыэъёЫЭЪЁ]/;
const UK_ONLY = /[іїєґІЇЄҐ]/;
// Бренд «Агроконтроль» не перекладається: в en це єдиний дозволений кириличний токен (вирізається точно, решта кирилиці заборонена).
export const BRAND_UK = 'Агроконтроль';
const CYR_NO_BRAND = { test: (t) => CYR.test(String(t).split(BRAND_UK).join('')) };
// Мови перекладу, що пишуться кирилицею (дозволена кирилиця, заборонені українські літери). Решта — латиниця.
export const CYRILLIC_LANGS = ['ru'];
// Правила тексту перекладу за мовою: { cyrillic, forbidden: [[regex, пояснення]] } — спільні для сайту, Контроль+ і сервера.
export function langRules(code) {
    return CYRILLIC_LANGS.includes(code)
        ? { cyrillic: true, forbidden: [[UK_ONLY, 'українська літера (і ї є ґ) у перекладі']] }
        : { cyrillic: false, forbidden: [[CYR_NO_BRAND, 'кирилиця в перекладі'], [RU, 'російська літера']] };
}
// Форми множини мови за Intl.PluralRules (en: one, other; ru: one, few, many, other).
export function pluralForms(code) {
    try { return new Intl.PluralRules(code).resolvedOptions().pluralCategories; } catch { return ['one', 'other']; }
}
const KEY_FORMAT = /^srv\.(?:err|mail|field)\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/;
// Параметричні відповіді, що перекладаються за патерном (lib/i18n-server.js PARAMETRIC) або будуються з fields.
const FIXED_PARAMS = { 'srv.err.poi.too_many_points': ['max'], 'srv.err.calc.demo_limit': ['limit'], 'srv.err.calc.fill_in': ['fields'], 'srv.err.calc.fact_check': ['fields'] };

function walk(root, dir, out = []) {
    for (const name of readdirSync(join(root, dir))) {
        const rel = dir + '/' + name;
        if (statSync(join(root, rel)).isDirectory()) walk(root, rel, out);
        else if (name.endsWith('.js')) out.push(rel);
    }
    return out;
}
const placeholders = (text) => [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const texts = (value) => (typeof value === 'string' ? [value] : Object.values(value || {}));

export async function checkServer(root) {
    const errors = [];
    const dir = join(root, 'lib/i18n');
    const dicts = {};
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.js') && n !== 'uk-bodies.js').sort()) dicts[name.replace(/\.js$/, '')] = (await import(pathToFileURL(join(dir, name)).href)).default;
    const bodies = await import(pathToFileURL(join(root, 'lib/i18n/uk-bodies.js')).href);
    const used = new Map(); // key → { params: [..] | null }
    const note = (key, params) => { if (!used.has(key)) used.set(key, { params }); };
    for (const file of [...walk(root, 'api'), ...walk(root, 'lib')]) {
        if (file.startsWith('lib/i18n/')) continue;
        const src = readFileSync(join(root, file), 'utf8');
        for (const m of src.matchAll(/\{ key: '(srv\.[A-Za-z0-9_.]+)'(?:, params: \{([^}]*)\})? \}/g)) {
            note(m[1], m[2] ? m[2].split(',').map((p) => p.trim().split(':')[0].trim()).filter(Boolean).sort().join(',') : '');
        }
        for (const m of src.matchAll(/'(srv\.(?:err|mail|field)\.[A-Za-z0-9_.]+)'/g)) note(m[1], null);
        for (const m of src.matchAll(/serverT\([^,()]+,\s*'(srv\.[A-Za-z0-9_.]+)',\s*(['"`])((?:[^\\]|\\.)*?)\2/g)) {
            note(m[1], null);
            if (!m[3].trim()) errors.push(file + ': порожній український дефолт для ' + m[1]);
        }
        for (const m of src.matchAll(/serverT\([^,()]+,\s*'(srv\.[A-Za-z0-9_.]+)',\s*(?:''|""|``)/g)) errors.push(file + ': порожній український дефолт для ' + m[1]);
    }
    for (const key of Object.keys(bodies.UK_BODIES)) note(key, null);
    for (const key of Object.keys(bodies.UK_FIELDS)) note('srv.field.' + key, null);
    for (const key of used.keys()) {
        if (!KEY_FORMAT.test(key)) errors.push('[srv] «' + key + '»: некоректний формат ключа');
        if (key.length > 56) errors.push('[srv] «' + key + '»: довжина ' + key.length + ' > 56');
    }
    for (const [code, dict] of Object.entries(dicts)) {
        const tag = '[srv/' + code + ']';
        const rules = langRules(code);
        const forms = pluralForms(code);
        for (const [key, entry] of used) {
            if (!(key in dict)) { errors.push(tag + ' «' + key + '»: немає перекладу'); continue; }
            const value = dict[key];
            if (entry.params !== null && entry.params !== undefined && typeof value === 'string' && entry.params !== placeholders(value)) {
                errors.push(tag + ' «' + key + '»: плейсхолдери {' + placeholders(value) + '} ≠ params {' + entry.params + '}');
            }
            if (FIXED_PARAMS[key] && placeholders(texts(value)[0]) !== FIXED_PARAMS[key].slice().sort().join(',')) errors.push(tag + ' «' + key + '»: очікувані плейсхолдери {' + FIXED_PARAMS[key] + '}');
        }
        for (const [key, value] of Object.entries(dict)) {
            if (!used.has(key)) errors.push(tag + ' «' + key + '»: ключ не використано в коді (сирота)');
            if (value && typeof value === 'object') {
                for (const form of forms) if (typeof value[form] !== 'string' || !value[form]) errors.push(tag + ' «' + key + '»: немає plural-форми ' + form);
            } else if (typeof value !== 'string' || !value.trim()) errors.push(tag + ' «' + key + '»: порожнє значення');
            for (const t of texts(value)) {
                for (const [re, what] of rules.forbidden) if (re.test(t)) errors.push(tag + ' «' + key + '»: ' + what);
                if (/<\/?[a-z][^>]*>/i.test(t)) errors.push(tag + ' «' + key + '»: HTML у словнику листів і помилок заборонений (HTML збирає код)');
            }
        }
    }
    return { errors, count: used.size };
}
