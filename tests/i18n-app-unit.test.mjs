// Застосунок (PR 1b-1): підписи ролей, хелпери формату, відсутність жорстких 'uk-UA', TcI18n.href, формат ключів app.*, прибране поле coLang.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { check } from '../scripts/i18n-check.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const runtime = read('assets/i18n/i18n.js');
const enDict = (ns) => { const out = {}; vm.runInNewContext(read('assets/i18n/en/' + ns + '.js'), { TcI18n: { register: (_l, _n, d) => Object.assign(out, d) } }); return out; };

function fnSource(name) {
    const start = html.indexOf('function ' + name + '(');
    assert.ok(start >= 0, name);
    let depth = 0;
    for (let i = html.indexOf('{', start); i < html.length; i++) {
        if (html[i] === '{') depth++;
        if (html[i] === '}' && --depth === 0) return html.slice(start, i + 1);
    }
    throw new Error(name);
}
// Рантайм i18n зі словниками en у vm; повертає контекст з потрібними функціями застосунку.
function appContext(lang) {
    const window = { navigator: { languages: [] }, localStorage: { getItem: () => null, setItem() {} }, location: { pathname: '/', hostname: 'trip-control.com' }, console, setTimeout: () => 0 };
    const ctx = vm.createContext({ window, localStorage: window.localStorage, navigator: window.navigator, console, Intl, Date });
    vm.runInContext(runtime, ctx);
    const T = window.TcI18n;
    for (const ns of ['common', 'site', 'app']) T.register('en', ns, enDict(ns));
    T.setLang(lang);
    ctx.TcI18n = T;
    vm.runInContext(['roleLabel', 'appLocale', 'appNF', 'appNum', 'appDate', 'appDateTime', 'appMoney'].map(fnSource).join('\n') + "\nvar APP_UK = 'uk-UA'; var appFormatUk = 0;", ctx);
    return ctx;
}

