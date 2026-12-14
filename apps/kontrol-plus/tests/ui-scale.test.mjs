// Масштаб інтерфейсу Контроль+ (feat/ui-scale): чиста логіка, збіг раннього скрипта в kp-entry.js із модулем, стилі й підключення.
// Браузерні перевірки — у tests/ui-scale-browser.test.mjs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import {
    DEFAULT_PREF, SCALE_MAX, SCALE_MIN, SCALE_MOBILE_MAX, SCALE_STEP, UI_SCALE_KEY, autoPref, autoScale, clampScale, effectiveScale, isMobileWidth, manualPref, parsePref, readPref, stepScale, writePref,
} from '../src/lib/ui-scale.js';
import { convertCss } from '../scripts/px-to-rem.mjs';
import { SITE_HTML, siteRemCss } from '../scripts/gen-site-rem.mjs';

const read = (file) => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const memory = (initial) => {
    const map = new Map(initial ? [[UI_SCALE_KEY, initial]] : []);
    return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => { map.set(k, String(v)); }, map };
};

test('авто-масштаб за шириною вікна: усі пороги', () => {
    const cases = [[320, 85], [1000, 85], [1279, 85], [1280, 90], [1366, 90], [1439, 90], [1440, 95], [1600, 95], [1799, 95], [1800, 100], [1920, 100], [2199, 100],
        [2200, 110], [2560, 110], [2799, 110], [2800, 120], [3840, 120]];
    for (const [width, expected] of cases) assert.equal(autoScale(width), expected, String(width));
    assert.equal(autoScale(NaN), 100);
    assert.equal(autoScale(undefined), 100);
});

test('clamp 80–130 і крок 5', () => {
    assert.deepEqual([SCALE_MIN, SCALE_MAX, SCALE_STEP], [80, 130, 5]);
    assert.equal(clampScale(50), 80);
    assert.equal(clampScale(200), 130);
    assert.equal(clampScale(80), 80);
    assert.equal(clampScale(130), 130);
    assert.equal(clampScale(97), 95);
    assert.equal(clampScale(98), 100);
    assert.equal(clampScale('110'), 110);
    assert.equal(clampScale('abc'), 100);
    assert.equal(clampScale(null), 100);
    assert.equal(stepScale(90, 1), 95);
    assert.equal(stepScale(90, -1), 85);
    assert.equal(stepScale(130, 1), 130, 'вище 130 не росте');
    assert.equal(stepScale(80, -1), 80, 'нижче 80 не падає');
});

test('kp.uiScale: читання й запис { mode, value }; нове або зіпсоване → авто', () => {
    assert.equal(UI_SCALE_KEY, 'kp.uiScale');
    assert.deepEqual(readPref(memory()), { mode: 'auto', value: 100 });
    assert.deepEqual(DEFAULT_PREF, { mode: 'auto', value: 100 });
    for (const bad of ['', 'x', '{"mode":"x","value":90}', '[]', 'null', '{"value":90}']) assert.deepEqual(parsePref(bad), { mode: 'auto', value: 100 }, bad);
    const storage = memory();
    assert.deepEqual(writePref(storage, { mode: 'manual', value: 107 }), { mode: 'manual', value: 105 });
    assert.deepEqual(JSON.parse(storage.map.get('kp.uiScale')), { mode: 'manual', value: 105 });
    assert.deepEqual(readPref(storage), { mode: 'manual', value: 105 });
    assert.deepEqual(parsePref('{"mode":"manual","value":999}'), { mode: 'manual', value: 130 });
    assert.deepEqual(parsePref('{"mode":"auto","value":90}'), { mode: 'auto', value: 90 });
    // сховище недоступне (приватний режим): без винятків
    const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    assert.deepEqual(readPref(broken), { mode: 'auto', value: 100 });
    assert.deepEqual(writePref(broken, { mode: 'manual', value: 110 }), { mode: 'manual', value: 110 });
});

test('ручна зміна вимикає «Авто», «Авто» вмикає знову; телефон завжди 100%', () => {
    let pref = autoPref(1366);
    assert.deepEqual(pref, { mode: 'auto', value: 90 });
    assert.equal(effectiveScale(pref, 1366), 90);
    pref = manualPref(stepScale(effectiveScale(pref, 1366), 1)); // клік «+»
    assert.deepEqual(pref, { mode: 'manual', value: 95 });
    assert.equal(effectiveScale(pref, 1366), 95);
    assert.equal(effectiveScale(pref, 1920), 95, 'ручне значення не залежить від ширини');
    pref = autoPref(1920); // клік «Авто»
    assert.equal(pref.mode, 'auto');
    assert.equal(effectiveScale(pref, 1920), 100);
    assert.equal(effectiveScale(pref, 2560), 110, 'авто перераховується на resize');
    assert.equal(SCALE_MOBILE_MAX, 768);
    assert.equal(isMobileWidth(767), true);
    assert.equal(isMobileWidth(768), false);
    for (const p of [{ mode: 'manual', value: 130 }, { mode: 'auto', value: 120 }]) {
        assert.equal(effectiveScale(p, 390), 100);
        assert.equal(effectiveScale(p, 767), 100);
    }
    assert.equal(effectiveScale({ mode: 'auto', value: 100 }, 768), 85, 'від 768 діє авто (<1280 → 85%)');
});

