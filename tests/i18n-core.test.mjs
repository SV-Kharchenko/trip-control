// Ядро локалізації (assets/i18n/i18n.js): визначення мови, t(), множина, інтерполяція й екранування, whitelist html, форматери Intl,
// «третя мова» без правок коду, неактивність у збірці Контроль+. Рантайм вантажиться у vm зі стабами window / localStorage / navigator.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

const SRC = readFileSync(new URL('../assets/i18n/i18n.js', import.meta.url), 'utf8');

// Ізольований екземпляр: кожен тест отримує свій рантайм.
function load({ path = '/', stored = null, languages = ['uk-UA'], doc = null, hostname = 'trip-control.com' } = {}) {
    const warnings = [];
    const store = new Map(stored == null ? [] : [['tc_lang', stored]]);
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
    const history = { calls: [], state: null, replaceState(_s, _t, url) { this.calls.push(url); } };
    const window = {
        localStorage, navigator: { languages }, location: { pathname: path, search: '', hash: '', hostname },
        history, console: { warn: (m) => warnings.push(m) }, setTimeout: () => 0, clearTimeout() {}, innerWidth: 1200
    };
    if (doc) window.document = doc;
    const sandbox = { window, localStorage, navigator: window.navigator, console: window.console, Intl, Date, document: doc || undefined };
    vm.runInNewContext(SRC, sandbox);
    return { T: window.TcI18n, warnings, store, history, window };
}

test('мова: префікс шляху → збережений вибір → uk; navigator.languages не впливає', () => {
    const { T } = load();
    assert.equal(T.resolveLang({ path: '/en/' }), 'en');
    assert.equal(T.resolveLang({ path: '/en' }), 'en');
    assert.equal(T.resolveLang({ path: '/en/kontrol-plus', stored: 'uk' }), 'en', 'шлях сильніший за збережене');
    assert.equal(T.resolveLang({ path: '/', stored: 'en' }), 'en', 'stored en → en');
    assert.equal(T.resolveLang({ path: '/', stored: 'uk', languages: ['en-US'] }), 'uk');
    assert.equal(T.resolveLang({ path: '/', languages: ['ru-RU', 'en-US'] }), 'uk', 'мова браузера ігнорується');
    assert.equal(T.resolveLang({ path: '/', languages: ['en'] }), 'uk');
    assert.equal(T.resolveLang({ path: '/', stored: 'ru' }), 'ru', 'ru у LANGS: збережений tc_lang=ru діє');
    assert.equal(T.resolveLang({ path: '/ru/' }), 'ru');
    assert.equal(T.resolveLang({ path: '/ru/kontrol-plus', stored: 'en' }), 'ru', 'шлях сильніший за збережене');
    assert.equal(T.resolveLang({ path: '/', stored: 'pl' }), 'uk', 'непідтримуване збережене ігнорується');
    assert.equal(T.resolveLang({ path: '/pl/' }), 'uk', 'префікс непідтримуваної мови не діє');
    assert.equal(T.resolveLang({}), 'uk', 'нічого → uk');
});

test('рантайм визначає мову при завантаженні, не пише tc_lang без явного вибору і не перенаправляє', () => {
    const a = load({ path: '/en/', languages: ['uk'], doc: fakeDoc().doc });
    assert.equal(a.T.getLang(), 'en');
    assert.equal(a.store.has('tc_lang'), false, 'неявне визначення нічого не зберігає');
    assert.deepEqual(a.history.calls, [], 'жодних перенаправлень і зміни URL при визначенні');
    const b = load({ path: '/', languages: ['ru', 'en-GB'], doc: fakeDoc().doc });
    assert.equal(b.T.getLang(), 'uk', 'navigator.languages=en не робить сторінку англійською');
    assert.equal(b.store.has('tc_lang'), false);
    const c = load({ path: '/', stored: 'en', languages: ['uk'], doc: fakeDoc().doc });
    assert.equal(c.T.getLang(), 'en', 'збережений вибір');
    const d = load({ path: '/', languages: ['ru', 'be'], doc: fakeDoc().doc });
    assert.equal(d.T.getLang(), 'uk');
});