test('підписи ролей: п’ять ролей у uk (рівно) й en, невідома роль → Логіст', () => {
    const uk = appContext('uk'), en = appContext('en');
    const roles = { owner: ['Директор', 'Director'], director: ['Менеджер', 'Manager'], logist: ['Логіст', 'Dispatcher'], repair_manager: ['Відповідальний за ремонти', 'Repairs manager'], requester: ['Замовник підрозділу', 'Department requester'] };
    for (const [role, [ukText, enText]] of Object.entries(roles)) {
        assert.equal(vm.runInContext('roleLabel(' + JSON.stringify(role) + ')', uk), ukText, role + ' uk');
        assert.equal(vm.runInContext('roleLabel(' + JSON.stringify(role) + ')', en), enText, role + ' en');
    }
    assert.equal(vm.runInContext("roleLabel('unknown')", en), 'Dispatcher');
    assert.match(fnSource('roleLabel'), /TcI18n\.t\('roles\.' \+ key/);
});

test('хелпери формату: uk → uk-UA, en → en-GB, часовий пояс Europe/Kyiv, «грн» → «UAH»', () => {
    const uk = appContext('uk'), en = appContext('en');
    const norm = (s) => String(s).replace(/[  ]/g, ' ');
    assert.equal(vm.runInContext('appLocale()', uk), 'uk-UA');
    assert.equal(vm.runInContext('appLocale()', en), 'en-GB');
    assert.equal(norm(vm.runInContext('appMoney(1234567)', uk)), '1 234 567 грн');
    assert.equal(norm(vm.runInContext('appMoney(1234567)', en)), '1,234,567 UAH');
    assert.equal(norm(vm.runInContext('appNum(1234.5, { maximumFractionDigits: 1 })', en)), '1,234.5');
    assert.equal(norm(vm.runInContext('appNum(1234.5, { maximumFractionDigits: 1 })', uk)), '1 234,5');
    const late = "'2026-12-31T22:30:00Z'";
    assert.equal(vm.runInContext('appDate(' + late + ')', en), '01/01/2027');
    assert.equal(vm.runInContext('appDate(' + late + ')', uk), '01.01.2027');
    assert.match(vm.runInContext('appDateTime(' + late + ')', en), /^01\/01\/2027, 00:30/);
    assert.equal(vm.runInContext('APP_UK', en), 'uk-UA', 'експорти лишаються українськими');
});

test("у index.html немає 'uk-UA' поза хелпером формату (APP_UK) і заглушкою рантайму", () => {
    const hits = html.split('\n').filter((l) => l.includes('uk-UA') && !/^\s*\/\//.test(l));
    assert.equal(hits.length, 1, hits.join('\n'));
    assert.match(hits[0], /var APP_UK = 'uk-UA';/);
});

test('форматований текст не парситься назад у число: «грн» береться з units.uah тієї самої мови', () => {
    const fn = fnSource('updateRouteBar');
    assert.match(fn, /const uah = TcI18n\.t\('units\.uah', 'грн'\)/);
    assert.match(fn, /profit\.indexOf\(uah\) !== -1 && profit !== '0 ' \+ uah/);
    assert.equal(/\.replace\(\/\\s\/g/.test(html), false, 'немає replace(/\\s/g) для розбору відформатованих чисел');
});

test('TcI18n.href: /, /kontrol-plus, /park-control локалізуються; uk без префікса', () => {
    const uk = appContext('uk'), en = appContext('en');
    assert.equal(vm.runInContext("TcI18n.href('/kontrol-plus')", uk), '/kontrol-plus');
    assert.equal(vm.runInContext("TcI18n.href('/kontrol-plus')", en), '/en/kontrol-plus');
    assert.equal(vm.runInContext("TcI18n.href('/')", en), '/en/');
    assert.equal(vm.runInContext("TcI18n.href('/park-control')", en), '/en/park-control');
    assert.match(html, /TcI18n\.href\('\/kontrol-plus'\)/, 'посилання «Замовити демо» у кабінеті');
});

test('ключі app.*: англійською, формат app.<область>.<елемент>, ≤ 56 символів; словник app існує і в NAMESPACES', () => {
    const app = enDict('app');
    const bad = Object.keys(app).filter((k) => !/^app\.[a-z0-9_]+(\.[A-Za-z0-9_]+)+$/.test(k) || k.length > 56);
    assert.deepEqual(bad, []);
    assert.ok(Object.keys(app).length > 400);
    assert.match(runtime, /NAMESPACES = \['common', 'site', 'app'\]/);
    assert.deepEqual(check().errors, []);
});

test('профіль компанії: поле «Мова інтерфейсу» (coLang) прибрано з форми й збереження, замість нього перемикач; колонка lang не чіпається', () => {
    assert.equal(html.includes("key: 'coLang'"), false);
    assert.equal(html.includes('byKey.coLang'), false);
    assert.match(html, /<div class="cab-lang" data-lang-switch data-lang-nourl><\/div>/);
    assert.match(html, /'<div class="cab-field" id="cabrow-uiLang">/, 'перемикач у кабінеті і на сайті, і в Контроль+');
    assert.doesNotMatch(html, /!isKP\(\) \? '<div class="cab-field" id="cabrow-uiLang">/);
    const save = fnSource('saveCabinet');
    assert.equal(/\blang\b|coLang/.test(save), false, 'збереження профілю не пише lang');
});

test('перемикач у меню користувача: без URL (data-lang-nourl), у Контроль+ не монтується', () => {
    assert.match(html, /<div class="tc-menu-lang" data-lang-switch data-lang-nourl data-lang-up><\/div>/);
    assert.match(runtime, /noUrl: nodes\[i\]\.hasAttribute\('data-lang-nourl'\)/);
    assert.match(runtime, /if \(opts\.explicit && !opts\.noUrl\) syncUrl\(\)/);
    assert.match(runtime, /opts\.explicit \|\| opts\.store\) writeStored/);
});

test('calculate(): обов\'язкові поля, банер і підказки беруть підписи через TcI18n.t у момент показу; ключі app.calc.* є в словнику', () => {
    const app = enDict('app');
    const calc = fnSource('calculate');
    const bare = calc.split('\n').filter((l) => /Підсвічено поля|Параметри змінено|Вкажи тоннаж|Результат актуальний/.test(l) && !/demoHintT\(|TcI18n\.t\(/.test(l));
    assert.deepEqual(bare, [], 'жодних голих українських рядків у calculate()');
    assert.match(calc, /missingBannerHtml\(shown\)/);
    assert.match(fnSource('missingHintHtml'), /missingLabel\(pair\)/);
    for (const k of ['req.distance', 'req.volume', 'req.leg_da', 'highlighted_fields_required', 'request_default', 'margin_ebitda_empty', 'params_changed_press', 'set_tonnage_each_car', 'result_current_recalc', 'currency_changed_press']) {
        assert.ok(app['app.calc.' + k], k);
    }
    const rerender = fnSource('appRerender');
    assert.match(rerender, /applyCalcResult\(lastExport\.result, lastExport\.payload, lastExport\.routeName, calcRequestId, true\)/);
    assert.match(rerender, /demoHintT\(lastDemoHint\.key/);
    assert.match(rerender, /missingBannerHtml/);
    assert.equal(/'invite\.err\.link', '[^']*', '/.test(html), false, 'зайвого третього аргумента в invite.err.link немає');
});

test('«Заявка»: у calculate() і formCalcSignature фіксований український літерал; показ лише через displayRouteName; експорти без нього', () => {
    assert.match(fnSource('calculate'), /canonRouteName\(document\.getElementById\('route-name'\)\.value\) \|\| 'Заявка'/);
    assert.match(fnSource('formCalcSignature'), /canonRouteName\(route && route\.value\) \|\| 'Заявка'/);
    assert.match(fnSource('historyRouteLabel'), /displayRouteName\(fields\.name\)/);
    assert.match(fnSource('applyTripInputs'), /route\.value = displayRouteName\(routeName\)/);
    assert.match(fnSource('registryRouteLabel'), /return display \? displayRouteName\(name\) : name;/);
    // Експорти беруть канон: historyRouteLabel(fields, true) і registryCellValue без display; назва реєстру на екрані — лише з display = true.
    assert.match(fnSource('historyExportRecords'), /route: historyRouteLabel\(fields, true\)/);
    assert.match(fnSource('registryRender'), /registryCellValue\(row, c\.key, true\)/);
    // Точна кількість (випадкове додавання / видалення має ловитись): визначення + 6 місць показу (1b-3 додано registryRouteLabel).
    const callSites = ['syncRouteNameDefault', 'renderOverviewIdle', 'renderOverviewSaved', 'historyRouteLabel', 'registryRouteLabel', 'applyTripInputs'];
    for (const name of callSites) {
        const body = fnSource(name);
        assert.ok(/displayRouteName\(/.test(body), 'displayRouteName( у ' + name);
    }
    assert.equal((html.match(/displayRouteName\(/g) || []).length, 1 + callSites.length);
    assert.equal(/line\('Маршрут \/ заявка', displayRouteName/.test(html), false);
    assert.match(html, /!lastExport\.preview\) \{/);
    assert.match(html, /routeName: 'preview', preview: true/);
});
