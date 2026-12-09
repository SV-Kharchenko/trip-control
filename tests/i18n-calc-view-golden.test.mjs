// PR 1d: клієнтський рендер тексту результату з result.view. Головний доказ — uk БАЙТ-У-БАЙТ як серверні тексти з main (tests/fixtures/i18n-calc-view-uk-golden.json).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
const calc = await import('../api/calculate.js');
const { SCENARIOS, runScenario } = await import('./helpers/calc-view-scenarios.mjs');

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const runtime = read('assets/i18n/i18n.js');
const golden = JSON.parse(read('tests/fixtures/i18n-calc-view-uk-golden.json'));
const enDict = (ns) => { const out = {}; vm.runInNewContext(read('assets/i18n/en/' + ns + '.js'), { TcI18n: { register: (_l, _n, d) => Object.assign(out, d) } }); return out; };
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;

// Блок клієнтського рендера: від calcTons до кінця resultRowLabelAt
function renderBlock() {
    const start = html.indexOf('    function calcTons(value) {');
    const endMarker = '    function resultRowLabelAt(';
    const end = html.indexOf('\n    }\n', html.indexOf(endMarker)) + 7;
    assert.ok(start > 0 && end > start);
    return html.slice(start, end);
}
function context(lang) {
    const window = { navigator: { languages: [] }, localStorage: { getItem: () => null, setItem() {} }, location: { pathname: '/', hostname: 'trip-control.com' }, console, setTimeout: () => 0 };
    const ctx = vm.createContext({ window, localStorage: window.localStorage, navigator: window.navigator, console, Intl, Date });
    vm.runInContext(runtime, ctx);
    for (const ns of ['common', 'site', 'app']) window.TcI18n.register('en', ns, enDict(ns));
    window.TcI18n.setLang(lang);
    ctx.TcI18n = window.TcI18n;
    vm.runInContext(renderBlock(), ctx);
    return ctx;
}
const uk = context('uk'), en = context('en');
const call = (ctx, fn, arg) => { ctx.__arg = arg; return vm.runInContext(fn + '(__arg)', ctx); };
const plain = (r) => JSON.parse(JSON.stringify(r));

async function fresh(name) { return plain(await runScenario(calc, SCENARIOS[name])); }

test('uk БАЙТ-У-БАЙТ: для кожного сценарію клієнтський рендер із view дає ті самі рядки, що серверні тексти з main (обсяг, зворотний вантаж, подача, пальне, назви рядків, прапорець попередження)', async () => {
    const names = Object.keys(SCENARIOS);
    assert.ok(names.length >= 28);
    let compared = 0;
    for (const name of names) {
        const old = golden[name].result;
        const result = await fresh(name);
        const texts = call(uk, 'resultViewTexts', result);
        assert.ok(texts, name + ': view є');
        assert.equal(texts.volume, old.tripVolumeText, name + ': обсяг');
        assert.equal(texts.rtInfo, old.rtInfoText, name + ': зворотний вантаж');
        assert.equal(texts.rtWarning, !!old.rtWarning, name + ': прапорець попередження');
        assert.equal(texts.podacha, old.podachaText, name + ': подача');
        assert.equal(texts.fuel, old.fuelSummaryText, name + ': пальне');
        result.view.rows.forEach((row, i) => assert.equal(vm.runInContext('resultRowName(__row, "x")', Object.assign(uk, { __row: row })), old.detailedRows[i].name, name + ': рядок ' + i));
        compared += 5 + result.view.rows.length;
    }
    assert.ok(compared > 300, 'порівняно рядків: ' + compared);
});

