// Картка авто (Кабінет → Автопарк): поля ТЗ для ТТН Контроль+ (етап 4b) і згорнутий блок «ТО і Страхування».
// Рішення Свята від 26.10: index.html змінюється лише в картці авто / автопарку; формули й теми — без змін.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import vm from 'node:vm';
import { stripAllI18n } from './helpers/i18n-strip.mjs';

// Текст застосунку для vm-перевірок читається через stripAllI18n (повертає початкові українські рядки); рядки diff-перевірки рахуються по rawHtml.
const rawHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const html = stripAllI18n(rawHtml);

function sliceBetween(source, start, end) {
    const from = source.indexOf(start);
    const to = source.indexOf(end, from + start.length);
    assert.equal(from >= 0, true, start);
    assert.equal(to > from, true, end);
    return source.slice(from, to);
}

function fnSource(name) {
    const match = html.match(new RegExp('\\n    (async )?function ' + name + '\\([^)]*\\) \\{\\n[\\s\\S]*?\\n    \\}\\n'));
    assert.ok(match, name + ' is missing from index.html');
    return match[0];
}

const constants = sliceBetween(html, '    const FLEET_TTN_COLUMNS', '    function kyivTodayYmd(');
const context = vm.createContext({ uiPreview: false, fleetTtnReady: true, teamEsc: (v) => String(v) });
vm.runInContext(constants.replace(/\bconst /g, 'var ') + fnSource('readFleetTtn') + fnSource('fleetDocsBadge') + fnSource('fleetTtnMarkup'), context);

function card(values) {
    return { querySelector: (sel) => { const key = /data-norm="([^"]+)"/.exec(sel)[1]; return key in values ? { value: values[key] } : null; } };
}

test('the new vehicle fields are in the card form and in the select (with a fallback for a database without them)', () => {
    assert.equal(context.FLEET_TTN_COLUMNS, 'vehicle_type, trailer_make_model, length_m, width_m, height_m, tare_t, max_mass_t');
    const markup = context.fleetTtnMarkup({ vehicle_type: 'Тягач сідловий', length_m: 16.5 }, true);
    for (const key of ['vehicle_type', 'trailer_make_model', 'length_m', 'width_m', 'height_m', 'tare_t', 'max_mass_t']) {
        assert.match(markup, new RegExp('data-norm="' + key + '"'), key);
    }
    assert.match(markup, /Дані для ТТН/);
    assert.match(markup, /data-norm="length_m" min="0\.01" max="30"/);
    assert.match(markup, /data-norm="tare_t" min="0\.001" max="100"/);
    assert.doesNotMatch(context.fleetTtnMarkup({}, true), / disabled/);
    assert.match(context.fleetTtnMarkup({}, false), / disabled/, 'read-only for everyone but the owner (director included)');
    context.fleetTtnReady = false;
    assert.equal(context.fleetTtnMarkup({}, true), '', 'no fields until the database has the columns');
    context.fleetTtnReady = true;
    assert.match(fnSource('fleetNormMarkup'), /\+ fleetTtnMarkup\(vehicle, owner\);/);
    const load = fnSource('loadFleetVehicles');
    assert.match(load, /\.select\(FLEET_COLUMNS \+ ', ' \+ FLEET_TTN_COLUMNS\)/);
    assert.match(load, /fleetTtnReady = !error;/);
    assert.match(load, /select\(FLEET_COLUMNS\)\.order\('label'\)/, 'fallback without the new columns');
    assert.match(load, /select\(FLEET_DOC_COLUMNS\)/, 'the old fallback stays');
    assert.match(fnSource('saveFleetVehicle'), /\.select\(fleetTtnReady \? FLEET_COLUMNS \+ ', ' \+ FLEET_TTN_COLUMNS : FLEET_COLUMNS\)/);
    assert.match(fnSource('readFleetNorms'), /const ttn = readFleetTtn\(card\);/);
});

