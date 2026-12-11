// Статичні англійські версії публічних сторінок: en/index.html, en/kontrol-plus.html, en/park-control.html.
//   node scripts/i18n-build-en.mjs           — перегенерувати
//   node scripts/i18n-build-en.mjs --check   — нічого не писати; exit 1, якщо закомічені файли відстали від джерел
// Джерела: українські сторінки + словники assets/i18n/en/*.js + сам рантайм assets/i18n/i18n.js (переклад, санітизація, версія).
// Документ не пересеріалізовується: jsdom дає лише позиції у вихідному тексті, а міняються тільки ці відрізки.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LANG = 'en';
const ORIGIN = 'https://trip-control.com';
export const PAGES = [
    { page: 'index', src: 'index.html', out: 'en/index.html', path: '/' },
    { page: 'kontrol-plus', src: 'landing/kontrol-plus.html', out: 'en/kontrol-plus.html', path: '/kontrol-plus' },
    { page: 'park-control', src: 'landing/park-control.html', out: 'en/park-control.html', path: '/park-control' }
];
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
function loadRuntime(root) {
    const window = { setTimeout: () => 0, clearTimeout() {} };
    const context = vm.createContext({ window, Intl, Date, console: { warn() {} } });
    vm.runInContext(read(root, 'assets/i18n/i18n.js'), context);
    const api = window.TcI18n;
    const dict = {};
    for (const ns of api.NAMESPACES) {
        vm.runInNewContext(read(root, 'assets/i18n/' + LANG + '/' + ns + '.js'), { TcI18n: { register: (lang, name, d) => { api.register(lang, name, d); Object.assign(dict, d); } } });
    }
    api.setLang(LANG); // словники вже зареєстровані, тож без завантаження
    return { api, dict };
}

// Усі елементи документа разом із вмістом <template>.
function allElements(node, out = []) {
    for (const el of node.querySelectorAll('*')) {
        out.push(el);
        if (el.tagName === 'TEMPLATE') allElements(el.content, out);
    }
    return out;
}

export function buildPage(spec, root = ROOT, runtime = loadRuntime(root)) {
    const { api, dict } = runtime;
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
        // Внутрішні посилання на публічні сторінки → /en/… (як applyLinks у рантаймі).
        if (el.tagName === 'A') {
            const href = el.getAttribute('href');
            if (href && href.startsWith('/') && api.isPublicPath(href) && api.stripLangPath(href) === href) setAttr(el, 'href', api.localizedPath(href, LANG));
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
    setAttr(doc.querySelector('meta[property="og:locale"]'), 'content', 'en_US');

    // Маркер статичної сторінки одразу після tc-i18n-page.
    const marker = loc(doc.querySelector('meta[name="tc-i18n-page"]'));
    put(marker.endOffset, marker.endOffset, '\n' + indentAt(source, marker.startOffset) + '<meta name="tc-i18n-static" content="' + LANG + '">');

    // Inline-скрипт i18n-loading не потрібен: текст уже англійський, ховати нічого.
    const scripts = [...doc.querySelectorAll('head script')];
    const hider = scripts.filter((s) => !s.src && s.textContent.includes('i18n-loading'));
    if (hider.length !== 1) throw new Error(spec.src + ': очікувався рівно один inline-скрипт i18n-loading');
    const hl = loc(hider[0]);
    const lineStart = source.lastIndexOf('\n', hl.startOffset) + 1;
    put(lineStart, hl.endOffset + 1, '');

    // Словники синхронно після рантайму: тексти, які малює JS, англійські з першого кадру.
    const runtimeTag = scripts.find((s) => /^\/assets\/i18n\/i18n\.js\?v=/.test(s.getAttribute('src') || ''));
    if (!runtimeTag) throw new Error(spec.src + ': немає <script> i18n.js');
    const rl = loc(runtimeTag);
    const pad = indentAt(source, rl.startOffset);
    put(rl.endOffset, rl.endOffset, api.NAMESPACES.map((ns) => '\n' + pad + '<script src="/assets/i18n/' + LANG + '/' + ns + '.js?v=' + api.version + '"></script>').join(''));

    const doctype = /^<!DOCTYPE html>\n/i.exec(source);
    if (!doctype) throw new Error(spec.src + ': немає doctype');
    put(doctype[0].length, doctype[0].length, '<!-- Згенеровано scripts/i18n-build-en.mjs з ' + spec.src + '. Не редагувати вручну: npm run i18n:build-en -->\n');

    if (missing.size) throw new Error(spec.src + ': немає перекладу en для ключів:\n  ' + [...missing].sort().join('\n  '));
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

export function buildAll(root = ROOT) {
    const runtime = loadRuntime(root);
    return PAGES.map((spec) => ({ ...spec, html: buildPage(spec, root, runtime) }));
}

// Файли, що відрізняються від свіжої генерації (порожньо — синхронно).
export function staleFiles(root = ROOT) {
    return buildAll(root).filter((p) => !existsSync(join(root, p.out)) || read(root, p.out) !== p.html).map((p) => p.out);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    if (process.argv.includes('--check')) {
        const stale = staleFiles();
        if (stale.length) {
            console.error('i18n:build-en --check — застарілі файли: ' + stale.join(', ') + '. Запусти npm run i18n:build-en');
            process.exit(1);
        }
        console.log('i18n:build-en --check OK — ' + PAGES.length + ' файли синхронні');
    } else {
        mkdirSync(join(ROOT, 'en'), { recursive: true });
        for (const p of buildAll()) {
            writeFileSync(join(ROOT, p.out), p.html);
            console.log('i18n:build-en → ' + p.out);
        }
    }
}
