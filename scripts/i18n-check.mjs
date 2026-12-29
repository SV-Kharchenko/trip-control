// Перевірка локалізації публічного сайту (assets/i18n): ключі в розмітці й коді проти словників assets/i18n/<мова>/*.js.
//   node scripts/i18n-check.mjs                 — перевірка (exit 1 при помилках)
//   node scripts/i18n-check.mjs --template pl   — шаблон JSON для нової мови: ключ → український текст
// Що перевіряється: кожен ключ має переклад у кожній мові; у словниках немає невикористаних ключів; збігаються плейсхолдери {…};
// на місці всі plural-форми, потрібні мові (Intl.PluralRules); правила за мовою (langRules): латинські мови (en) — без кирилиці й ы э ъ ё,
// кириличні (ru) — кирилиця дозволена, українських літер і ї є ґ немає; мова береться з назви теки assets/i18n/<код>/;
// у data-i18n-html лише <b>, <i>, <br>, <a href>.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { checkServer, langRules } from './i18n-server-check.mjs';
import { KP_INTERNAL_MARKER, KP_LEGAL_MARKER, KP_SCOPE, KP_SRC } from './i18n-kp-scope.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const HTML_FILES = ['index.html', 'landing/kontrol-plus.html', 'landing/park-control.html', '404.html', 'offline.html'];
export const JS_FILES = ['assets/landing.js', 'assets/product-pages.js', 'assets/screens-viewer.js', 'assets/i18n/i18n.js', 'assets/cost-hints.js', 'assets/osm-geo.js', 'assets/calc-menu.js'];
// Ключі застосунку (неймспейс app): app.<область>.<елемент>, англійською, без транслітерації; довжина ≤ 56.
export const APP_KEY_FORMAT = /^app\.[a-z0-9_]+(\.[A-Za-z0-9_]+)+$/;
// Ключі Контроль+ (неймспейс kp, словник assets/i18n/<мова>/kp.js): kpa.<область>.<елемент> (префікс kp.* уже зайнятий лендингом /kontrol-plus у site.js).
export const KP_KEY_FORMAT = /^kpa(\.[a-z0-9_]+)+$/;
// Ключі, які можуть лишатися у словнику без використання в розмітці (реєстр ролей для наступних PR).
export const RESERVED = [/^roles\./, /^units\./];
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const RU = /[ыэъёЫЭЪЁ]/;
const PAGE_META = { title: 'title', description: 'meta[name="description"]', ogTitle: 'og:title|twitter:title', ogDescription: 'og:description|twitter:description', ogImageAlt: 'og:image:alt' };

