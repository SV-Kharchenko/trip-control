// ru-2, хвости після ru-1: пріоритет мови, «ховалка» лише для відомих мов, запасний варіант зняття префікса мови в index.html.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const read = (f) => readFileSync(join(ROOT, f), 'utf8');
const SRC = read('assets/i18n/i18n.js');
const PAGES = ['index.html', 'landing/kontrol-plus.html', 'landing/park-control.html', '404.html', 'offline.html'];
const RU_LANG = { code: 'ru', native: 'Русский', short: 'RU', intl: 'ru-RU', og: 'ru_RU' };

function runtime({ path = '/', stored = null, withRu = false } = {}) {
    const store = new Map(stored == null ? [] : [['tc_lang', stored]]);
    const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
    const window = { localStorage, navigator: { languages: ['uk-UA'] }, location: { pathname: path, search: '', hash: '', hostname: 'trip-control.com' }, history: { replaceState() {} }, console: { warn() {}, error() {}, log() {} } };
    vm.runInNewContext(SRC, { window, localStorage, navigator: window.navigator, console: window.console, Intl, Date });
    if (withRu) window.TcI18n.LANGS.push({ ...RU_LANG });
    return window.TcI18n;
}

// ---- 10б: inline-«ховалка» ховає сторінку лише для відомої мови ----
function hiderScript(file) {
    const html = read(file);
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((s) => s.includes('i18n-loading'));
    assert.equal(scripts.length, 1, file + ': рівно один inline-скрипт ховалки');
    return scripts[0];
}
function runHider(file, { path, stored = null, app = null }) {
    const classes = new Set();
    const timers = [];
    const d = { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c) }, getAttribute: (n) => (n === 'data-app' ? app : null) };
    const ctx = {
        document: { documentElement: d }, location: { pathname: path },
        localStorage: { getItem: () => stored }, setTimeout: (fn, ms) => timers.push([fn, ms]),
    };
    vm.runInNewContext(hiderScript(file), ctx);
    return { hidden: classes.has('i18n-loading'), timers, release: () => timers.forEach(([fn]) => fn()), classes };
}

test('ховалка: коди мов у всіх сторінках однакові й збігаються з LANGS рантайму (без uk)', () => {
    const live = [...SRC.match(/var LANGS = \[([\s\S]*?)\];/)[1].matchAll(/code: '([a-z]{2})'/g)].map((m) => m[1]).filter((c) => c !== 'uk').sort();
    for (const file of PAGES) {
        const m = /\/\^\(\?:([a-z|]+)\)\$\/\.test\(l\)/.exec(hiderScript(file));
        assert.ok(m, file + ': перевірка за списком відомих мов');
        assert.deepEqual(m[1].split('|').sort(), live, file + ': ховалка знає рівно мови з LANGS без uk (en, ru)');
    }
});

test('ховалка: невідомий tc_lang (xx) і невідомий префікс /xx/ не ховають вміст; uk і порожнє — теж; en — ховає на 1.5 с', () => {
    for (const file of PAGES) {
        for (const c of [{ path: '/', stored: 'xx' }, { path: '/xx/', stored: null }, { path: '/xx/kontrol-plus', stored: 'en' }, { path: '/', stored: 'uk' }, { path: '/', stored: null }, { path: '/', stored: 'EN-gb' }, { path: '/', stored: 'zz-ZZ' }]) {
            const r = runHider(file, c);
            assert.equal(r.hidden, false, file + ' ' + JSON.stringify(c));
        }
        const en = runHider(file, { path: '/en/', stored: null });
        assert.equal(en.hidden, true, file + ': /en/ ховає');
        assert.equal(en.timers[0][1], 1500);
        en.release();
        assert.equal(en.classes.has('i18n-loading'), false, file + ': fail-open через 1.5 с');
        assert.equal(runHider(file, { path: '/', stored: 'en' }).hidden, true, file + ': tc_lang=en ховає');
        const ru = runHider(file, { path: '/ru/', stored: null });
        assert.equal(ru.hidden, true, file + ': /ru/ ховає (ru-3a)');
        assert.equal(ru.timers[0][1], 1500);
        ru.release();
        assert.equal(ru.classes.has('i18n-loading'), false, file + ': fail-open через 1.5 с і для ru');
        assert.equal(runHider(file, { path: '/', stored: 'ru' }).hidden, true, file + ': tc_lang=ru ховає');
        assert.equal(runHider(file, { path: '/ru/kontrol-plus', stored: 'xx' }).hidden, true, file + ': префікс /ru/ сильніший за невідомий tc_lang');
        assert.equal(runHider(file, { path: '/', stored: 'xx' }).hidden, false, file + ': xx не ховає');
    }
    // У застосунку Контроль+ ховалка не діє взагалі.
    assert.equal(runHider('404.html', { path: '/en/', app: 'kp' }).hidden, false);
});

