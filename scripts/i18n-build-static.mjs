// Статичні версії публічних сторінок для кожної мови перекладу: <код>/index.html, <код>/kontrol-plus.html, <код>/park-control.html.
//   node scripts/i18n-build-static.mjs                  — перегенерувати для всіх мов, для яких є тека assets/i18n/<код>/ (зараз en)
//   node scripts/i18n-build-static.mjs --lang ru        — лише одна мова (потрібні словники й рядок у LANGS рантайму)
//   node scripts/i18n-build-static.mjs --check          — нічого не писати; exit 1, якщо закомічені файли відстали від джерел
// npm run i18n:build-en (scripts/i18n-build-en.mjs) — обгортка для --lang en.
// Джерела: українські сторінки + словники assets/i18n/<код>/*.js + сам рантайм assets/i18n/i18n.js (переклад, санітизація, версія, og:locale).
// Документ не пересеріалізовується: jsdom дає лише позиції у вихідному тексті, а міняються тільки ці відрізки.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ORIGIN = 'https://trip-control.com';
const SOURCES = [
    { page: 'index', src: 'index.html', file: 'index.html', path: '/' },
    { page: 'kontrol-plus', src: 'landing/kontrol-plus.html', file: 'kontrol-plus.html', path: '/kontrol-plus' },
    { page: 'park-control', src: 'landing/park-control.html', file: 'park-control.html', path: '/park-control' }
];
// Сторінки однієї мови: out = <код>/<файл>.
export const pagesFor = (lang) => SOURCES.map((p) => ({ page: p.page, src: p.src, out: lang + '/' + p.file, path: p.path, lang }));
export const PAGES = pagesFor('en');
// Мови, для яких є тека словників (uk — вихідна, словників не має).
export function dictLangs(root = ROOT) {
    const dir = join(root, 'assets', 'i18n');
    if (!existsSync(dir)) return [];
    // Мова з текою, але без рядка в LANGS (частково готова, напр. ru до ru-3) статичних сторінок не отримує.
    const block = /var LANGS = \[([\s\S]*?)\];/.exec(readFileSync(join(dir, 'i18n.js'), 'utf8'));
    const live = block ? [...block[1].matchAll(/code: '([a-z]{2})'/g)].map((m) => m[1]) : [];
    return readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'uk' && live.includes(d.name)).map((d) => d.name).sort();
}
// Позначка в шапці згенерованого файлу: для en лишається історичний текст (файли en/*.html не змінюються побайтово).
const generatedBy = (lang) => lang === 'en' ? 'scripts/i18n-build-en.mjs' : 'scripts/i18n-build-static.mjs';
const regenCommand = (lang) => lang === 'en' ? 'npm run i18n:build-en' : 'npm run i18n:build-static -- --lang ' + lang;
// [селектор, атрибут (null — вміст елемента), поле ключа meta.<сторінка>.*] — той самий набір, що META_FIELDS у рантаймі.
const META_FIELDS = [
    ['title', null, 'title'], ['meta[name="description"]', 'content', 'description'],
    ['meta[property="og:title"]', 'content', 'ogTitle'], ['meta[property="og:description"]', 'content', 'ogDescription'],
    ['meta[name="twitter:title"]', 'content', 'ogTitle'], ['meta[name="twitter:description"]', 'content', 'ogDescription'],
    ['meta[property="og:image:alt"]', 'content', 'ogImageAlt']
];

// Тексти публічної частини index.html без data-i18n: їх малює JS (assets/landing.js, форма входу), але роботи й користувачі без JS
// бачать вихідний HTML. data-i18n тут не підходить (рантайм перетирав би стан, яким керує JS), тому id → [ключ, український текст, параметри].
// Український текст звіряється з джерелом: якщо його змінили, генерація падає, а не підставляє застарілий переклад.
export const ID_TEXTS = {
    index: {
        'lp-plan-unit': ['lp.plan.month_unit', 'грн / міс'],
        't-step-title': ['lp.step.route', 'Маршрут'],
        't-step-kicker': ['lp.step.kicker', 'Крок 1 з 5', { n: 1, total: 5 }],
        't-fx-note': ['lp.fx.uah', 'Розцінка, простій, зворотний вантаж і супутні витрати. Решта витрат компанії лишається в гривні.'],
        't-rate-unit': ['units.uah_t', 'грн/т'],
        't-rt-unit': ['units.uah_t', 'грн/т'],
        't-idle-unit': ['units.uah_day', 'грн/доба'],
        't-u-toll': ['units.uah', 'грн'],
        't-u-border': ['units.uah', 'грн'],
        't-u-broker': ['units.uah', 'грн'],
        't-u-green': ['units.uah', 'грн'],
        't-u-ferry': ['units.uah', 'грн'],
        'auth-invite-kicker': ['invite.kicker', 'Запрошення в команду'],
        'auth-login-btn': ['auth.login.submit', 'Увійти']
    }
};

