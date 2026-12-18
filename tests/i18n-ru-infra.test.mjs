// ru-1: інфраструктура для N мов. Російської в продукті ще немає (LANGS = uk, en; словників ru немає), тому тут вона реєструється ТИМЧАСОВО в тестовому
// середовищі (як pl у tests/i18n-core.test.mjs): рантайм, статична генерація, правила i18n:check і сервер мають працювати без правок коду.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const SRC = readFileSync(join(ROOT, 'assets/i18n/i18n.js'), 'utf8');
const RU_LANG = { code: 'ru', native: 'Русский', short: 'RU', intl: 'ru-RU', og: 'ru_RU' };
const norm = (v) => JSON.parse(JSON.stringify(v));

function loadVm({ path = '/', stored = null } = {}) {
    const store = new Map(stored == null ? [] : [['tc_lang', stored]]);
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
    const window = { localStorage, navigator: { languages: ['uk-UA'] }, location: { pathname: path, search: '', hash: '', hostname: 'trip-control.com' }, history: { replaceState() {} }, console: { warn() {} }, setTimeout: () => 0, clearTimeout() {}, innerWidth: 1200 };
    vm.runInNewContext(SRC, { window, localStorage, navigator: window.navigator, console: window.console, Intl, Date });
    return window.TcI18n;
}

test('ru-3a: рантайм знає uk, en і ru; ru визначається за шляхом і tc_lang, невідома мова — ні', () => {
    const T = loadVm({ path: '/ru/', stored: 'ru' });
    assert.deepEqual(norm(T.LANGS.map((l) => l.code)), ['uk', 'en', 'ru']);
    assert.deepEqual(norm(T.LANGS.find((l) => l.code === 'ru')), RU_LANG, 'рядок ru у LANGS: Русский, RU, ru-RU, ru_RU');
    assert.equal(T.resolveLang({ path: '/ru/', stored: 'en' }), 'ru');
    assert.equal(T.resolveLang({ path: '/', stored: 'ru' }), 'ru');
    assert.equal(T.pathLang('/ru/kontrol-plus'), 'ru');
    assert.equal(T.supported('ru'), true);
    assert.equal(T.pathLang('/xx/'), null);
    assert.equal(T.supported('xx'), false);
});

test('ru-1: ru у LANGS — шлях /ru/, tc_lang=ru, localizedPath, stripLangPath, isPublicPath', () => {
    const T = loadVm();
    assert.equal(T.supported('ru'), true);
    assert.equal(T.pathLang('/ru'), 'ru');
    assert.equal(T.pathLang('/ru/'), 'ru');
    assert.equal(T.pathLang('/ru/park-control'), 'ru');
    assert.equal(T.resolveLang({ path: '/ru/kontrol-plus', stored: 'en' }), 'ru', 'шлях сильніший за збережене');
    assert.equal(T.resolveLang({ path: '/', stored: 'ru' }), 'ru', 'tc_lang=ru');
    assert.equal(T.resolveLang({ path: '/', stored: 'RU-ru' }), 'ru');
    assert.equal(T.resolveLang({ path: '/', stored: null }), 'uk');
    assert.equal(T.localizedPath('/', 'ru'), '/ru');
    assert.equal(T.localizedPath('/kontrol-plus', 'ru'), '/ru/kontrol-plus');
    assert.equal(T.localizedPath('/en/park-control', 'ru'), '/ru/park-control', 'префікс іншої мови знімається');
    assert.equal(T.localizedPath('/ru/park-control', 'uk'), '/park-control');
    assert.equal(T.stripLangPath('/ru/'), '/');
    assert.equal(T.stripLangPath('/ru/kontrol-plus/'), '/kontrol-plus');
    assert.equal(T.isPublicPath('/ru/park-control'), true);
    assert.equal(T.isPublicPath('/ru/unknown'), false);
});

test('ru-1: множина ru за Intl.PluralRules — 1 рейс / 2 рейса / 5 рейсов / 21 рейс (і 1.5 рейса)', () => {
    const T = loadVm();
    T.register('ru', 'site', { 'x.trips': { one: '{n} рейс', few: '{n} рейса', many: '{n} рейсов', other: '{n} рейса' } });
    T.setLang('ru');
    const uk = { one: '{n} рейс', few: '{n} рейси', many: '{n} рейсів', other: '{n} рейсу' };
    for (const [n, text] of [[1, '1 рейс'], [2, '2 рейса'], [4, '4 рейса'], [5, '5 рейсов'], [11, '11 рейсов'], [21, '21 рейс'], [22, '22 рейса'], [1.5, '1.5 рейса']]) assert.equal(T.plural('x.trips', n, uk), text, String(n));
    assert.equal(T.plural('x.missing', 5, uk), '5 рейсів', 'немає ключа → українська форма за n');
});