test('vehicle fields: empty → null, > 0 and within the database limits, tare below the maximum mass', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(context.readFleetTtn(card({ vehicle_type: ' Тягач ', trailer_make_model: '', length_m: '16.5', width_m: '2,55', height_m: '', tare_t: '15.75', max_mass_t: '40' })))),
        { ok: true, values: { vehicle_type: 'Тягач', trailer_make_model: null, length_m: 16.5, width_m: 2.55, height_m: null, tare_t: 15.75, max_mass_t: 40 } });
    for (const [values, re] of [
        [{ length_m: '0' }, /Довжина/], [{ width_m: '-1' }, /Ширина/], [{ height_m: '31' }, /Висота/], [{ tare_t: '101' }, /Тара/],
        [{ max_mass_t: '0' }, /Макс/], [{ tare_t: '40', max_mass_t: '40' }, /меншою/], [{ vehicle_type: 'т'.repeat(101) }, /Тип ТЗ/], [{ length_m: 'abc' }, /Довжина/],
    ]) {
        const out = context.readFleetTtn(card(values));
        assert.equal(out.ok, false, JSON.stringify(values));
        assert.match(out.error, re);
    }
    assert.match(fnSource('fleetWriteError'), /fleet_vehicles_dimensions/, 'database CHECK errors explained');
});