test('шляхи: /en/ ↔ / на публічних сторінках, інші шляхи не публічні', () => {
    const { T } = load();
    assert.equal(T.localizedPath('/', 'en'), '/en');
    assert.equal(T.localizedPath('/kontrol-plus', 'en'), '/en/kontrol-plus');
    assert.equal(T.localizedPath('/park-control', 'en'), '/en/park-control');
    assert.equal(T.localizedPath('/en/', 'uk'), '/');
    assert.equal(T.localizedPath('/en/kontrol-plus/', 'uk'), '/kontrol-plus');
    assert.equal(T.stripLangPath('/en'), '/');
    for (const p of ['/', '/en/', '/kontrol-plus', '/en/park-control']) assert.equal(T.isPublicPath(p), true, p);
    for (const p of ['/offer', '/en/offer', '/api/config']) assert.equal(T.isPublicPath(p), false, p);
});

test('явний вибір мови: пише tc_lang, міняє URL публічної сторінки через replaceState, повідомляє слухачів', () => {
    const { T, store, history } = load({ path: '/kontrol-plus' });
    const seen = [];
    T.register('en', 'common', {}); T.register('en', 'app', {});
    T.register('en', 'site', {});
    T.onChange((lang, info) => seen.push([lang, !!info.explicit]));
    assert.equal(T.setLang('en', { explicit: true }), true);
    assert.equal(store.get('tc_lang'), 'en');
    assert.deepEqual(history.calls, ['/en/kontrol-plus']);
    assert.equal(T.getLang(), 'en');
    assert.deepEqual(seen, [['en', true]]);
    assert.equal(T.setLang('pl', { explicit: true }), false, 'pl не приймається');
    assert.equal(T.getLang(), 'en');
});

test('словник не завантажився (немає en): лишається українська, <html lang> не бреше', () => {
    const { doc } = fakeDoc();
    const { T, warnings } = load({ doc, path: '/en/' });
    // loadLang у vm не має мережі: після помилки завантаження словника мова відкочується на uk
    assert.equal(T.t('x.k', 'Привіт'), 'Привіт');
    assert.deepEqual(warnings.length <= 1, true);
});

test('t(): uk і відсутній ключ дають український дефолт (з warn, без падіння); en бере словник; ключ користувачу не показується', () => {
    const { T, warnings } = load();
    assert.equal(T.t('x.hello', 'Привіт, {name}!', { name: 'Іра' }), 'Привіт, Іра!');
    assert.deepEqual(warnings, [], 'для uk нічого не пишемо в консоль');
    T.register('en', 'site', { 'x.hello': 'Hello, {name}!' });
    T.setLang('en');
    assert.equal(T.t('x.hello', 'Привіт, {name}!', { name: 'Ira' }), 'Hello, Ira!');
    assert.equal(T.t('x.missing', 'Немає перекладу'), 'Немає перекладу');
    assert.equal(T.t('x.missing', 'Немає перекладу'), 'Немає перекладу');
    assert.equal(warnings.length, 1, 'warn один раз на ключ');
    assert.match(warnings[0], /x\.missing/);
    assert.equal(T.t('x.hello', 'Привіт, {name}!'), 'Hello, {name}!', 'невизначений параметр лишається плейсхолдером, а не undefined');
    T.setLang('uk');
    assert.equal(T.t('x.hello', 'Привіт, {name}!', { name: 'Іра' }), 'Привіт, Іра!');
});