test('en: ті самі сценарії англійською без кирилиці (крім підписів авто), розділювачі « | » і « · » та емодзі збережені, plural для ходок і авто', async () => {
    for (const name of Object.keys(SCENARIOS)) {
        const result = await fresh(name);
        const texts = call(en, 'resultViewTexts', result);
        const labels = (result.view.volume.vehicles || []).map((v) => v.label);
        const strip = (s) => labels.reduce((acc, l) => (l ? acc.split(l).join('') : acc), s);
        for (const [k, v] of Object.entries(texts)) if (typeof v === 'string') assert.equal(CYR.test(strip(v)), false, name + ' ' + k + ': ' + v);
        result.view.rows.forEach((row) => assert.equal(CYR.test(vm.runInContext('resultRowName(__row, "x")', Object.assign(en, { __row: row }))), false, name + ' ' + row.key));
        if (result.view.volume.kind === 'vehicles') {
            assert.match(texts.volume, /^By vehicle: .* \| total [\d.]+ t/, name);
            assert.match(texts.fuel, /^⛽ Fuel: \d+ trucks?, distance \d+ km \| Cost: \d+ UAH$/, name);
        }
    }
    const r = (n) => fresh(n);
    assert.equal(call(en, 'resultViewTexts', await r('golden_0')).volume, 'Haul volume: 6 runs (126 t)');
    assert.equal(call(en, 'resultViewTexts', await r('one_off')).volume, 'One-off trip volume: 44.0 t (2 trucks of 22 t each)');
    const one = await r('golden_0');
    one.view.volume.tripsCount = 1;
    assert.equal(call(en, 'resultViewTexts', one).volume, 'Haul volume: 1 run (126 t)');
    const rt = call(en, 'resultViewTexts', await r('round_trip_warning'));
    assert.match(rt.volume, /^Haul volume: 6 runs \(126 t\) \| 🔄 Round trip: 6 of 6 return runs \(126 t\)$/);
    assert.match(rt.rtInfo, /^Return runs: 6 of 6 available, 126 t \| ⚠️ Return cargo: 126 of 500 t counted — not enough trucks for the rest$/);
    assert.equal(rt.rtWarning, true);
    assert.equal(call(en, 'resultViewTexts', await r('podacha')).podacha, 'Positioning cost: ' + (await r('podacha')).view.podacha.cost + ' UAH (' + (await r('podacha')).view.podacha.km + ' km)');
    const v = call(en, 'resultViewTexts', await r('vehicles_round_trip_warning'));
    assert.equal(v.rtInfo, 'AA0001KA: Return runs: 2 of 2 available, 42 t | AA0002KA: Return runs: 2 of 2 available, 42 t | ⚠️ Return cargo: 84 of 500 t counted — not enough trucks for the rest');
    assert.equal(call(en, 'resultViewTexts', await r('vehicles_one')).fuel.startsWith('⛽ Fuel: 1 truck,'), true);
    assert.equal(vm.runInContext('resultVehicleLabel("")', en), 'Vehicle');
    assert.equal(vm.runInContext('resultVehicleLabel("AA1")', en), 'AA1');
});

test('сумісність: відповідь без view → resultViewTexts = null (клієнт бере старі поля); невідомий ключ рядка → серверний текст', async () => {
    const result = await fresh('golden_0');
    delete result.view;
    assert.equal(call(uk, 'resultViewTexts', result), null);
    assert.equal(vm.runInContext('resultRowName({ key: "nope", flags: {} }, "Серверний текст")', uk), 'Серверний текст');
    assert.equal(vm.runInContext('resultRowLabelAt({ view: { rows: [{ key: "taxes", flags: {} }] } }, 0, "x")', en), 'Taxes (FOP / VAT)');
    assert.equal(vm.runInContext('resultRowLabelAt({}, 0, "Серверний")', en), 'Серверний');
});

test('клієнт: у index.html підсумки й таблиця беруть текст із view, підпис екранується, рядок ПДВ визначається за ключем taxes, мітки попереджень — через appLabel', () => {
    assert.match(html, /const viewTexts = resultViewTexts\(result\);/);
    assert.match(html, /viewRows\[i\]\.key === 'taxes' : \/Податки\/\.test\(String\(r\.name\)\)/);
    assert.equal((html.match(/\$\{escHtml\(resultRowLabelAt\(result, i, r\.name\)\)\}/g) || []).length, 2);
    assert.equal(html.includes('<td>${r.name}'), false);
    assert.match(html, /appLabel\('warn\.' \+ item\.key, item\.label\)/);
    const labels = html.slice(html.indexOf('    const APP_LABEL = {'), html.indexOf('    const appLabelWarned'));
    const serverKeys = [...read('api/calculate.js').matchAll(/\{ key: '(\w+)', label:/g)].map((m) => m[1]);
    assert.equal(serverKeys.length, 17);
    for (const k of serverKeys) assert.ok(labels.includes("'warn." + k + "': () =>"), k);
});

test('мітки попереджень: uk збігаються з серверними label, en без кирилиці', () => {
    const server = [...read('api/calculate.js').matchAll(/\{ key: '(\w+)', label: '([^']+)'/g)];
    const labels = html.slice(html.indexOf('    const APP_LABEL = {'), html.indexOf('    const appLabelWarned'));
    const make = (lang) => {
        const ctx = context(lang);
        vm.runInContext(labels.replace('const APP_LABEL', 'var APP_LABEL') + '\nvar appLabel = (c, u) => (APP_LABEL[c] ? APP_LABEL[c]() : u);', ctx);
        return ctx;
    };
    const ukc = make('uk'), enc = make('en');
    for (const [, key, label] of server) {
        assert.equal(vm.runInContext(`appLabel('warn.${key}', 'x')`, ukc), label, key);
        assert.equal(CYR.test(vm.runInContext(`appLabel('warn.${key}', 'x')`, enc)), false, key);
    }
});