test('TO and insurance: a collapsed block, opened by a click, with a badge when a date is yellow / red', () => {
    assert.equal(context.fleetDocsBadge(0, 0), null);
    assert.deepEqual(JSON.parse(JSON.stringify(context.fleetDocsBadge(0, 2))), { count: 2, tone: 'soon' });
    assert.deepEqual(JSON.parse(JSON.stringify(context.fleetDocsBadge(1, 2))), { count: 3, tone: 'overdue' });
    const render = sliceBetween(html, '    function renderFleetDocs()', '    async function loadFleetVehicles()');
    assert.match(render, /Додаткова інформація про ТО і Страхування/);
    assert.match(render, /const docsOpen = fleetDocsOpenIds\[vehicle\.id\] === true;/, 'collapsed by default');
    assert.match(render, /aria-expanded="' \+ \(docsOpen \? 'true' : 'false'\)/);
    assert.match(render, /\(docsOpen \? '' : ' hidden'\) \+ '>' \+ fields \+ '<\/div>/, 'the dates (same highlight logic) live inside the block');
    assert.match(render, /tc-fleet-docs-badge is-' \+ docsBadge\.tone/);
    assert.match(render, /fleetDocsBadge\(cardOverdue, cardSoon\)/, 'the same counters as the card status');
    const toggle = fnSource('toggleFleetDocsBlock');
    assert.equal(toggle.includes('renderFleetDocs'), false, 'a click only toggles');
    assert.match(toggle, /block\.hidden = !open;/);
    assert.match(html, /#cabinet-screen \.tc-fleet-docs-badge\.is-overdue \{ color: var\(--danger\)/);
    assert.match(html, /#cabinet-screen \.tc-fleet-docs-badge\.is-soon \{ color: var\(--warning-text\)/);
    assert.match(html, /#cabinet-screen \.tc-fleet-docs\[hidden\] \{ display: none; \}/);
});

test('preview fleet data has invented vehicle fields', () => {
    const preview = sliceBetween(html, "{ id: 'preview-fleet-1', label: 'AA0001KA', make_model", "renderVehicleNormSelect();");
    assert.match(preview, /vehicle_type: 'Тягач сідловий', trailer_make_model: 'Krone SD', length_m: 16\.5, width_m: 2\.55, height_m: 4, tare_t: 15\.75, max_mass_t: 40/);
    assert.match(preview, /id: 'preview-fleet-2'[^\n]*tare_t: 7\.2, max_mass_t: 18/);
});

// Інфраструктура N мов: рядок diff належить їй, лише якщо ВЕСЬ рядок (без +/-, відступу й кінцевих пробілів) — один із шаблонів нижче: inline-скрипт
// приховування до завантаження словників, версія i18n.js, присвоєння / умова з викликом TcI18n.pathLang | supported | getLang | readStored | isActive | setLang
// (лише з простих атомів, без викликів сторонніх функцій) або коментар, що починається з відомого i18n-зачину. Згадка слова в довільному коді рядок не виправдовує.
// Версія osm-geo.js — не i18n (її бамп ідентифікується окремо за потреби), тож тут її немає.
const TC_CALL = String.raw`(?:window\.)?TcI18n\.(?:pathLang|supported|getLang|readStored|isActive|setLang)(?:\([^()]*\))?`;
// Атоми умови — лише справжні i18n-атоми (виклик TcI18n, наявність TcI18n, entry === 'app', змінні langPrefix, lang, stored); довільні змінні (ok, price, a, b) сюди не належать.
const COND_ATOM = String.raw`!?(?:entry === 'app'|langPrefix|lang|stored|window\.TcI18n|${TC_CALL})`;
// Умова мусить містити сильний i18n-атом (TcI18n, langPrefix або entry === 'app'); голі змінні lang / stored самі по собі i18n не доводять.
const COND = String.raw`(?=.*(?:TcI18n|langPrefix|entry === 'app'))${COND_ATOM}(?: (?:&&|\|\|) ${COND_ATOM})*`;
const TAIL = String.raw`(?: \/\/ [^\n]*)?`;
const I18N_INFRA_LINES = [
    // inline-«ховалка»: для відомої мови (або будь-якої не-uk у старій редакції) ховає екран на 1.5 с
    String.raw`^if \(l && (?:l !== 'uk'|\/\^\(\?:[a-z|]+\)\$\/\.test\(l\))\) \{ d\.classList\.add\('i18n-loading'\); setTimeout\(function \(\) \{ d\.classList\.remove\('i18n-loading'\); \}, 1500\); \}$`,
    // hreflang ru (ru-3b): рівно один рядок alternate з російською адресою головної, без хвоста
    String.raw`^<link rel="alternate" hreflang="ru" href="https:\/\/trip-control\.com\/ru">$`,
    // версія рантайму в підключенні
    String.raw`^<script src="\/assets\/i18n\/i18n\.js\?v=\d{4}-\d{2}-\d{2}"><\/script>$`,
    // присвоєння з викликом i18n і простим запасним варіантом
    String.raw`^(?:var|const|let) \w+ = (?:${COND}|${COND} \? ${TC_CALL} : [^;]*?)(?:\|\| '[a-z]{2}')?;${TAIL}$`,
    String.raw`^(?:var|const|let) \w+ = \(${COND}\) \|\| '[a-z]{2}';${TAIL}$`,
    String.raw`^return \(${COND}\) \|\| '[a-z]{2}';${TAIL}$`,
    // умови з i18n: if (...) return;  /  if (...) {
    String.raw`^if \(${COND}\) (?:return;|\{)${TAIL}$`,
    // коментарі з i18n-зачином
    String.raw`^(?:\/\/ |\/\* )(?:i18n: |Застосунок живе на «\/»|Мова інтерфейсу для сервера|Мова з профілю)[^\n]*?(?: \*\/)?$`,
    // «Мова вже…» / «Префікс мови…» — лише коментар, що справді про i18n (згадує TcI18n, tc_lang або LANGS)
    String.raw`^(?:\/\/ |\/\* )(?:Мова вже|Префікс мови)[^\n]*(?:TcI18n|tc_lang|LANGS)[^\n]*?(?: \*\/)?$`
].map((p) => new RegExp(p));
const diffLineText = (l) => l.replace(/^[+-]\s*/, '').trimEnd();
const isI18nInfraLine = (l) => /^[+-]/.test(l) && I18N_INFRA_LINES.some((re) => re.test(diffLineText(l)));
const I18N_INFRA_LINE = { test: isI18nInfraLine };

// Блоки картки авто й автопарку (код, CSS, прев'ю) після stripAllI18n збігаються з origin/main; формули, розрахунок і графіки не зачеплені.
function assertCardUnchanged() {
    const mainHtml = execFileSync('git', ['show', 'origin/main:index.html'], { cwd: new URL('..', import.meta.url), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).replace(/\r\n/g, '\n');
    const blocks = (src) => {
        const all = src.split('\n');
        const at = (needle, from = 0) => all.findIndex((l, i) => i >= from && l.includes(needle));
        const part = (a, b) => all.slice(a, b + 1).join('\n');
        const f0 = at('    let fleetVehicles = [];');
        const p2 = at("{ id: 'preview-fleet-2', label: 'AA0002KA', make_model");
        return [
            part(f0, f0 + 4),
            part(at('    const FLEET_DOCS = ['), at('    function showWeeklyReportText(')),
            part(at('#cabinet-screen .tc-fleet-note {'), at('#cabinet-screen .tc-fleet-actions button.is-danger') + 14),
            part(at("{ id: 'preview-fleet-1', label: 'AA0001KA', make_model"), at('renderVehicleNormSelect();', p2))
        ];
    };
    const a = blocks(stripAllI18n(mainHtml)), b = blocks(stripAllI18n(rawHtml));
    ['let fleetVehicles', 'FLEET_DOCS … showWeeklyReportText', 'CSS картки авто', 'прев’ю-фікстури'].forEach((name, i) => assert.equal(b[i], a[i], 'після stripAllI18n блок «' + name + '» збігається з origin/main'));
    for (const marker of ['function calculate(', 'computeTrip', 'renderChart(']) {
        assert.equal(rawHtml.split(marker).length, mainHtml.split(marker).length, 'кількість «' + marker + '» не змінилась');
    }
}

// Diff index.html відносно main — лише в межах картки авто / автопарку (код, CSS, прев'ю-дані).
test('index.html changes stay inside the vehicle card (formulas, themes and other screens untouched)', (t) => {
    let diff;
    try {
        execFileSync('git', ['rev-parse', '--verify', '--quiet', 'origin/main'], { cwd: new URL('..', import.meta.url) });
        diff = execFileSync('git', ['diff', '-U0', 'origin/main', '--', 'index.html'], { cwd: new URL('..', import.meta.url), encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    } catch {
        t.skip('no origin/main');
        return;
    }
    if (!diff.trim()) {
        t.skip('index.html changes already in main');
        return;
    }
    // Заміна контактного email (gmail → support@trip-control.com) не стосується картки авто.
    const changedLines = diff.split('\n').filter((l) => /^[+-](?![+-])/.test(l));
    if (changedLines.every((l) => /tripcontrol\.com@gmail\.com|support@trip-control\.com/.test(l))) return;
    // Конфіг бази з env (/api/config) замість зашитих значень — ініціалізація Supabase, а не картка авто (tests/public-config.test.mjs).
    if (changedLines.every((l) => /TC_CONFIG|SUPABASE_URL|SUPABASE_ANON_KEY|api\/config|qkfqjorzsxcajcneohoy|sb_publishable_|auth-token|const cfg = window|Адреса бази|Ключ сесії supabase-js|ref береться|Не вдалося завантажити конфігурацію|^[+-]\s*\}\s*$/.test(l))) return;
    // Перемикач мови в шапці застосунку (tests/i18n-lang-header-browser.test.mjs) і версія i18n.js — не картка авто.
    if (changedLines.every((l) => /tc-head-lang|Перемикач мови в шапці|\.tc-lang-btn|i18n\/i18n\.js\?v=|hreflang="en" href="https:\/\/trip-control\.com\/en\/?"/.test(l))) return;
    // Пункти меню «Контроль+» і «Park-Control» у шапці лендингу й версія landing.css (tests/product-pages.test.mjs) — не картка авто.
    if (changedLines.every((l) => /lp-nav-product|href="\/(kontrol-plus|park-control)"|landing\.css\?v=/.test(l))) return;
    // Пробний період Контроль+ (supabase/migrations/*_kp_full_trial.sql): тривалість тріалу 14 днів у текстах лендингу й текст банера — не картка авто.
    if (changedLines.every((l) => /14 днів|7 днів|Пробний період|Тріал: |Тріал 14 днів|trial_days|тріал 14 днів|const LEGAL_VERSION = '\d{4}-\d{2}-\d{2}';/.test(l))) return;
    // Android TWA (public/kp-entry.js → html[data-android-app="1"]): без оплати, цін і посилань на оплату / лендинг (політика Google Play) — не картка авто.
    if (changedLines.every((l) => /TWA|isAndroidApp|data-android-app|trial_day5|tc-billing-refund \{ display: none|btn\.hidden = true;|btn\.onclick = null;|text\.textContent \+= ' Керування|authScreenTwa|mainAppTwa|leaveLanding\(\);|setAttribute\('data-entry', 'app'\)|^[+-]\s*return;$|^[+-]\s*\}$/.test(l))) return;
    // Інфраструктура N мов — не картка авто; будь-який інший рядок у diff цього не проходить (див. тест нижче). Блоки картки авто при цьому мають лишитись як у main.
    if (changedLines.every((l) => I18N_INFRA_LINE.test(l))) { assertCardUnchanged(); return; }
    // Нова редакція згоди (LEGAL_VERSION, tests/legal-pages.test.mjs) — не картка авто.
    if (changedLines.every((l) => /const LEGAL_VERSION = '\d{4}-\d{2}-\d{2}';/.test(l))) return;
    const lines = rawHtml.split('\n');
    const lineOf = (needle) => lines.findIndex((l) => l.includes(needle)) + 1;
    const fleetCode = [lineOf('    let fleetVehicles = [];'), lineOf('    let fleetVehicles = [];') + 4];
    const fleetFns = [lineOf('    const FLEET_DOCS = ['), lineOf('    function showWeeklyReportText(')];
    const css = [lineOf('#cabinet-screen .tc-fleet-note {'), lineOf('#cabinet-screen .tc-fleet-actions button.is-danger') + 14];
    const preview = [lineOf("{ id: 'preview-fleet-1', label: 'AA0001KA', make_model"), lineOf("{ id: 'preview-fleet-2', label: 'AA0002KA', make_model")];
    const inside = (n) => [fleetCode, fleetFns, css, preview].some(([a, b]) => n >= a && n <= b);
    // i18n-зміни (PR 1b-1 / 1b-2): блоки картки авто й автопарку після stripAllI18n мають бути рівно такими, як у origin/main, тож змінилися лише обгортки TcI18n.t / appLabel / appDaysWord, а не текст чи логіка.
    if (/TcI18n\.(t|tHtml|plural)\(|appLabel\(|appDaysWord\(|data-i18n|X-TC-Lang/.test(diff)) {
        assertCardUnchanged();
        return;
    }
    const hunks = [...diff.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)].map((m) => [Number(m[1]), m[2] === undefined ? 1 : Number(m[2])]);
    if (diff.includes('studio-nav-history') || diff.includes('tc-f-norm') || diff.includes('tc-f-base') || diff.includes('tc-costs-line') || diff.includes('tc-kpi-bar') || diff.includes('studio-right > .tc-map-frame') || diff.includes("menuGo('fleet')") || diff.includes('calcDocButtons') || diff.includes('routeVariantLabel') || diff.includes('CABINET_REDIRECTS') || diff.includes('doc_emailed') || diff.includes('currentCalcId') || diff.includes('og-1200x630') || diff.includes('outline: 2px solid #FFD166') || diff.includes('mergeCompanySettings') || diff.includes('Відкрити контрагента') || diff.includes('cab-kp-demo') || diff.includes('registry-section') || diff.includes('window.tcKpOrgId') || diff.includes('registryFactNote') || diff.includes('registry-contract') || diff.includes('registryKpCell') || diff.includes('kpRequestInfo') || diff.includes('billingTrial()') || diff.includes('tc-delete-modal')) {
        // Інша зміна index.html (вкладка «Історія рейсів» — tests/trip-history-tab.test.mjs; калькулятор на одній сторінці — tests/calc-onepage.test.mjs; перемикачі варіантів маршруту — tests/route-switchers.test.mjs; єдиний «Особистий кабінет» — tests/director-cabinet-ui.test.mjs): картки авто вона торкатися не має.
        for (const [start, count] of hunks) {
            for (let n = start; n < start + count; n += 1) assert.ok(!inside(n) || /mergeCompanySettings|if \(merged\) companySettings = merged;/.test(lines[n - 1]), 'history-tab change touches the vehicle card at line ' + n + ': ' + lines[n - 1]);
        }
        return;
    }
    assert.ok(hunks.length > 0, 'index.html is changed');
    for (const [start, count] of hunks) {
        for (let n = start; n < start + Math.max(count, 1); n += 1) assert.ok(inside(n), 'changed line ' + n + ' is outside the vehicle card: ' + lines[n - 1]);
    }
    const removed = diff.split('\n').filter((l) => l.startsWith('-') && !l.startsWith('---'));
    for (const line of removed) {
        assert.match(line, /fleet|FLEET|tc-fleet|preview-fleet|fields \+|\.select\(FLEET_COLUMNS\)|<\/select><\/label>|'<\/div>';|let \{ data, error \}|\.select\(|\.order\('label'\)|if \(error && \/make_model/, 'removed line belongs to the vehicle card: ' + line);
    }
    for (const marker of ['function calculate(', 'data-theme', 'computeTrip', 'renderChart(']) {
        assert.equal(diff.includes(marker), false, marker + ' untouched');
    }
});

test('розпізнавання i18n-інфраструктури: лише рядки цілком; сторонні правки й «слово i18n у чужому коді» не проходять', () => {
    const infra = [
        '+    <link rel="alternate" hreflang="ru" href="https://trip-control.com/ru">',
        "+        // Мова вже визначена TcI18n.resolveLang, зберігати tc_lang не потрібно",
        "+        // Префікс мови (/en, /ru) знімає TcI18n.pathLang",
        "-        /* i18n: для англійської ховаємо публічний екран, поки не завантажились словники (fail-open 1.5 с). */",
        "+        /* i18n: для відомої мови, окрім української, ховаємо публічний екран, поки не завантажились словники */",
        "+            if (l && l !== 'uk') { d.classList.add('i18n-loading'); setTimeout(function () { d.classList.remove('i18n-loading'); }, 1500); }",
        "+            if (l && /^(?:en|ru)$/.test(l)) { d.classList.add('i18n-loading'); setTimeout(function () { d.classList.remove('i18n-loading'); }, 1500); }",
        '+    <script src="/assets/i18n/i18n.js?v=2027-01-01"></script>',
        "+        var langPrefix = window.TcI18n && TcI18n.pathLang ? TcI18n.pathLang(location.pathname) : /^\\/(?:en|ru)(?:\\/|$)/.test(location.pathname); // без рантайму",
        "-        if (entry === 'app' && window.TcI18n && TcI18n.pathLang && TcI18n.pathLang(location.pathname)) {",
        "+        if (entry === 'app' && langPrefix) {",
        "+        return (window.TcI18n && TcI18n.getLang && TcI18n.getLang()) || 'uk';",
        "+            if (!lang || !TcI18n.supported(lang)) return;",
        "+            const stored = TcI18n.readStored();",
        "+            if (stored && TcI18n.supported(stored)) return; // явний вибір сильніший",
        "-            if (TcI18n.readStored()) return;"
    ];
    for (const l of infra) assert.ok(I18N_INFRA_LINE.test(l), 'визнається i18n-інфраструктурою: ' + l);
    const foreign = [
        "+    function calculate(input) { return computeTrip(input); }",
        "+    let fleetVehicles = [];",
        "+        const rate = Number(rateEl.value) * 1.2;",
        "+    .tc-kpi-bar { display: none; }",
        "+            if (lang !== 'uk') return;",
        // слово з i18n у чужому коді / хвіст після дозволеного рядка
        "+    const x = calculate(); // i18n-loading",
        "+    const x = calculate(); i18n-loading",
        "+    <script src=\"/assets/osm-geo.js?v=2027-01-01\"></script><script>evil()</script>",
        "+    <script src=\"/assets/osm-geo.js?v=2027-01-01\" defer></script>",
        "+    <script src=\"/assets/i18n/i18n.js?v=2027-01-01\"></script><script>evil()</script>",
        "+            if (l && /^(?:en|ru)$/.test(l)) { d.classList.add('i18n-loading'); calculate(); }",
        "+        var langPrefix = TcI18n.pathLang(location.pathname); calculate();",
        "+        if (calculate() && TcI18n.supported(lang)) return;",
        "+        // розрахунок змінено",
        "+        const rate = TcI18n.getLang() === 'en' ? 1 : calculate();",
        // сторонні умови й присвоєння без i18n-атомів, коментарі-омоніми (тайна: «Мова вже», «Префікс мови»)
        "+        if (ok) return;",
        "+        if (ok) {",
        "+        const total = price;",
        "+        var x = a && b;",
        "+        return (a && b) || 'uk';",
        "+        // Мова вже була тут, розрахунок змінено",
        "+        // Префікс мови ціни в таблиці",
        "+        // Префікс мови ціни /en",
        "+        if (lang) return;",
        "+        const lang = stored;",
        "+        if (stored) {",
        "+        if (price > 0 && TcI18n.supported(lang)) return;",
        "+        if (ok && calculate) return;",
        '+    <link rel="alternate" hreflang="ru" href="https://trip-control.com/ru"><script>evil()</script>',
        '+    <link rel="alternate" hreflang="ru" href="https://evil.example/ru">',
        '+    <link rel="alternate" hreflang="de" href="https://trip-control.com/ru">'
    ];
    for (const l of foreign) assert.equal(I18N_INFRA_LINE.test(l), false, 'не i18n: ' + l);
    assert.equal([...infra, foreign[0]].every((l) => I18N_INFRA_LINE.test(l)), false, 'одна стороння правка ламає «усі рядки — i18n»');
    assert.equal([...infra, foreign[5]].every((l) => I18N_INFRA_LINE.test(l)), false, 'слово i18n-loading у чужому коді ламає «усі рядки — i18n»');
    // Рядок без +/- (контекст чи заголовок diff) не є зміною.
    assert.equal(I18N_INFRA_LINE.test('    <script src="/assets/i18n/i18n.js?v=2027-01-01"></script>'), false);
});