const read = (root, path) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Рантайм без DOM: ті самі t / tHtml / localizedPath, що працюють у браузері.
function loadRuntime(root, lang) {
    const window = { setTimeout: () => 0, clearTimeout() {} };
    const context = vm.createContext({ window, Intl, Date, console: { warn() {} } });
    vm.runInContext(read(root, 'assets/i18n/i18n.js'), context);
    const api = window.TcI18n;
    const dict = {};
    for (const ns of api.NAMESPACES) {
        vm.runInNewContext(read(root, 'assets/i18n/' + lang + '/' + ns + '.js'), { TcI18n: { register: (lang, name, d) => { api.register(lang, name, d); Object.assign(dict, d); } } });
    }
    const meta = api.LANGS.find((l) => l.code === lang);
    if (!meta) throw new Error('Мови «' + lang + '» немає в LANGS (assets/i18n/i18n.js): додай рядок і словники, потім генеруй');
    api.setLang(lang); // словники вже зареєстровані, тож без завантаження
    return { api, dict, lang, og: meta.og || meta.intl.replace('-', '_') };
}

// Усі елементи документа разом із вмістом <template>.
function allElements(node, out = []) {
    for (const el of node.querySelectorAll('*')) {
        out.push(el);
        if (el.tagName === 'TEMPLATE') allElements(el.content, out);
    }
    return out;
}

export function buildPage(spec, root = ROOT, runtime = loadRuntime(root, spec.lang)) {
    const { api, dict, lang: LANG, og } = runtime;
    const source = read(root, spec.src);
    const dom = new JSDOM(source, { includeNodeLocations: true });
    const doc = dom.window.document;
    const edits = []; // { start, end, text }
    const missing = new Set();
    const put = (start, end, text) => edits.push({ start, end, text });
    const loc = (el) => {
        const l = dom.nodeLocation(el);
        if (!l || !l.startTag) throw new Error(spec.src + ': немає позиції для <' + el.tagName.toLowerCase() + '>');
        return l;
    };
    const has = (key) => { if (key in dict) return true; missing.add(key); return false; };
    const setAttr = (el, name, value) => {
        const l = loc(el).startTag.attrs || loc(el).attrs;
        const at = l && l[name.toLowerCase()];
        if (!at) throw new Error(spec.src + ': <' + el.tagName.toLowerCase() + '> без атрибута ' + name);
        put(at.startOffset, at.endOffset, name + '="' + escAttr(value) + '"');
    };
    const setContent = (el, html) => {
        const l = loc(el);
        if (!l.endTag) throw new Error(spec.src + ': <' + el.tagName.toLowerCase() + '> без закривального тега');
        put(l.startTag.endOffset, l.endTag.startOffset, html);
    };

    for (const el of allElements(doc)) {
        const keyText = el.getAttribute('data-i18n');
        const keyHtml = el.getAttribute('data-i18n-html');
        const attrSpec = el.getAttribute('data-i18n-attr');
        if (keyText && has(keyText)) setContent(el, escText(api.t(keyText, el.textContent)));
        if (keyHtml && has(keyHtml)) setContent(el, api.tHtml(keyHtml, el.innerHTML));
        for (const part of String(attrSpec || '').split(';')) {
            const i = part.indexOf(':');
            if (i <= 0) continue;
            const name = part.slice(0, i).trim(), key = part.slice(i + 1).trim();
            if (el.hasAttribute(name) && has(key)) setAttr(el, name, api.t(key, el.getAttribute(name)));
        }
        // Внутрішні посилання на публічні сторінки → /<код>/… (як applyLinks у рантаймі).
        if (el.tagName === 'A') {
            const href = el.getAttribute('href');
            const path = String(href || '').split('#')[0], tail = String(href || '').slice(path.length);
            if (path.startsWith('/') && api.isPublicPath(path) && api.stripLangPath(path) === path) setAttr(el, 'href', api.localizedPath(path, LANG) + tail);
        }
    }

    for (const [id, [key, uk, params]] of Object.entries(ID_TEXTS[spec.page] || {})) {
        const el = doc.getElementById(id);
        if (!el || el.textContent !== uk) throw new Error(spec.src + ': #' + id + ' немає або його текст не «' + uk + '»: онови ID_TEXTS');
        if (has(key)) setContent(el, escText(api.t(key, uk, params)));
    }

    // <head>
    setAttr(doc.documentElement, 'lang', LANG);
    for (const [selector, attr, field] of META_FIELDS) {
        const el = doc.querySelector(selector);
        if (!el) continue;
        const key = 'meta.' + spec.page + '.' + field;
        if (!has(key)) continue;
        if (attr) setAttr(el, attr, dict[key]); else setContent(el, escText(dict[key]));
    }
    const url = ORIGIN + api.localizedPath(spec.path, LANG);
    setAttr(doc.querySelector('link[rel="canonical"]'), 'href', url);
    setAttr(doc.querySelector('meta[property="og:url"]'), 'content', url);
    setAttr(doc.querySelector('meta[property="og:locale"]'), 'content', og);

    // Маркер статичної сторінки одразу після tc-i18n-page.
    const marker = loc(doc.querySelector('meta[name="tc-i18n-page"]'));
    put(marker.endOffset, marker.endOffset, '\n' + indentAt(source, marker.startOffset) + '<meta name="tc-i18n-static" content="' + LANG + '">');

    // Inline-скрипт i18n-loading не потрібен: текст уже перекладений, ховати нічого.
    const scripts = [...doc.querySelectorAll('head script')];
    const hider = scripts.filter((s) => !s.src && s.textContent.includes('i18n-loading'));
    if (hider.length !== 1) throw new Error(spec.src + ': очікувався рівно один inline-скрипт i18n-loading');
    const hl = loc(hider[0]);
    const lineStart = source.lastIndexOf('\n', hl.startOffset) + 1;
    put(lineStart, hl.endOffset + 1, '');

    // Словники синхронно після рантайму: тексти, які малює JS, перекладені з першого кадру.
    const runtimeTag = scripts.find((s) => /^\/assets\/i18n\/i18n\.js\?v=/.test(s.getAttribute('src') || ''));
    if (!runtimeTag) throw new Error(spec.src + ': немає <script> i18n.js');
    const rl = loc(runtimeTag);
    const pad = indentAt(source, rl.startOffset);
    put(rl.endOffset, rl.endOffset, api.NAMESPACES.map((ns) => '\n' + pad + '<script src="/assets/i18n/' + LANG + '/' + ns + '.js?v=' + api.version + '"></script>').join(''));

    const doctype = /^<!DOCTYPE html>\n/i.exec(source);
    if (!doctype) throw new Error(spec.src + ': немає doctype');
    put(doctype[0].length, doctype[0].length, '<!-- Згенеровано ' + generatedBy(LANG) + ' з ' + spec.src + '. Не редагувати вручну: ' + regenCommand(LANG) + ' -->\n');

    if (missing.size) throw new Error(spec.src + ': немає перекладу ' + LANG + ' для ключів:\n  ' + [...missing].sort().join('\n  '));
    return splice(source, edits, spec.src);
}

