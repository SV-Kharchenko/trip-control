// Статична перевірка класу помилок «вузол створено JS один раз, текст поставлено через TcI18n.t, а при зміні мови його ніхто не перемальовує».
// Правило (docs/i18n.md, «Вузли, створені JS»): такий вузол має отримати data-i18n / data-i18n-attr (TcI18n.bind, TcI18n.bindAttr, TcI18n.ref у будівельниках)
// або перемальовуватись у onChange (функції зі списку в TcI18n.onChange-обробнику застосунку).
//   1) ONCE_BUILDERS — функції, що виконуються один раз: прямі присвоєння перекладеного тексту вузлу (textContent / placeholder / title / aria-label / innerHTML) у них ЗАБОРОНЕНІ.
//   2) Решта функцій: прямі присвоєння дозволені, якщо функція досяжна з обробників зміни мови (appRerender, список перемальовування, opRerenderLang…).
//      Недосяжні — лише в ratchet-списку tests/fixtures/i18n-js-nodes-ratchet.json, і число рядків там може тільки спадати.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');
const RATCHET = JSON.parse(read('tests/fixtures/i18n-js-nodes-ratchet.json'));
const ONCE_BUILDERS = ['buildOnePage', 'buildCalcMenu', 'opCell', 'opMoveField', 'opAccRow', 'opLabelText', 'opLabelAttr', 'createOsmAddressField', 'createAddressAutocomplete', 'addWaypointRow'];
const ROOTS = ['appRerender', 'paintResend', 'opRerenderLang', 'rerenderCabinetLang', 'rerenderBillingLang', 'rerenderAppListsLang'];
const DIRECT = [
    /\.(?:textContent|innerText|placeholder|title|alt)\s*=\s*[^;\n]*\bTcI18n\.(?:t|tHtml|plural)\(/,
    /setAttribute\('(?:aria-label|title|placeholder|alt|data-text)',\s*[^;\n]*TcI18n\.(?:t|plural)\(/,
    /\.innerHTML\s*\+?=[^\n]*TcI18n\.(?:t|tHtml|plural)\(/,
];

function analyze() {
    const lines = html.split('\n');
    const start = lines.findIndex((l, i) => i > 6700 && /^<script>$/.test(l));
    const end = lines.findIndex((l, i) => i > start && /^<\/script>$/.test(l));
    assert.ok(start > 0 && end > start, 'основний <script> знайдено');
    const fnRe = /^    (?:async )?function (\w+)\s*\(/;
    const funcs = [];
    for (let i = start; i < end; i++) {
        const m = fnRe.exec(lines[i]);
        if (m) { if (funcs.length) funcs[funcs.length - 1].to = i; funcs.push({ name: m[1], from: i, to: end }); }
    }
    const names = new Set(funcs.map((f) => f.name));
    const hits = {};
    const calls = {};
    for (const f of funcs) {
        const text = lines.slice(f.from, f.to).join('\n');
        calls[f.name] = new Set([...text.matchAll(/\b([A-Za-z_]\w*)\s*\(/g), ...text.matchAll(/'([A-Za-z_]\w*)'/g)].map((m) => m[1]).filter((n) => names.has(n) && n !== f.name));
        for (let i = f.from; i < f.to; i++) {
            const l = lines[i];
            if (/i18n-keep/.test(l)) continue;
            if (DIRECT.some((r) => r.test(l))) (hits[f.name] ||= []).push(i + 1);
        }
    }
    // список функцій, які onChange викликає по імені
    const listAt = html.indexOf("['syncHeaderChrome', 'syncTrialBanner'");
    assert.ok(listAt > 0, 'список перемальовування в onChange знайдено');
    const listBlock = html.slice(listAt, html.indexOf("].forEach(function (name)", listAt));
    const roots = [...ROOTS, ...[...listBlock.matchAll(/'(\w+)'/g)].map((m) => m[1])].filter((n) => names.has(n));
    const seen = new Set();
    const stack = [...roots];
    while (stack.length) {
        const n = stack.pop();
        if (seen.has(n)) continue;
        seen.add(n);
        // будівельники, що виконуються один раз, не вважаються «перемальованими», навіть якщо досяжні
        if (ONCE_BUILDERS.includes(n)) continue;
        for (const c of calls[n] || []) stack.push(c);
    }
    return { names, hits, seen, lines };
}
const R = analyze();

test('будівельники, що виконуються один раз, не ставлять перекладений текст вузлам напряму (потрібні TcI18n.bind / bindAttr / data-i18n)', () => {
    for (const fn of ONCE_BUILDERS) assert.ok(R.names.has(fn), fn + ': функції немає — онови ONCE_BUILDERS');
    const bad = ONCE_BUILDERS.filter((fn) => R.hits[fn]).map((fn) => fn + ': ' + R.hits[fn].map((n) => n + ' ' + R.lines[n - 1].trim().slice(0, 110)).join(' | '));
    assert.deepEqual(bad, []);
});

test('решта функцій: пряме присвоєння перекладеного тексту дозволене лише в досяжних із обробників зміни мови; недосяжні — у ratchet-списку, що може лише спадати', () => {
    const unreachable = Object.keys(R.hits).filter((fn) => !R.seen.has(fn) && !ONCE_BUILDERS.includes(fn));
    const grew = unreachable.filter((fn) => !(fn in RATCHET) || R.hits[fn].length > RATCHET[fn]).map((fn) => fn + ' (' + R.hits[fn].length + ', дозволено ' + (RATCHET[fn] || 0) + ')');
    assert.deepEqual(grew, [], 'нові вузли, які не перемальовуються при зміні мови: додай data-i18n / TcI18n.bind або виклич перемальовування в onChange');
    const shrank = Object.keys(RATCHET).filter((fn) => (R.hits[fn] || []).length < RATCHET[fn] || (R.seen.has(fn) && R.hits[fn]));
    assert.deepEqual(shrank, [], 'ratchet можна лише зменшувати: онови tests/fixtures/i18n-js-nodes-ratchet.json (прибери виправлені функції)');
});

test('calc-menu.js: refresh() знову виставляє заголовок, aria-label навігації й підпис індикатора помилок (після зміни мови)', () => {
    const menu = read('assets/calc-menu.js');
    const refresh = menu.slice(menu.indexOf('refresh: function ()'), menu.indexOf('if (phone && phone.addEventListener)'));
    for (const key of ['app.calcmenu.title', 'app.calcmenu.nav_label', 'app.calcmenu.has_errors']) assert.ok(refresh.includes("'" + key + "'"), 'refresh() не оновлює ' + key);
    assert.match(refresh, /onMeta/, 'refresh() оновлює шапку секції (onMeta)');
});