// Ранній застосунок у <head> (public/kp-entry.js, без модулів) має давати те саме, що модуль.
function runEntry(width, stored) {
    const attrs = new Map();
    const styleProps = new Map();
    const root = { style: { setProperty: (k, v) => styleProps.set(k, v), fontSize: '' }, setAttribute: (k, v) => attrs.set(k, v), getAttribute: (k) => attrs.get(k) ?? null, removeAttribute() {} };
    const win = {
        innerWidth: width, location: { search: '' },
        localStorage: { getItem: (k) => (k === 'kp.uiScale' ? stored : null) },
        sessionStorage: { getItem: () => null, setItem() {} },
    };
    win.window = win;
    const doc = { documentElement: root, referrer: '', addEventListener() {} };
    vm.runInNewContext(read('public/kp-entry.js'), { window: win, document: doc, MutationObserver: class { observe() {} disconnect() {} }, URLSearchParams, isFinite, Number, Math, JSON, String });
    return { pct: Number(attrs.get('data-ui-scale')), scale: styleProps.get('--ui-scale'), fontSize: root.style.fontSize };
}

test('kp-entry.js: ранній масштаб збігається з модулем на всіх порогах і режимах', () => {
    const widths = [320, 390, 767, 768, 1024, 1279, 1280, 1366, 1439, 1440, 1799, 1800, 1920, 2199, 2200, 2560, 2799, 2800, 3840];
    const prefs = [null, '', 'сміття', JSON.stringify({ mode: 'auto', value: 120 }), JSON.stringify({ mode: 'manual', value: 80 }), JSON.stringify({ mode: 'manual', value: 107 }),
        JSON.stringify({ mode: 'manual', value: 130 }), JSON.stringify({ mode: 'manual', value: 500 }), JSON.stringify({ mode: 'manual', value: 'x' })];
    for (const width of widths) {
        for (const stored of prefs) {
            const out = runEntry(width, stored);
            const expected = effectiveScale(readPref({ getItem: () => stored }), width);
            assert.equal(out.pct, expected, `${width} ${stored}`);
            assert.equal(out.scale, String(expected / 100));
            assert.equal(out.fontSize, 'calc(16px * var(--ui-scale))');
        }
    }
    assert.equal(runEntry(1366, null).pct, 90, 'новий користувач на 1366 — 90%');
});