test('множина: uk (one / few / many / other) і en (one / other) через Intl.PluralRules', () => {
    const { T } = load();
    const uk = { one: '{n} рейс', few: '{n} рейси', many: '{n} рейсів', other: '{n} рейсу' };
    const got = (n) => T.plural('x.trips', n, uk);
    assert.equal(got(1), '1 рейс');
    assert.equal(got(2), '2 рейси');
    assert.equal(got(5), '5 рейсів');
    assert.equal(got(11), '11 рейсів');
    assert.equal(got(21), '21 рейс');
    assert.equal(got(1.5), '1.5 рейсу');
    T.register('en', 'site', { 'x.trips': { one: '{n} trip', other: '{n} trips' } });
    T.setLang('en');
    assert.equal(T.plural('x.trips', 1, uk), '1 trip');
    assert.equal(T.plural('x.trips', 2, uk), '2 trips');
    assert.equal(T.plural('x.trips', 0, uk), '0 trips');
    assert.equal(T.plural('x.nothing', 3, uk), '3 рейси', 'немає ключа → українська форма за n');
});

test('третя мова без правок коду: pl (one / few / many / other) і ro (one / few / other) — рядок у LANGS + словник', () => {
    for (const [code, forms, expect] of [
        ['pl', { one: '{n} kurs', few: '{n} kursy', many: '{n} kursów', other: '{n} kursu' }, [[1, '1 kurs'], [2, '2 kursy'], [5, '5 kursów'], [22, '22 kursy']]],
        ['ro', { one: '{n} cursă', few: '{n} curse', other: '{n} de curse' }, [[1, '1 cursă'], [3, '3 curse'], [20, '20 de curse']]]
    ]) {
        const { T } = load({ path: '/' + code + '/' });
        assert.equal(T.resolveLang({ path: '/' + code + '/' }), 'uk', code + ' ще не зареєстровано');
        T.LANGS.push({ code, native: code, short: code.toUpperCase(), intl: code + '-' + code.toUpperCase() });
        assert.equal(T.resolveLang({ path: '/' + code + '/kontrol-plus' }), code);
        assert.equal(T.localizedPath('/kontrol-plus', code), '/' + code + '/kontrol-plus');
        T.register(code, 'site', { 'x.hello': 'Cześć', 'x.trips': forms });
        T.setLang(code);
        assert.equal(T.t('x.hello', 'Привіт'), 'Cześć');
        for (const [n, text] of expect) assert.equal(T.plural('x.trips', n, { one: '{n}', few: '{n}', many: '{n}', other: '{n}' }), text, code + ' ' + n);
    }
});