// ---- 10а: запасний варіант зняття префікса мови ----
test('index.html: префікс мови знімається і без TcI18n.pathLang (регулярний вираз за відомими кодами)', () => {
    const html = read('index.html');
    const m = /var langPrefix = window\.TcI18n && TcI18n\.pathLang \? TcI18n\.pathLang\(location\.pathname\) : (\/\^[^\n]*?\/\.test\(location\.pathname\));/.exec(html);
    assert.ok(m, 'є запасний варіант без pathLang');
    assert.ok(html.includes("if (entry === 'app' && langPrefix) {"));
    const re = vm.runInNewContext(m[1].replace(/\.test\(location\.pathname\)$/, '').replace(/;$/, ''));
    for (const p of ['/en', '/en/', '/en/kontrol-plus', '/ru', '/ru/']) assert.equal(re.test(p), true, p);
    for (const p of ['/', '/entry', '/english', '/xx/', '/russia']) assert.equal(re.test(p), false, p);
    // Регулярний вираз знає коди з LANGS і найближчої ru-3.
    const codes = /\(\?:([a-z|]+)\)/.exec(m[1])[1].split('|');
    for (const c of [...SRC.match(/var LANGS = \[([\s\S]*?)\];/)[1].matchAll(/code: '([a-z]{2})'/g)].map((x) => x[1]).filter((x) => x !== 'uk')) assert.ok(codes.includes(c), c);
});

// ---- 10в: пріоритет мови ----
test('пріоритет: префікс URL > tc_lang > user_metadata.lang > uk (рантайм)', () => {
    const T = runtime({ withRu: true });
    assert.equal(T.resolveLang({ path: '/en/', stored: 'ru' }), 'en', 'префікс сильніший за tc_lang');
    assert.equal(T.resolveLang({ path: '/ru/kontrol-plus', stored: 'en' }), 'ru');
    assert.equal(T.resolveLang({ path: '/', stored: 'ru' }), 'ru', 'tc_lang без префікса');
    assert.equal(T.resolveLang({ path: '/', stored: 'xx' }), 'uk', 'невідомий tc_lang → uk');
    assert.equal(T.resolveLang({ path: '/xx/', stored: null }), 'uk');
    assert.equal(T.resolveLang({ path: '/', stored: null }), 'uk');
});

function profileLang({ path = '/', stored = null, profile }) {
    const real = runtime({ path, stored, withRu: true });
    const set = [];
    const win = {
        TcI18n: { isActive: () => true, setLang: (c, o) => set.push([c, o]), supported: real.supported, readStored: real.readStored, getLang: () => real.resolveLang({ path, stored: real.readStored() }) },
    };
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    const start = html.indexOf('function applyProfileLang(user) {');
    const end = html.indexOf('\n    }\n', start) + 6;
    assert.ok(start > 0 && end > start);
    vm.runInNewContext(html.slice(start, end) + '\napplyProfileLang(user);', { window: win, TcI18n: win.TcI18n, user: { user_metadata: { lang: profile } } });
    return JSON.parse(JSON.stringify(set));
}

test('пріоритет: мова профілю (user_metadata.lang) діє, лише коли немає ні префікса, ні дійсного tc_lang', () => {
    assert.deepEqual(profileLang({ profile: 'ru' }), [['ru', { store: true }]], 'профіль ru без префікса й tc_lang');
    assert.deepEqual(profileLang({ profile: 'en', stored: 'ru' }), [], 'tc_lang сильніший за профіль');
    assert.deepEqual(profileLang({ profile: 'ru', stored: 'uk' }), [], 'явний uk у tc_lang теж сильніший');
    assert.deepEqual(profileLang({ profile: 'ru', path: '/en/' }), [], 'префікс /en/ сильніший за профіль');
    assert.deepEqual(profileLang({ profile: 'xx' }), [], 'невідомий код профілю ігнорується');
    assert.deepEqual(profileLang({ profile: 'uk' }), [], 'uk профілю нічого не міняє');
    assert.deepEqual(profileLang({ profile: 'ru', stored: 'xx' }), [['ru', { store: true }]], 'невідомий tc_lang вибором не є — профіль діє');
});

// ---- store-screenshots.mjs --lang ru ----
test('store-screenshots.mjs: --lang ru → locale ru-RU, тека store-screenshots/ru-RU; uk і en без змін; невідома мова — помилка', async () => {
    const { shotsLang, LANGS } = await import('../apps/kontrol-plus/scripts/store-screenshots.mjs');
    const ru = shotsLang(['--lang', 'ru']);
    assert.equal(ru.lang, 'ru');
    assert.equal(ru.locale, 'ru-RU');
    assert.match(ru.outDir.replace(/\\/g, '/'), /store-screenshots\/ru-RU$/);
    assert.equal(shotsLang([]).lang, 'uk');
    assert.equal(shotsLang(['--lang', 'en']).locale, 'en-GB');
    assert.deepEqual(Object.keys(LANGS), ['uk', 'en', 'ru']);
    assert.throws(() => shotsLang(['--lang', 'xx']), /--lang/);
});