test('масштаб лише через базовий font-size: без zoom, transform: scale і CSS zoom у коді масштабу', () => {
    const code = [read('src/ui-scale.js'), read('src/lib/ui-scale.js'), read('public/kp-entry.js'), read('src/kp-site-rem.css')].join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.equal(/\bzoom\b/i.test(code), false);
    assert.equal(/transform\s*:\s*scale|scale\(/.test(code), false);
    assert.match(read('src/ui-scale.js'), /fontSize = 'calc\(16px \* var\(--ui-scale\)\)'/);
});

test('контрол у шапці: підказки, лівіше «Park-Control», усім ролям, без width: 100%', () => {
    const ui = read('src/ui-scale.js');
    for (const text of ['Зменшити масштаб', 'Збільшити масштаб', 'Масштаб інтерфейсу']) {
        assert.match(ui, new RegExp(`tr\\('kpa\\.scale\\.\\w+', '${text}'\\)`), text);
    }
    assert.match(ui, /'Авто \(\{pct\}%\)', \{ pct: autoScale\(widthNow\(\)\) \}/, 'поруч з «Авто» — поточне авто-значення');
    assert.match(ui, /'Скинути \(100%\)'/);
    assert.match(ui, /min: SCALE_MIN, max: SCALE_MAX, step: SCALE_STEP/);
    const shell = read('src/shell.js');
    assert.match(shell, /h\('span', \{ class: 'kp-shell-grow' \}\), uiScale && uiScale\.el, agroTop, companyEl, bell, who\)/);
    assert.equal(/uiScale[^;\n]*(role|owner|director|logist)/.test(shell), false, 'контрол не залежить від ролі');
    const css = read('src/kp-shell.css').split('/* Масштаб інтерфейсу')[1];
    assert.ok(css);
    assert.equal(/(?<![-\w])width:\s*100%/.test(css), false, 'кнопки за шириною вмісту');
    assert.match(css, /@media \(max-width: 767px\) \{\s*body\.kp-shell-on \.kp-scale \{ display: none; \}/);
    assert.match(css, /@media \(max-width: 1199px\) \{\s*body\.kp-shell-on \.kp-scale \.kp-scale-minus, body\.kp-shell-on \.kp-scale \.kp-scale-plus \{ display: none; \}/);
});

test('друк і PDF завжди 100%: @media print повертає 16px, генерація документів масштабу не читає', () => {
    assert.match(read('src/kp-shell.css'), /@media print \{\s*html\[data-app="kp"\] \{ font-size: 16px !important; \}/);
    for (const file of fs.readdirSync(new URL('../src/lib', import.meta.url)).filter((f) => f.endsWith('.js') && f !== 'ui-scale.js')) {
        const source = read('src/lib/' + file);
        assert.equal(/ui-scale|uiScale|kp\.uiScale/.test(source), false, file);
    }
    assert.equal(/ui-scale|uiScale/.test(read('src/lib/pdf-docs.js') + read('src/lib/pdf-ttn.js') + read('src/lib/pdf-trip-sheet.js') + read('src/lib/docs-pdf-client.js')), false);
});

test('px → rem: точно (÷16), хейрлайни, рамки, тіні й медіа-запити не чіпаємо; повторний запуск нічого не міняє', () => {
    const src = '@media (max-width: 900px) { .a { padding: 24px 8px; border: 2px solid red; box-shadow: 0 8px 24px #000; margin: 1px; font-size: 13px; width: calc(100% - 232px); } }';
    const out = convertCss(src);
    assert.equal(out, '@media (max-width: 900px) { .a { padding: 1.5rem 0.5rem; border: 2px solid red; box-shadow: 0 8px 24px #000; margin: 1px; font-size: 0.8125rem; width: calc(100% - 14.5rem); } }');
    assert.equal(convertCss(out), out);
    // жодних px-розмірів ≥ 2px у converted-стилях Контроль+ (крім рамок, тіней, контурів, медіа-запитів, мобільного файлу й згенерованих копій)
    for (const file of ['crm.css', 'kp-shell.css', 'kp-registry.css', 'kp-windows.css', 'kp-dashboard.css', 'kp-report.css', 'kp-own-fleet.css', 'kp-superadmin.css', 'kp-calc.css', 'cabinet-slot.css', 'kp-win-scope.css']) {
        assert.equal(convertCss(read('src/' + file)), read('src/' + file), file + ': є непереведені px (node scripts/px-to-rem.mjs src/' + file + ')');
    }
});

test('src/kp-site-rem.css згенеровано з <style> сайту (npm run gen:site-rem), сайт не змінюється, підключено першим', () => {
    assert.equal(siteRemCss(fs.readFileSync(SITE_HTML, 'utf8')), read('src/kp-site-rem.css'), 'застарів: npm run gen:site-rem');
    const css = read('src/kp-site-rem.css');
    assert.ok(css.split('\n').length > 500);
    assert.equal(/^(?!\s*[:@}]|\s*$|\/\*|\s{3})/m.test(css.split('\n').slice(3).filter((l) => /\{/.test(l) && !/^\s*@/.test(l) && !/^\s+:where|^:where/.test(l)).join('\n')), false, 'кожен селектор під :where(html[data-app="kp"])');
    assert.equal(/@media[^{]*print/.test(css), false);
    assert.match(read('src/site-bridge.js'), /^import '\.\/kp-site-rem\.css';\nimport '\.\/crm\.css';/m);
    const pkg = JSON.parse(read('package.json'));
    assert.match(pkg.scripts.prebuild, /gen-site-rem\.mjs/);
    assert.match(pkg.scripts.predev, /gen-site-rem\.mjs/);
    const site = fs.readFileSync(SITE_HTML, 'utf8');
    assert.equal(/ui-scale|uiScale|kp\.uiScale|kp-site-rem/.test(site), false, 'index.html сайту не знає про масштаб');
});

test('без міграцій, без нових функцій, без змін оплати/CSP/vercel.json у цій фічі', () => {
    const migrations = fs.readdirSync(new URL('../../../supabase/migrations', import.meta.url));
    assert.equal(migrations.some((f) => /ui_?scale/i.test(f)), false);
    assert.equal(/ui-scale|uiScale/.test(read('vercel.json')), false);
});

test('перекриття не ламає каскад сайту: пізніше перевизначення без px переноситься разом із rem-копією', () => {
    const css = siteRemCss('<style>.a { font-size: 13px; min-width: 150px; color: red; } @media (max-width: 900px) { .a { font-size: 0; min-width: 0; } }</style>');
    assert.ok(css.indexOf('font-size: 0.8125rem') < css.indexOf('font-size: 0;'));
    assert.ok(css.indexOf('min-width: 9.375rem') < css.indexOf('min-width: 0;'));
    assert.equal(css.includes('color'), false);
});