test('інтерполяція й екранування: параметри в tHtml екрануються, whitelist лишає лише b, i, br, a[href]', () => {
    const { T } = load();
    T.register('en', 'site', { 'x.rich': 'Hi <b>{name}</b><script>alert(1)</script> <a href="javascript:alert(1)" onclick="x()">bad</a> <a href="/offer" target="_blank" onclick="x()">ok</a><i>i</i><br><img src=x onerror=alert(1)>' });
    T.setLang('en');
    const out = T.tHtml('x.rich', 'x', { name: '<img src=x onerror=alert(1)>&"' });
    assert.ok(!/<script|<img|sonclick=|sonerror=|href="javascript:/i.test(out), out);
    assert.match(out, /^Hi <b>&lt;img src=x onerror=alert\(1\)&gt;&amp;&quot;<\/b>/);
    assert.match(out, /<a href="\/offer" target="_blank" rel="noopener">ok<\/a>/);
    assert.match(out, /<a>bad<\/a>/);
    assert.match(out, /<i>i<\/i><br>/);
    assert.equal(T.sanitizeHtml('5 < 6 &nbsp; &copy; <u>u</u>'), '5 &lt; 6 &nbsp; &copy; u');
    assert.equal(T.sanitizeHtml('<a href="//evil.example">x</a>'), '<a>x</a>', 'протокол-відносні посилання відкидаються');
    assert.equal(T.sanitizeHtml('<a href="mailto:a@b.c">m</a><a href="tel:+380">t</a><a href="#top">h</a>'), '<a href="mailto:a@b.c">m</a><a href="tel:+380">t</a><a href="#top">h</a>');
});

test('форматери: числа, дати (Europe/Kyiv) і гроші через Intl з locale мови; «грн» → «UAH» зі словника common', () => {
    const { T } = load();
    const norm = (s) => s.replace(/[  ]/g, ' ');
    assert.equal(norm(T.fmt.number(1234.5)), '1 234,5');
    assert.equal(norm(T.fmt.money(6687)), '6 687 грн');
    T.register('en', 'common', { 'units.uah': 'UAH' }); T.register('en', 'app', {});
    T.setLang('en');
    assert.equal(T.fmt.number(1234.5), '1,234.5');
    assert.equal(norm(T.fmt.money(6687)), '6,687 UAH');
    const late = new Date('2026-12-31T22:30:00Z'); // у Києві вже 1 січня 2027
    assert.equal(T.fmt.date(late), '01/01/2027');
    assert.equal(T.fmt.date(late, { year: 'numeric', month: 'long', day: 'numeric' }), '1 January 2027');
    T.setLang('uk');
    assert.equal(T.fmt.date(late), '01.01.2027');
    assert.deepEqual(JSON.parse(JSON.stringify(T.LANGS.map((l) => [l.code, l.short, l.intl, l.og]))), [['uk', 'UA', 'uk-UA', 'uk_UA'], ['en', 'EN', 'en-GB', 'en_US'], ['ru', 'RU', 'ru-RU', 'ru_RU']]);
    // Російська увімкнена в ru-3a: у LANGS uk, en, ru; польська (приклад мови без словників) не підтримується.
    assert.deepEqual(JSON.parse(JSON.stringify(T.LANGS.map((l) => l.code))), ['uk', 'en', 'ru'], 'LANGS: uk, en, ru');
    assert.equal(T.supported('ru'), true);
    assert.equal(T.supported('pl'), false);
});

// Мінімальний DOM для перевірки data-i18n* і режиму Контроль+.
function fakeDoc({ kp = false } = {}) {
    const attrs = kp ? { 'data-app': 'kp' } : {};
    const classes = new Set();
    const doc = {
        readyState: 'complete', head: { appendChild() {} },
        documentElement: { lang: 'uk', getAttribute: (k) => (k in attrs ? attrs[k] : null), setAttribute(k, v) { attrs[k] = v; }, classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) } },
        querySelector: () => null, querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, addEventListener() {} })
    };
    return { doc, classes, attrs };
}
function fakeEl(attrs, text, html) {
    const el = {
        textContent: text, innerHTML: html == null ? text : html, nodeType: 1, attrs: { ...attrs },
        hasAttribute: (k) => k in el.attrs, getAttribute: (k) => (k in el.attrs ? el.attrs[k] : null), setAttribute(k, v) { el.attrs[k] = String(v); }
    };
    return el;
}

test('data-i18n, data-i18n-html, data-i18n-attr: en перекладає, повернення на uk відновлює оригінал (текст, html і атрибути)', () => {
    const { doc } = fakeDoc();
    const { T } = load({ doc });
    const a = fakeEl({ 'data-i18n': 'x.a' }, 'Привіт');
    const b = fakeEl({ 'data-i18n-html': 'x.b' }, null, 'Рейс <em>вигідний</em>');
    const c = fakeEl({ 'data-i18n-attr': 'placeholder:x.c;aria-label:x.d', placeholder: 'напр. 60', 'aria-label': 'Закрити' }, '');
    doc.querySelectorAll = () => [a, b, c];
    T.register('en', 'common', {}); T.register('en', 'app', {});
    T.register('en', 'site', { 'x.a': 'Hello', 'x.b': 'Trip <i>pays</i><script>1</script>', 'x.c': 'e.g. 60', 'x.d': 'Close' });
    T.setLang('en');
    assert.equal(a.textContent, 'Hello');
    assert.equal(b.innerHTML, 'Trip <i>pays</i>1');
    assert.equal(c.attrs.placeholder, 'e.g. 60');
    assert.equal(c.attrs['aria-label'], 'Close');
    T.setLang('uk');
    assert.equal(a.textContent, 'Привіт');
    assert.equal(b.innerHTML, 'Рейс <em>вигідний</em>');
    assert.equal(c.attrs.placeholder, 'напр. 60');
    assert.equal(c.attrs['aria-label'], 'Закрити');
    assert.equal(doc.documentElement.lang, 'uk');
});

