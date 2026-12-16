// Статична перевірка класу помилок «вузол створено JS один раз, текст поставлено через TcI18n.t / tr, а при зміні мови його ніхто не перемальовує».
// Правило (docs/i18n.md, «Вузли, створені JS»): такий вузол має отримати data-i18n / data-i18n-attr (TcI18n.bind, TcI18n.bindAttr, TcI18n.ref у будівельниках)
// або перемальовуватись в обробнику зміни мови.
// Аналіз (tests/helpers/js-nodes-scan.mjs): код проходить esbuild (коментарі зникають, вирази однорядкові), рядки й шаблони «сліпляться», тож імена у коментарях і
// текстах не рахуються. Присвоєння ловляться і прямі (`el.textContent = TcI18n.t(...)`), і через змінну (`const s = tr(...); el.title = s`), і багаторядкові.
// «Досяжність з обробника зміни мови» — по справжніх викликах/посиланнях між функціями, а не по згадці імені в рядку.
//   1) index.html, ONCE_BUILDERS — функції, що виконуються один раз: прямі присвоєння перекладеного тексту заборонені.
//   2) index.html, решта: дозволені, якщо функція досяжна з TcI18n.onChange-обробників; недосяжні — лише в ratchet (число може тільки спадати).
//   3) assets/calc-menu.js: присвоєння при побудові допустимі, якщо ключ перекладу повторно виставляє refresh().
//   4) apps/kontrol-plus/src: функція з onLangChange / createBinder-bind вважається такою, що перемальовується; решта — у ratchet (розділи з формами не перемальовуються за задумом).
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { available, blank, callRanges, findSinks, normalize, references, splitFunctions } from './helpers/js-nodes-scan.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const RATCHET = JSON.parse(read('tests/fixtures/i18n-js-nodes-ratchet.json'));
const ONCE_BUILDERS = ['buildOnePage', 'buildCalcMenu', 'opCell', 'opMoveField', 'opAccRow', 'opLabelText', 'opLabelAttr', 'createOsmAddressField', 'createAddressAutocomplete', 'addWaypointRow'];