test('ru-1: bind / bindAttr — цикл uk→ru→uk повертає DOM до вихідного uk без винятків; og:locale = ru_RU і назад uk_UA', () => {
    const html = '<!DOCTYPE html><html lang="uk"><head><meta name="tc-i18n-page" content="index"><meta property="og:locale" content="uk_UA"><title>Т</title></head><body><div id="root"><p id="a">Старе</p></div></body></html>';
    const dom = new JSDOM(html, { url: 'https://trip-control.com/', runScripts: 'outside-only' });
    const { window } = dom;
    window.eval(SRC);
    const T = window.TcI18n;
    for (const ns of ['common', 'site', 'app']) T.register('ru', ns, ns === 'app' ? { 'app.x.btn': 'Сохранить', 'app.x.hint': 'Подсказка' } : {});
    const doc = window.document;
    const btn = doc.createElement('button');
    doc.getElementById('root').appendChild(btn);
    T.bind(btn, 'app.x.btn', 'Зберегти');
    T.bindAttr(btn, 'title', 'app.x.hint', 'Підказка');
    const before = doc.body.innerHTML;
    assert.match(before, /Зберегти/);
    T.setLang('ru');
    assert.equal(btn.textContent, 'Сохранить');
    assert.equal(btn.getAttribute('title'), 'Подсказка');
    assert.equal(doc.documentElement.lang, 'ru');
    assert.equal(doc.querySelector('meta[property="og:locale"]').getAttribute('content'), 'ru_RU');
    T.setLang('uk');
    assert.equal(doc.body.innerHTML, before, 'DOM після uk→ru→uk збігається з вихідним uk');
    assert.equal(doc.documentElement.lang, 'uk');
    assert.equal(doc.querySelector('meta[property="og:locale"]').getAttribute('content'), 'uk_UA');
    T.setLang('ru');
    T.setLang('uk');
    assert.equal(doc.body.innerHTML, before, 'і вдруге');
});

test('ru-1: i18n:check — правила за мовою: ru (кирилиця ок, і ї є ґ — помилка), en (кирилиця й ы э ъ ё — помилка); множина ru за Intl.PluralRules', async () => {
    const { langRules, pluralForms } = await import('../scripts/i18n-server-check.mjs');
    const bad = (code, text) => langRules(code).forbidden.filter(([re]) => re.test(text)).length > 0;
    assert.equal(bad('ru', 'Сохранить рейс'), false);
    assert.equal(bad('ru', 'Агроконтроль, ёлка, ы, э, ъ'), false, 'російські літери в ru дозволені');
    for (const ch of ['і', 'ї', 'є', 'ґ', 'І', 'Ї', 'Є', 'Ґ']) assert.equal(bad('ru', 'Слово ' + ch), true, ch);
    assert.equal(bad('en', 'Привет'), true);
    assert.equal(bad('en', 'Trip'), false);
    assert.equal(bad('en', 'ёж'), true);
    assert.deepEqual([...pluralForms('ru')].sort(), ['few', 'many', 'one', 'other']);
    assert.deepEqual([...pluralForms('en')].sort(), ['one', 'other']);
});