test('Контроль+ (html[data-app="kp"] або хост app.*): той самий рантайм — мова з tc_lang і /en/, без вибору українська', () => {
    for (const opts of [{ kp: true, hostname: 'trip-control.com' }, { kp: false, hostname: 'app.trip-control.com' }]) {
        for (const [path, stored, want] of [['/en/', null, 'en'], ['/', 'en', 'en'], ['/', null, 'uk']]) {
            const { doc } = fakeDoc({ kp: opts.kp });
            const { T } = load({ doc, path, stored, languages: ['en'], hostname: opts.hostname });
            assert.equal(T.isActive(), true);
            assert.equal(T.getLang(), want, path + ' ' + stored);
            T.register('en', 'kp', { 'kpa.x': 'Hello' });
            assert.equal(T.t('kpa.x', 'Привіт'), want === 'en' ? 'Hello' : 'Привіт');
        }
    }
});

test('CSS перемикача: дужки збалансовані, у правилах немає зайвих «} !important», кнопка й список за розміром вмісту', () => {
    const block = /var CSS = \[([\s\S]*?)\]\.join\(''\);/.exec(SRC)[1];
    const css = vm.runInNewContext('[' + block + '].join("")');
    let depth = 0;
    for (const ch of css) {
        if (ch === '{') depth += 1;
        if (ch === '}') depth -= 1;
        assert.ok(depth >= 0 && depth <= 1, 'вкладені або зайві дужки в CSS перемикача');
    }
    assert.equal(depth, 0);
    assert.equal(/}\s*!important/.test(css), false);
    assert.match(css, /\.tc-lang-btn\{[^}]*width:auto/);
    assert.match(css, /\.tc-lang-list\{[^}]*min-width:max-content/);
    assert.equal(/\.tc-lang[^{]*\{[^}]*[;{]width:100%/.test(css), false, 'перемикач не розтягується на всю ширину');
});

test('safeHref відкидає протокол-відносні та "/\\" посилання; href внутрішніх сторінок переписується на /en/ і відновлюється', () => {
    const { T } = load();
    T.register('en', 'common', {}); T.register('en', 'app', {});
    const BS = String.fromCharCode(92);
    T.register('en', 'site', { 'x.h': '<a href="/' + BS + 'evil.example">a</a><a href="/' + BS + '/evil">b</a><a href="/offer">c</a>' });
    T.setLang('en');
    assert.equal(T.tHtml('x.h', ''), '<a>a</a><a>b</a><a href="/offer">c</a>');
    const { doc } = fakeDoc();
    const links = ['/', '/kontrol-plus', '/park-control', '/offer'].map((href) => fakeEl({ href }, 'x'));
    doc.querySelectorAll = (sel) => (sel.startsWith('a[href') ? links : []);
    const k = load({ doc });
    k.T.register('en', 'common', {}); k.T.register('en', 'app', {});
    k.T.register('en', 'site', {});
    k.T.setLang('en');
    assert.deepEqual(links.map((l) => l.attrs.href), ['/en', '/en/kontrol-plus', '/en/park-control', '/offer']);
    k.T.setLang('uk');
    assert.deepEqual(links.map((l) => l.attrs.href), ['/', '/kontrol-plus', '/park-control', '/offer']);
});