const unescapeJs = (s) => s.replace(/\\(['\\])/g, '$1');
const decodeEntities = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, '\u00a0');
const norm = (s) => s.replace(/\s+/g, ' ').trim();
const placeholders = (s) => [...String(s).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

// ---- збір використань ----
export function collectUsage(root = ROOT) {
    const uses = []; // { key, def, kind, file }
    const pages = []; // { page, file, has }
    for (const file of HTML_FILES) {
        const src = readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n');
        const re = /<([a-zA-Z][\w-]*)\b([^>]*?\sdata-i18n(?:-html|-attr)?=[^>]*)>/g;
        let m;
        while ((m = re.exec(src))) {
            const tag = m[1], attrs = m[2], start = m.index + m[0].length;
            const get = (name) => { const a = new RegExp('\\s' + name + '="([^"]*)"').exec(attrs); return a ? a[1] : null; };
            const k = get('data-i18n'), kh = get('data-i18n-html'), ka = get('data-i18n-attr');
            const closeAt = src.indexOf('</' + tag + '>', start);
            const inner = closeAt >= 0 ? src.slice(start, closeAt) : '';
            if (k) uses.push({ key: k, def: norm(decodeEntities(inner.replace(/<[^>]+>/g, ''))), kind: 't', file });
            if (kh) uses.push({ key: kh, def: norm(decodeEntities(inner)), kind: 'h', file });
            if (ka) for (const part of ka.split(';')) {
                const i = part.indexOf(':');
                const name = part.slice(0, i).trim(), key = part.slice(i + 1).trim();
                const value = get(name);
                uses.push({ key, def: value == null ? '' : norm(decodeEntities(value)), kind: 'a', file });
            }
        }
        const marker = /<meta name="tc-i18n-page" content="([^"]+)">/.exec(src);
        if (marker) {
            const has = {
                title: /<title>/.test(src), description: /<meta name="description"/.test(src),
                ogTitle: /<meta (?:property="og:title"|name="twitter:title")/.test(src), ogDescription: /<meta (?:property="og:description"|name="twitter:description")/.test(src),
                ogImageAlt: /<meta property="og:image:alt"/.test(src)
            };
            pages.push({ page: marker[1], file, has });
        }
        scanCode(src, file, uses);
    }
    for (const file of JS_FILES) scanCode(readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n'), file, uses);
    for (const rel of KP_SCOPE['2a']) {
        const file = KP_SRC + '/' + rel;
        if (existsSync(join(root, file))) scanCode(readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n'), file, uses);
    }
    uses.push(...dynamicUses(root));
    for (const p of pages) {
        if (p.page === 'legal') continue;
        for (const field of Object.keys(PAGE_META)) if (p.has[field]) uses.push({ key: 'meta.' + p.page + '.' + field, def: null, kind: 'meta', file: p.file });
    }
    return { uses, pages };
}
// Ключі, які код збирає з ідентифікатора: lp.req.<id> (REQUIRED у assets/landing.js) і lp.hint.<ключ> (assets/cost-hints.js).
function dynamicUses(root) {
    const out = [];
    const landing = readFileSync(join(root, 'assets/landing.js'), 'utf8');
    const block = /var REQUIRED = (\[[\s\S]*?\]\]);/.exec(landing);
    if (block) for (const m of block[1].matchAll(/\['([\w-]+)', '([^']+)'\]/g)) out.push({ key: 'lp.req.' + m[1], def: m[2], kind: 'js', file: 'assets/landing.js' });
    const sandbox = { window: {}, document: { addEventListener() {} } };
    vm.runInNewContext(readFileSync(join(root, 'assets/cost-hints.js'), 'utf8'), sandbox);
    const hints = sandbox.window.TcCostHints;
    if (hints) {
        out.push({ key: 'lp.hint.intro', def: hints.intro, kind: 'js', file: 'assets/cost-hints.js' });
        for (const [k, v] of Object.entries(hints.fields)) out.push({ key: 'lp.hint.' + k, def: v, kind: 'js', file: 'assets/cost-hints.js' });
    }
    // Підписи секцій меню «Розрахунку рейсу»: app.calcmenu.<секція>.<name|short|sub> (assets/calc-menu.js, TCCalcMenu.sectionMeta).
    const menuSandbox = { window: {}, document: {}, console };
    menuSandbox.globalThis = menuSandbox.window;
    vm.runInNewContext(readFileSync(join(root, 'assets/calc-menu.js'), 'utf8'), menuSandbox);
    const menu = menuSandbox.window.TCCalcMenu;
    if (menu) for (const key of menu.keys()) {
        const meta = menu.sectionMeta(key);
        for (const field of ['name', 'short', 'sub']) out.push({ key: 'app.calcmenu.' + key + '.' + field, def: meta[field], kind: 'js', file: 'assets/calc-menu.js' });
    }
    return out;
}
function scanCode(src, file, uses) {
    const str = "'((?:[^'\\\\\\n]|\\\\.)*)'";
    // у рантаймі функція зветься t(), у calc-menu.js і модулях Контроль+ — tr()
    const own = file.endsWith('i18n/i18n.js') && !file.startsWith(KP_SRC) ? '|(?<![.\\w])t' : file.endsWith('calc-menu.js') || file.startsWith(KP_SRC) ? '|(?<![.\\w])tr' : '';
    const tRe = new RegExp('(?:TcI18n\\.t|TcI18n\\.ref|\\bT|\\bdemoHintT' + own + ')\\(\\s*' + str + '\\s*,\\s*' + str, 'g');
    let m;
    while ((m = tRe.exec(src))) uses.push({ key: unescapeJs(m[1]), def: unescapeJs(m[2]), kind: 'js', file });
    // bind(el, key, def) і bindAttr(el, 'атрибут', key, def): вузол, створений JS, який рантайм перекладає за data-i18n* (перемальовування при зміні мови)
    const bRe = new RegExp('TcI18n\\.bind\\(\\s*[^,()]+(?:\\([^()]*\\))?\\s*,\\s*' + str + '\\s*,\\s*' + str, 'g');
    while ((m = bRe.exec(src))) uses.push({ key: unescapeJs(m[1]), def: unescapeJs(m[2]), kind: 'js', file });
    const aRe = new RegExp('TcI18n\\.bindAttr\\(\\s*[^,()]+(?:\\([^()]*\\))?\\s*,\\s*\'[\\w-]+\'\\s*,\\s*' + str + '\\s*,\\s*' + str, 'g');
    while ((m = aRe.exec(src))) uses.push({ key: unescapeJs(m[1]), def: unescapeJs(m[2]), kind: 'js', file });
    // tHtml: словниковий текст довірений і проходить whitelist (b, i, br, a[href]) у рантаймі, тому тут дозволені ці теги (kind 'h')
    const hRe = new RegExp('TcI18n\\.tHtml\\(\\s*' + str + '\\s*,\\s*' + str, 'g');
    while ((m = hRe.exec(src))) uses.push({ key: unescapeJs(m[1]), def: unescapeJs(m[2]), kind: 'h', file });
    const strNC = "'(?:[^'\\\\\\n]|\\\\.)*'";
    const pRe = new RegExp('TcI18n\\.plural\\(\\s*' + str + '\\s*,[^,]+,\\s*(\\{[^}]*\\}|' + strNC + ')', 'g');
    while ((m = pRe.exec(src))) uses.push({ key: unescapeJs(m[1]), def: m[2], kind: 'plural', file });
    if (!file.startsWith(KP_SRC)) return;
    // trn() — множина в модулях Контроль+ (lib/i18n.js)
    const nRe = new RegExp('(?<![.\\w])trn\\(\\s*' + str + '\\s*,[^,{]+,\\s*(\\{)', 'g');
    while ((m = nRe.exec(src))) uses.push({ key: unescapeJs(m[1]), def: m[2], kind: 'plural', file });
}

// Частково готові мови: теки словників є, але мови ще немає в LANGS (assets/i18n/i18n.js), тож окремі простори імен ще не обов'язкові.
// Зараз таких мов немає: ru стала повною в ru-3a (є ru/site.js і рядок у LANGS). Механізм лишається для наступних мов (pl тощо).
// Решта просторів (common, kp, app) перевіряється повністю; відсутній файл із `pending` — не помилка.
// Для мов із LANGS (uk, en) перевірка не послаблюється: запис у PARTIAL_LANGS для такої мови — помилка.
// tests/i18n-ru-partial.test.mjs фіксує це правило.
export const PARTIAL_LANGS = {};
// Коди мов із LANGS рантайму (assets/i18n/i18n.js).
export function liveLangCodes(root = ROOT) {
    const src = readFileSync(join(root, 'assets/i18n/i18n.js'), 'utf8');
    const block = /var LANGS = \[([\s\S]*?)\];/.exec(src);
    return block ? [...block[1].matchAll(/code: '([a-z]{2})'/g)].map((m) => m[1]) : [];
}
// Простір імен кожного ключа за назвою файла: { code: { key: ns } }.
export function dictionaryNamespaces(root = ROOT) {
    const base = join(root, 'assets/i18n');
    const out = {};
    for (const code of readdirSync(base)) {
        const dir = join(base, code);
        if (!statSync(dir).isDirectory()) continue;
        out[code] = {};
        for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
            const ns = f.replace(/\.js$/, '');
            vm.runInNewContext(readFileSync(join(dir, f), 'utf8'), { TcI18n: { register: (l, n, d) => { for (const k of Object.keys(d)) out[code][k] = ns; } } });
        }
    }
    return out;
}
export function loadDictionaries(root = ROOT) {
    const base = join(root, 'assets/i18n');
    const langs = {};
    for (const code of readdirSync(base)) {
        const dir = join(base, code);
        if (!statSync(dir).isDirectory()) continue;
        const dict = {};
        for (const f of readdirSync(dir).filter((x) => x.endsWith('.js'))) {
            const ns = f.replace(/\.js$/, '');
            const sandbox = { TcI18n: { register: (lang, nsName, d) => { if (lang !== code || nsName !== ns) throw new Error(f + ': register(' + lang + ', ' + nsName + ') не збігається з розташуванням файла'); for (const k of Object.keys(d)) { if (k in dict) throw new Error('дубль ключа ' + k + ' у ' + code); dict[k] = d[k]; } } } };
            vm.runInNewContext(readFileSync(join(dir, f), 'utf8'), sandbox);
        }
        langs[code] = dict;
    }
    return langs;
}
export function pluralCategories(code, intlTag) { // intlTag — для сумісності; мова визначається за кодом теки
    try { return new Intl.PluralRules(intlTag || code).resolvedOptions().pluralCategories; } catch { return ['one', 'other']; }
}

// ---- храповик Контроль+ (scripts/i18n-kp-scope.mjs) ----
// Рядки коду без коментарів (з урахуванням лапок): { no, raw, code }.
function codeLines(src) {
    let block = false;
    return src.replace(/\r\n/g, '\n').split('\n').map((raw, i) => {
        let code = '', quote = null;
        for (let j = 0; j < raw.length; j++) {
            const c = raw[j], n = raw[j + 1];
            if (block) { if (c === '*' && n === '/') { block = false; j++; } continue; }
            if (quote) { code += c; if (c === '\\') { code += n || ''; j++; } else if (c === quote) quote = null; continue; }
            if (c === '/' && n === '/') break;
            if (c === '/' && n === '*') { block = true; j++; continue; }
            if (c === "'" || c === '"' || c === '`') quote = c;
            code += c;
        }
        return { no: i + 1, raw, code };
    });
}
// Українські рядки модуля поза tr('ключ', '…') і без // i18n-keep: <причина> (у тому ж рядку).
export function unmanagedLines(src) {
    const managed = /(?<![.\w])tr\(\s*'(?:[^'\\\n]|\\.)*'\s*,\s*'(?:[^'\\\n]|\\.)*'/g;
    const plural = /(?<![.\w])trn\(\s*'(?:[^'\\\n]|\\.)*'\s*,[^,{]+,\s*\{(?:\s*\w+:\s*'(?:[^'\\\n]|\\.)*'\s*,?)+\s*\}/g;
    return codeLines(src).filter((l) => !/\/\/ i18n-keep: \S{3}/.test(l.raw) && CYR.test(l.code.replace(managed, 'tr(').replace(plural, 'trn('))).map((l) => l.no + ': ' + l.raw.trim().slice(0, 140));
}
const listJs = (dir, base = dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listJs(join(dir, e.name), base)
    : e.name.endsWith('.js') ? [join(dir, e.name).slice(base.length + 1).replace(/\\/g, '/')] : []));
export function checkKp(root = ROOT) {
    const errors = [];
    const dir = join(root, KP_SRC);
    if (!existsSync(dir)) return errors;
    const listed = Object.values(KP_SCOPE).flat();
    const files = listJs(dir);
    for (const rel of files) if (listed.filter((x) => x === rel).length !== 1) errors.push('[kp] ' + rel + ': модуль має бути рівно в одному списку scripts/i18n-kp-scope.mjs');
    for (const rel of listed) if (!files.includes(rel)) errors.push('[kp] ' + rel + ': у scripts/i18n-kp-scope.mjs є, а файла немає');
    for (const rel of KP_SCOPE['2a']) {
        if (!files.includes(rel)) continue;
        for (const line of unmanagedLines(readFileSync(join(dir, rel), 'utf8'))) errors.push('[kp] ' + rel + ':' + line + ' — український рядок без tr() / i18n-keep');
    }
    for (const [list, marker, what] of [['legal', KP_LEGAL_MARKER, 'юридичний документ'], ['internal', KP_INTERNAL_MARKER, 'внутрішній інструмент']]) {
        for (const rel of KP_SCOPE[list]) {
            if (!files.includes(rel)) continue;
            const src = readFileSync(join(dir, rel), 'utf8').replace(/\r\n/g, '\n');
            if (!src.startsWith(marker + '\n')) errors.push('[kp] ' + rel + ': ' + what + ' без маркера «' + marker + '» у першому рядку');
            if (/i18n\.js'|(?<![.\w])tr\(|TcI18n/.test(src)) errors.push('[kp] ' + rel + ': ' + what + ' не перекладається (tr / TcI18n заборонені)');
        }
    }
    return errors;
}

export function check(root = ROOT) {
    const errors = checkKp(root);
    const { uses } = collectUsage(root);
    const dicts = loadDictionaries(root);
    const byKey = new Map();
    for (const u of uses) {
        if (!byKey.has(u.key)) byKey.set(u.key, []);
        byKey.get(u.key).push(u);
    }
    // один ключ — один український текст
    for (const [key, list] of byKey) {
        const defs = [...new Set(list.filter((u) => u.def != null && u.kind !== 'plural').map((u) => u.def))];
        if (defs.length > 1) errors.push('ключ «' + key + '» має різні українські тексти: ' + defs.map((d) => JSON.stringify(d.slice(0, 50))).join(' / '));
        for (const u of list) if (u.def && RU.test(u.def)) errors.push('російська літера в українському тексті ключа «' + key + '» (' + u.file + ')');
    }
    for (const key of byKey.keys()) if (key.startsWith('app.') && (!APP_KEY_FORMAT.test(key) || key.length > 56)) errors.push('ключ «' + key + '» не відповідає формату app.<область>.<елемент> (≤ 56 символів)');
    for (const key of byKey.keys()) if (byKey.get(key).some((u) => u.file.startsWith(KP_SRC)) && !/^roles\./.test(key) && !KP_KEY_FORMAT.test(key)) errors.push('ключ «' + key + '» не відповідає формату kpa.<область>.<елемент>');
    const live = liveLangCodes(root), nsOf = dictionaryNamespaces(root);
    for (const code of Object.keys(PARTIAL_LANGS)) if (live.includes(code)) errors.push('[' + code + '] мова вже в LANGS, а в PARTIAL_LANGS (scripts/i18n-check.mjs) ще значиться частково готовою — приберіть запис: мова стає повністю обов’язковою');
    for (const [code, dict] of Object.entries(dicts)) {
        const pending = !live.includes(code) && PARTIAL_LANGS[code] ? PARTIAL_LANGS[code].pending : [];
        const isPending = (key) => pending.length > 0 && pending.includes((nsOf.en || {})[key]);
        for (const key of Object.keys(dict)) if (key.startsWith('app.') && (!APP_KEY_FORMAT.test(key) || key.length > 56)) errors.push('[' + code + '] ключ «' + key + '» не відповідає формату app.<область>.<елемент> (≤ 56 символів)');
        const rules = langRules(code);
        for (const key of byKey.keys()) if (!(key in dict) && !isPending(key)) errors.push('[' + code + '] немає перекладу для «' + key + '» (' + byKey.get(key)[0].file + ')');
        for (const [key, value] of Object.entries(dict)) {
            const used = byKey.has(key);
            if (!used && !RESERVED.some((r) => r.test(key))) errors.push('[' + code + '] невикористаний ключ «' + key + '»');
            const forms = typeof value === 'object' && value ? Object.entries(value) : [['', value]];
            if (typeof value === 'object' && value) {
                for (const cat of pluralCategories(code)) if (!(cat in value)) errors.push('[' + code + '] «' + key + '»: немає plural-форми ' + cat);
            }
            for (const [, text] of forms) {
                if (typeof text !== 'string') { errors.push('[' + code + '] «' + key + '»: значення не рядок'); continue; }
                for (const [re, what] of rules.forbidden) if (re.test(text)) errors.push('[' + code + '] «' + key + '»: ' + what + ': ' + text.slice(0, 50));
            }
            const list = byKey.get(key) || [];
            const withDef = list.find((u) => u.def != null && u.kind !== 'plural');
            if (withDef && typeof value === 'string') {
                const want = placeholders(withDef.def), got = placeholders(value);
                if (want !== got) errors.push('[' + code + '] «' + key + '»: плейсхолдери {' + want + '} ≠ {' + got + '}');
            }
            if (list.some((u) => u.kind === 'h') && typeof value === 'string') {
                const tags = [...value.matchAll(/<\/?([a-zA-Z][\w-]*)/g)].map((x) => x[1].toLowerCase());
                for (const tag of tags) if (!['b', 'i', 'br', 'a'].includes(tag)) errors.push('[' + code + '] «' + key + '»: тег <' + tag + '> не з whitelist (b, i, br, a)');
            }
            if (list.every((u) => u.kind === 'a' || u.kind === 't' || u.kind === 'js') && typeof value === 'string' && /<[a-z]/i.test(value)) errors.push('[' + code + '] «' + key + '»: html у текстовому ключі');
        }
    }
    return { errors, keys: byKey, dicts, uses };
}

export function template(code, root = ROOT) {
    const { keys } = check(root);
    const out = {};
    for (const [key, list] of keys) {
        const u = list.find((x) => x.def != null);
        out[key] = u ? (u.kind === 'plural' && u.def.startsWith('{') ? '(plural: {one, few, many, other})' : u.def) : '';
    }
    return out;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const i = process.argv.indexOf('--template');
    if (i >= 0) {
        const code = process.argv[i + 1];
        if (!code) { console.error('usage: i18n-check.mjs --template <код>'); process.exit(2); }
        console.log(JSON.stringify(template(code), null, 2));
    } else {
        const { errors, keys, dicts } = check();
        const server = await checkServer(ROOT);
        errors.push(...server.errors);
        if (errors.length) {
            console.error(errors.join('\n'));
            console.error('\ni18n:check — помилок: ' + errors.length);
            process.exit(1);
        }
        console.log('i18n:check OK — ключів: ' + (keys.size + server.count) + ' (серверних ' + server.count + '), мов: ' + Object.keys(dicts).join(', '));
    }
}