export function analyzeSite() {
    const lines = read('index.html').split('\n');
    const start = lines.findIndex((l, i) => i > 6700 && l === '<script>');
    const end = lines.findIndex((l, i) => i > start && l === '</script>');
    assert.ok(start > 0 && end > start, 'основний <script> знайдено');
    const code = normalize(lines.slice(start + 1, end).join('\n'));
    const blanked = blank(code);
    const fns = splitFunctions(code, 0);
    const names = new Set(fns.map((f) => f.name));
    const body = (f) => code.slice(f.from, f.to);
    // змінні, що повертають перекладений текст (хелпери на кшталт appLabel) — окремо не потрібні: TRANSLATE знає основні, решта додається тут
    const hits = {};
    const refs = {};
    for (const f of fns) {
        const h = findSinks(body(f));
        if (h.length) hits[f.name] = h;
        const set = references(blanked.slice(f.from, f.to), names);
        // виклик за іменем через window[name] у списку перемальовування: ['a', 'b'].forEach(function (name) { … window[name] … })
        for (const m of body(f).matchAll(/\[((?:\s*"[\w$]+",?)+)\s*\]\.forEach\(function\s*\(name\)\s*\{[^}]*window\[name\]/g)) for (const x of m[1].matchAll(/"([\w$]+)"/g)) if (names.has(x[1])) set.add(x[1]);
        refs[f.name] = set;
    }
    const roots = new Set();
    const ranges = callRanges(blanked, 'TcI18n.onChange');
    for (const [a, b] of ranges) {
        for (const r of references(blanked.slice(a, b), names)) roots.add(r);
        for (const m of code.slice(a, b).matchAll(/\[((?:\s*"[\w$]+",?)+)\s*\]\.forEach\(function\s*\(name\)\s*\{[^}]*window\[name\]/g)) for (const x of m[1].matchAll(/"([\w$]+)"/g)) if (names.has(x[1])) roots.add(x[1]);
    }
    const seen = new Set();
    const stack = [...roots];
    while (stack.length) {
        const n = stack.pop();
        if (seen.has(n)) continue;
        seen.add(n);
        if (ONCE_BUILDERS.includes(n)) continue; // будівельник, що виконується один раз, не вважається «перемальованим», навіть якщо досяжний
        for (const c of refs[n] || []) stack.push(c);
    }
    return { names, hits, seen, roots: ranges.length };
}

// KP: функція «перемальовується», якщо в ній є справжній виклик onLangChange( або bind( / bind.repaint (createBinder).
export function analyzeModule(path, { calcMenu = false } = {}) {
    const code = normalize(read(path));
    const blanked = blank(code);
    const out = {};
    if (calcMenu) {
        const at = code.indexOf('refresh: function');
        const refresh = at > 0 ? code.slice(at, code.indexOf('\n    },', at) > 0 ? code.indexOf('\n    },', at) : at + 2500) : '';
        const hits = findSinks(code).filter((h) => { const key = /tr\("([\w.]+)"/.exec(h.text); return !(key && refresh.includes('"' + key[1] + '"')); });
        if (hits.length) out['(calc-menu)'] = hits;
        return out;
    }
    for (const f of splitFunctions(code, 0)) {
        const text = blanked.slice(f.from, f.to);
        const aware = /(?<![\w$.])onLangChange\s*\(/.test(text) || /(?<![\w$.])bind(?:\.repaint)?\s*\(/.test(text);
        const hits = findSinks(code.slice(f.from, f.to));
        if (hits.length && !aware) out[f.name] = hits;
    }
    // код поза функціями верхнього рівня
    return out;
}

const skip = !available && 'esbuild недоступний (apps/kontrol-plus/node_modules)';

test('будівельники, що виконуються один раз, не ставлять перекладений текст вузлам напряму (потрібні TcI18n.bind / bindAttr / data-i18n)', { skip }, () => {
    const R = analyzeSite();
    for (const fn of ONCE_BUILDERS) assert.ok(R.names.has(fn), fn + ': функції немає — онови ONCE_BUILDERS');
    const bad = ONCE_BUILDERS.filter((fn) => R.hits[fn]).map((fn) => fn + ': ' + R.hits[fn].map((h) => h.text).join(' | '));
    assert.deepEqual(bad, []);
});

test('обробники зміни мови знайдено, а досяжність рахується за справжніми викликами (а не за згадкою імені)', { skip }, () => {
    const R = analyzeSite();
    assert.ok(R.roots >= 2, 'TcI18n.onChange(...) знайдено');
    for (const fn of ['appRerender', 'rerenderAppListsLang', 'renderSavedTable', 'renderStudioOverview', 'repaintCurrentCalcNote', 'refreshMigrateBox']) assert.ok(R.seen.has(fn), fn + ' має бути досяжним з обробника зміни мови');
    // функція, яку згадано лише в коментарі чи рядку, не стає досяжною
    assert.equal(R.seen.has('handleAuth'), false);
});

test('index.html: пряме присвоєння перекладеного тексту дозволене лише в досяжних із обробників зміни мови; недосяжні — у ratchet-списку, що може лише спадати', { skip }, () => {
    const R = analyzeSite();
    const un = Object.keys(R.hits).filter((fn) => !R.seen.has(fn) && !ONCE_BUILDERS.includes(fn));
    const ratchet = RATCHET['index.html'];
    const grew = un.filter((fn) => !(fn in ratchet) || R.hits[fn].length > ratchet[fn]).map((fn) => fn + ' (' + R.hits[fn].length + ', дозволено ' + (ratchet[fn] || 0) + '): ' + R.hits[fn].map((h) => h.text).join(' | '));
    assert.deepEqual(grew, [], 'нові вузли, які не перемальовуються при зміні мови: додай data-i18n / TcI18n.bind або виклич перемальовування в onChange');
    const shrank = Object.keys(ratchet).filter((fn) => !un.includes(fn) || R.hits[fn].length < ratchet[fn]);
    assert.deepEqual(shrank, [], 'ratchet можна лише зменшувати: онови tests/fixtures/i18n-js-nodes-ratchet.json (прибери виправлені функції)');
});

test('assets/calc-menu.js: те, що ставить будівник меню, виставляє знову refresh() (після зміни мови)', { skip }, () => {
    const menu = read('assets/calc-menu.js');
    const refresh = menu.slice(menu.indexOf('refresh: function ()'), menu.indexOf('if (phone && phone.addEventListener)'));
    for (const key of ['app.calcmenu.title', 'app.calcmenu.nav_label', 'app.calcmenu.has_errors']) assert.ok(refresh.includes("'" + key + "'"), 'refresh() не оновлює ' + key);
    assert.match(refresh, /onMeta/, 'refresh() оновлює шапку секції (onMeta)');
    const rest = analyzeModule('assets/calc-menu.js', { calcMenu: true });
    const allowed = RATCHET['assets/calc-menu.js'] || {};
    const grew = Object.keys(rest).filter((k) => !(k in allowed) || rest[k].length > allowed[k]).map((k) => k + ': ' + rest[k].map((h) => h.text).join(' | '));
    assert.deepEqual(grew, []);
    assert.deepEqual(Object.keys(allowed).filter((k) => !(k in rest) || rest[k].length < allowed[k]), [], 'ratchet можна лише зменшувати');
});

function kpFiles(dir = 'apps/kontrol-plus/src') {
    const out = [];
    for (const e of readdirSync(new URL('../' + dir, import.meta.url), { withFileTypes: true })) {
        const p = dir + '/' + e.name;
        if (e.isDirectory()) out.push(...kpFiles(p)); else if (e.name.endsWith('.js')) out.push(p);
    }
    return out;
}

test('Контроль+ (apps/kontrol-plus/src): нові присвоєння перекладеного тексту без перемальовування при зміні мови — лише в ratchet, що може тільки спадати', { skip }, () => {
    const files = kpFiles();
    assert.ok(files.length > 20, 'модулі KP знайдено');
    const found = {};
    for (const f of files) { const r = analyzeModule(f); if (Object.keys(r).length) found[f] = r; }
    const allowed = RATCHET['apps/kontrol-plus/src'] || {};
    const flat = {};
    for (const [f, fns] of Object.entries(found)) for (const [fn, h] of Object.entries(fns)) flat[f.replace('apps/kontrol-plus/src/', '') + '::' + fn] = h;
    const grew = Object.keys(flat).filter((k) => !(k in allowed) || flat[k].length > allowed[k]).map((k) => k + ' (' + flat[k].length + ', дозволено ' + (allowed[k] || 0) + '): ' + flat[k].map((h) => h.text).join(' | '));
    assert.deepEqual(grew, [], 'нові вузли KP без перемальовування при зміні мови: використай createBinder().bind / onLangChange');
    const shrank = Object.keys(allowed).filter((k) => !(k in flat) || flat[k].length < allowed[k]);
    assert.deepEqual(shrank, [], 'ratchet можна лише зменшувати: онови tests/fixtures/i18n-js-nodes-ratchet.json');
});