function indentAt(source, offset) {
    const line = source.slice(source.lastIndexOf('\n', offset) + 1, offset);
    return /^\s*$/.test(line) ? line : '';
}

function splice(source, edits, file) {
    edits.sort((a, b) => a.start - b.start || a.end - b.end);
    let out = '', last = 0;
    for (const e of edits) {
        // Перетин означає вкладені переклади (data-i18n усередині data-i18n-html тощо): мовчки не вгадуємо.
        if (e.start < last) throw new Error(file + ': вкладені переклади біля «' + source.slice(e.start, e.start + 80) + '»');
        out += source.slice(last, e.start) + e.text;
        last = e.end;
    }
    return out + source.slice(last);
}

export function buildAll(root = ROOT, langs = ['en']) {
    const out = [];
    for (const lang of langs) {
        const runtime = loadRuntime(root, lang);
        for (const spec of pagesFor(lang)) out.push({ ...spec, html: buildPage(spec, root, runtime) });
    }
    return out;
}

// Файли, що відрізняються від свіжої генерації (порожньо — синхронно).
export function staleFiles(root = ROOT, langs = ['en']) {
    return buildAll(root, langs).filter((p) => !existsSync(join(root, p.out)) || read(root, p.out) !== p.html).map((p) => p.out);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const at = process.argv.indexOf('--lang');
    const langs = at > 0 ? [process.argv[at + 1]] : dictLangs();
    if (!langs.length || langs.some((l) => !l || l.startsWith('-'))) { console.error('i18n:build-static: вкажи --lang <код> або створи assets/i18n/<код>/'); process.exit(1); }
    if (process.argv.includes('--check')) {
        const stale = staleFiles(ROOT, langs);
        if (stale.length) {
            console.error('i18n:build-static --check — застарілі файли: ' + stale.join(', ') + '. Запусти npm run i18n:build-static' + (langs.length === 1 ? ' -- --lang ' + langs[0] : ''));
            process.exit(1);
        }
        console.log('i18n:build-static --check OK — ' + langs.join(', ') + ': ' + langs.length * SOURCES.length + ' файли синхронні');
    } else {
        for (const p of buildAll(ROOT, langs)) {
            mkdirSync(join(ROOT, p.lang), { recursive: true });
            writeFileSync(join(ROOT, p.out), p.html);
            console.log('i18n:build-static → ' + p.out);
        }
    }
}