test('ru-1: i18n:check — словник ru у тимчасовому корені: «і» й відсутній plural many → помилки, чистий переклад без помилок за мовою', async () => {
    const { check } = await import('../scripts/i18n-check.mjs');
    const root = mkdtempSync(join(tmpdir(), 'tc-ru1-check-'));
    try {
        for (const dir of ['assets', 'apps', 'lib', 'api', 'scripts']) cpSync(join(ROOT, dir), join(root, dir), { recursive: true, filter: (p) => !/node_modules|[\\/]dist[\\/]|\.site/.test(p) });
        for (const f of ['index.html', '404.html', 'offline.html']) cpSync(join(ROOT, f), join(root, f));
        cpSync(join(ROOT, 'landing'), join(root, 'landing'), { recursive: true });
        mkdirSync(join(root, 'assets/i18n/ru'), { recursive: true });
        writeFileSync(join(root, 'assets/i18n/ru/common.js'), "TcI18n.register('ru', 'common', {\n  \"units.uah\": \"грн і\",\n  \"x.plural\": {\"one\": \"{n} рейс\", \"few\": \"{n} рейса\", \"other\": \"{n} рейса\"}\n});\n");
        const { errors } = check(root);
        const ru = errors.filter((e) => e.startsWith('[ru]'));
        assert.ok(ru.some((e) => /«units\.uah»: українська літера/.test(e)), ru.slice(0, 5).join('\n'));
        assert.ok(ru.some((e) => /«x\.plural»: немає plural-форми many/.test(e)));
        assert.equal(ru.some((e) => /кирилиця в перекладі/.test(e)), false, 'кирилиця в ru не помилка');
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('ru-1: серверна перевірка словників lib/i18n/<код>.js — усі мови, правила за мовою', async () => {
    const { checkServer } = await import('../scripts/i18n-server-check.mjs');
    const base = await checkServer(ROOT);
    assert.deepEqual(base.errors, []);
    const root = mkdtempSync(join(tmpdir(), 'tc-ru1-srv-'));
    try {
        for (const dir of ['api', 'lib']) cpSync(join(ROOT, dir), join(root, dir), { recursive: true });
        writeFileSync(join(root, 'lib/i18n/ru.js'), "export default {\n  \"srv.err.auth.required\": \"Нужна авторизация і.\",\n  \"srv.err.poi.too_many_points\": \"Слишком много точек: {max}.\"\n};\n");
        const { errors } = await checkServer(root);
        const ru = errors.filter((e) => e.startsWith('[srv/ru]'));
        assert.ok(ru.some((e) => /«srv\.err\.auth\.required»: українська літера/.test(e)), ru.slice(0, 3).join('\n'));
        assert.ok(ru.some((e) => /немає перекладу/.test(e)), 'решта ключів без перекладу ru');
        assert.equal(errors.some((e) => e.startsWith('[srv/en]')), false, 'en не зачеплено');
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('ru-1: статична генерація — будь-яка мова з LANGS і словниками: ru/<сторінка>.html, lang="ru", og:locale ru_RU, tc-i18n-static="ru", теги /assets/i18n/ru/*.js', async () => {
    const { buildPage, dictLangs, pagesFor, PAGES } = await import('../scripts/i18n-build-static.mjs');
    assert.deepEqual(dictLangs(ROOT), ['en', 'ru'], 'мови статичних сторінок — з LANGS без uk');
    assert.deepEqual(PAGES.map((p) => p.out), ['en/index.html', 'en/kontrol-plus.html', 'en/park-control.html']);
    assert.deepEqual(pagesFor('ru').map((p) => p.out), ['ru/index.html', 'ru/kontrol-plus.html', 'ru/park-control.html']);
    const root = mkdtempSync(join(tmpdir(), 'tc-ru1-build-'));
    try {
        mkdirSync(join(root, 'landing'), { recursive: true });
        cpSync(join(ROOT, 'landing/kontrol-plus.html'), join(root, 'landing/kontrol-plus.html'));
        // Тимчасовий рантайм із ru у LANGS і словник ru = усі ключі en із російським префіксом (лише для перевірки генератора).
        mkdirSync(join(root, 'assets/i18n/ru'), { recursive: true });
        writeFileSync(join(root, 'assets/i18n/i18n.js'), SRC.replace("{ code: 'en', native: 'English', short: 'EN', intl: 'en-GB', og: 'en_US' }", "{ code: 'en', native: 'English', short: 'EN', intl: 'en-GB', og: 'en_US' },\n        { code: 'ru', native: 'Русский', short: 'RU', intl: 'ru-RU', og: 'ru_RU' }"));
        for (const ns of ['common', 'site', 'app']) {
            const dict = {};
            vm.runInNewContext(readFileSync(join(ROOT, 'assets/i18n/en/' + ns + '.js'), 'utf8'), { TcI18n: { register: (_l, _n, d) => Object.assign(dict, d) } });
            const ru = Object.fromEntries(Object.entries(dict).map(([k, v]) => [k, typeof v === 'string' ? 'Рус ' + v : v]));
            writeFileSync(join(root, 'assets/i18n/ru/' + ns + '.js'), "TcI18n.register('ru', '" + ns + "', " + JSON.stringify(ru) + ');\n');
        }
        const html = buildPage(pagesFor('ru').find((p) => p.page === 'kontrol-plus'), root);
        assert.match(html, /<html lang="ru"/);
        assert.match(html, /<meta property="og:locale" content="ru_RU">/);
        assert.match(html, /<meta name="tc-i18n-static" content="ru">/);
        for (const ns of ['common', 'site', 'app']) assert.match(html, new RegExp('<script src="/assets/i18n/ru/' + ns + '\\.js\\?v=[\\d-]+"></script>'));
        assert.match(html, /<link rel="canonical" href="https:\/\/trip-control\.com\/ru\/kontrol-plus">/);
        assert.match(html, /<!-- Згенеровано scripts\/i18n-build-static\.mjs з landing\/kontrol-plus\.html\. Не редагувати вручну: npm run i18n:build-static -- --lang ru -->/);
        assert.equal(/i18n-loading/.test(html), false, 'ховалка не потрібна в статичній сторінці');
        assert.match(html, /href="\/ru(\/[a-z-]+)?"/, 'внутрішні посилання ведуть на /ru/…');
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('ru-3a: сервер — X-TC-Lang: ru зі словником (lib/i18n/ru.js), дата й гроші як у uk, лапки «»; en і uk без змін', async () => {
    const S = await import('../lib/i18n-server.js');
    assert.deepEqual(S.SERVER_LANGS, ['uk', 'en', 'ru']);
    assert.equal(S.requestLang({ headers: { 'x-tc-lang': 'ru' } }), 'ru');
    assert.equal(S.requestLang({ headers: { 'x-tc-lang': 'pl' } }, { user_metadata: { lang: 'ru' } }), 'ru');
    const iso = '2026-12-31T22:30:00Z';
    const key = 'srv.err.auth.required', uk = 'Необхідна авторизація.';
    assert.equal(S.serverT('ru', key, uk), 'Необходима авторизация.');
    assert.equal(S.serverT('en', key, uk), 'Authorization is required.');
    assert.equal(S.serverT('uk', key, uk), uk);
    assert.equal(S.serverPlural('ru', 'srv.x.none', 5, { one: '{n} рейс', few: '{n} рейси', many: '{n} рейсів', other: '{n} рейсу' }), '5 рейсів');
    assert.equal(S.formatKyivDate('ru', iso), S.formatKyivDate('uk', iso));
    assert.equal(S.formatKyivDate('en', iso), '01/01/2027');
    assert.equal(S.formatMoney('ru', 1234), S.formatMoney('uk', 1234));
    assert.equal(S.formatMoney('en', 1234), '1234 UAH');
    assert.equal(S.quoteFor('ru', 'X'), '«X»');
    assert.equal(S.quoteFor('en', 'X'), '“X”');
    const body = { code: 'AUTH_REQUIRED', error: uk };
    assert.deepEqual(S.localizeBody('ru', body), { code: 'AUTH_REQUIRED', error: 'Необходима авторизация.' });
    assert.deepEqual(S.localizeBody('en', body), { code: 'AUTH_REQUIRED', error: 'Authorization is required.' });
    const err = { message: uk, i18n: { key } };
    assert.equal(S.localizeError('ru', err), 'Необходима авторизация.');
    assert.equal(S.localizeError('en', err), 'Authorization is required.');
    assert.equal(S.normLang(' RU '), 'ru');
    assert.equal(S.normLang('pl'), '');
});

test('ru-1: Контроль+ — правило формату за мовою: uk і ru — кома й дд.мм; en — крапка', async () => {
    const mod = await import('../apps/kontrol-plus/src/lib/i18n.js');
    const g = globalThis;
    const prev = g.TcI18n;
    try {
        for (const [intl, comma, home, wialon] of [['uk-UA', true, '/', 'uk'], ['ru-RU', true, '/ru', 'ru'], ['en-GB', false, '/en', 'en']]) {
            g.TcI18n = { locale: () => intl, t: (_k, d) => d, localizedPath: (p, l) => (l === 'uk' ? p : p === '/' ? '/' + l : '/' + l + p) };
            assert.equal(mod.usesComma(), comma, intl);
            assert.equal(mod.uiDecimal('1.5'), comma ? '1,5' : '1.5', intl);
            assert.equal(mod.siteHomePath(), home, intl);
            assert.equal(mod.wialonLang(), wialon, intl);
        }
        assert.equal(mod.uiDecimal('1.5', mod.ukTr), '1,5', 'документи — завжди кома');
    } finally { if (prev === undefined) delete g.TcI18n; else g.TcI18n = prev; }
});
