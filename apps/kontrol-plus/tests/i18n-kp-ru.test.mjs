// Контроль+ російською (tc_lang=ru; ru у LANGS продукту з ru-3a). Перевіряємо за зразком en: ключові екрани російською, жодної української літери у видимому тексті там,
// де рядок перекладено (рядок, що збігається з uk — дані користувача, юридичний текст чи експорт), ті самі виклики RPC, що й в uk, український файл імпорту розбирається,
// а перемикання мови туди й назад повертає DOM uk. Екран входу — з простору site (ru/site.js з ru-3a).
import fs from 'node:fs';
import vm from 'node:vm';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { CHROME_SELECTORS, kpOpen, serializeDom, snapshotScreens } from './helpers/kp-app.mjs';
import { snapshot2b1 } from './helpers/kp-screens.mjs';
import { snapshot2b2 } from './helpers/kp-docs-screens.mjs';
import { snapshot2c1 } from './helpers/kp-2c1-screens.mjs';
import { snapshot2c2 } from './helpers/kp-2c2-screens.mjs';
import { snapshot2c3 } from './helpers/kp-2c3-screens.mjs';

const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

const UK_LETTER = /[іїєґІЇЄҐ]/;
// Словник en → ru (для кліків хелперів знімків за підписом кнопки: вони знають лише uk і en).
const ROOT_DIR = new URL('../../../', import.meta.url);
function dictOf(lang, ns) {
    const dict = {};
    vm.runInNewContext(fs.readFileSync(new URL('assets/i18n/' + lang + '/' + ns + '.js', ROOT_DIR), 'utf8'), { TcI18n: { register: (_l, _n, d) => Object.assign(dict, d) } });
    return dict;
}
const RU_OF = (() => {
    const map = {};
    for (const ns of ['common', 'kp', 'app']) {
        const en = dictOf('en', ns), ru = dictOf('ru', ns);
        for (const [k, v] of Object.entries(en)) if (typeof v === 'string' && typeof ru[k] === 'string' && !(v in map)) map[v] = ru[k];
    }
    return map;
})();
// «А/A, В/B, …, І/I» — перелік українських літер у поясненні про зіставлення номерів: це не недоперекладений текст.
const LETTER_LIST = /А\/A, В\/B[^"]*Х\/X/g;
// Назви колонок українського файлу імпорту (шаблон CSV не залежить від мови інтерфейсу).
const FILE_COLUMNS = /Назва|Артикул|Одиниця|Кількість|Ціна за одиницю|Ціна|Дата|Постачальник|Примітка/g;
const strip = (l) => l.replace(/ (data-i18n[a-z-]*|onclick|onchange|oninput)="[^"]*"/g, '').trim();
const callsOf = (lines) => lines[lines.indexOf('### calls') + 1];

// Рядки, де в ru лишилась українська буква, а в uk той самий вузол інший (тобто його мали перекласти).
function leftovers(uk, ru) {
    const norm = (l) => strip(l).replace(LETTER_LIST, '').replace(FILE_COLUMNS, '');
    const same = uk.length === ru.length;
    const ukSet = new Set(uk.map(norm));
    return ru.map(norm).filter((line, i) => UK_LETTER.test(line) && (same ? norm(uk[i]) !== line : !ukSet.has(line)));
}
function compare(ukOut, ruOut, skip = ['messages']) {
    assert.deepEqual(Object.keys(ruOut), Object.keys(ukOut));
    for (const [name, lines] of Object.entries(ruOut)) {
        if (skip.includes(name)) continue;
        assert.deepEqual(leftovers(ukOut[name], lines), [], name);
        if (lines.includes('### calls')) assert.equal(callsOf(lines), callsOf(ukOut[name]), 'calls: ' + name);
    }
}
const text = (out, name) => out[name].join('\n');
const has = (out, name, ...words) => { for (const word of words) assert.ok(text(out, name).includes(word), name + ': ' + word); };

// Знімок uk і ru по черзі, по одній вкладці: дві важкі вкладки одночасно (паралельне відкриття, фоновий rAF для page.click, пам'ять) валили браузер.
async function snap(t, fn, opts, ru) {
    const page = await kpOpen(fixture, ru ? { lang: 'ru', ...opts } : { ...opts });
    if (!page) { t.skip('no playwright-core / Chromium'); return null; }
    try {
        if (ru) await page.evaluate((map) => { window.__ruOf = map; }, RU_OF);
        // Під навантаженням словники ru можуть застосуватись пізніше за 300 мс очікування kpOpen: чекаємо, доки сторінка перестане ховатись і всі три словники зареєстровано.
        if (ru) await page.waitForFunction(() => !document.documentElement.classList.contains('i18n-loading') && document.documentElement.lang === 'ru' && [...document.scripts].filter((x) => /\/i18n\/ru\//.test(x.src)).length >= 3 && document.getElementById('kp-shell-side').textContent.includes('Реестр'), null, { timeout: 60000 });
        const out = await fn(page);
        assert.equal(await page.evaluate(() => document.documentElement.lang), ru ? 'ru' : 'uk');
        return { out, errors: page.errors };
    } finally { await page.close(); }
}
async function pair(t, fn, opts = {}) {
    const uk = await snap(t, fn, opts, false);
    if (!uk) return null;
    const ru = await snap(t, fn, opts, true);
    if (!ru) return null;
    return { ukOut: uk.out, ruOut: ru.out, ru: { errors: ru.errors }, uk: { errors: uk.errors } };
}

test('ru: каркас, вхід, пейвол, помилки — російською, без українських літер', { timeout: 600000 }, async (t) => {
    const r = await pair(t, snapshotScreens);
    if (!r) return;
    const { ukOut, ruOut } = r;
    compare(ukOut, ruOut);
    has(ruOut, 'chrome', 'Обзор', 'Реестр заявок', 'Расчёт рейса', 'Документы', 'Клиенты', 'Автопарк');
    assert.ok(ruOut.errors.some((e) => /Неверный email или пароль/.test(e)), ruOut.errors.join('|'));
    assert.ok(ruOut.errors.some((e) => /Нет соединения с сервером/.test(e)));
    assert.ok(ruOut.errors.some((e) => /Показание одометра меньше предыдущего \(125[\s ]?000 км на/.test(e)), ruOut.errors.join('|'));
    has(ruOut, 'views', 'Этот раздел доступен в тарифе Контроль+');
});

test('ru: клієнти, картка, форма, реквізити, договори, реєстр, вікно заявки — російською; шаблон імпорту й файл — українські', { timeout: 600000 }, async (t) => {
    const r = await pair(t, snapshot2b1);
    if (!r) return;
    const { ukOut, ruOut } = r;
    compare(ukOut, ruOut);
    has(ruOut, 'clients', 'Клиенты', '+ Добавить клиента', 'ЕДРПОУ / ИНН', 'ФОП', 'ООО');
    assert.match(text(ruOut, 'clientsEmpty'), /Режим просмотра: менеджер видит данные организации/);
    for (const word of ['Скопировать реквизиты', 'История рейсов и ставок', 'Частично оплачен', 'Отправить на почту']) assert.ok(text(ruOut, 'clientCard').includes(word), word);
    assert.match(text(ruOut, 'clientInvalid'), /Название длиннее 200 символов/);
    assert.match(text(ruOut, 'clientInvalid'), /ЕДРПОУ — 8 цифр/);
    assert.match(text(ruOut, 'clientInvalid'), /Срок оплаты — целое число от 0 до 365 дней/);
    assert.match(text(ruOut, 'contracts'), /Договор № 7 от 15\.01\.2026/);
    assert.match(text(ruOut, 'registry'), /Итого: 2/);
    assert.match(text(ruOut, 'requestWindow'), /Заявка 12/);
    const all = ruOut.messages.join('\n');
    // Шаблон CSV і назви колонок файлу — українські (імпорт і експорт не залежать від мови інтерфейсу).
    assert.match(all, /Назва;Артикул;Одиниця;Кількість;Ціна за одиницю;Дата;Постачальник;Примітка/);
    assert.match(all, /В заголовке не хватает колонок: Назва, Кількість, Ціна за одиницю\./);
    assert.match(all, /Незакрытые кавычки в строке 1\./);
    assert.deepEqual(r.ru.errors, []);
});

test('ru: документи, ТТН, подорожні листи, «Інше», борги, лист на пошту — російською; документ і лист контрагенту лишаються українськими', { timeout: 600000 }, async (t) => {
    const r = await pair(t, snapshot2b2, { timezone: 'Europe/Kyiv' });
    if (!r) return;
    const { ukOut, ruOut } = r;
    compare(ukOut, ruOut);
    has(ruOut, 'listAll', 'Документы', 'Путевые листы', 'Просрочен');
    has(ruOut, 'cardInvoice', 'Скачать PDF', 'Оплаты');
    has(ruOut, 'email', 'Отправить на почту');
    assert.deepEqual(r.ru.errors, []);
});

test('ru: дашборд, автопарк, водії, GPS, статистика, звіт — російською; CSV звіту — українською', { timeout: 600000 }, async (t) => {
    const r = await pair(t, snapshot2c1, { timezone: 'Europe/Kyiv' });
    if (!r) return;
    const { ukOut, ruOut } = r;
    compare(ukOut, ruOut);
    has(ruOut, 'dash', 'Дашборд', 'Выручка по дням', 'Просроченные оплаты');
    has(ruOut, 'cars', 'Автопарк', 'Госномер', 'Ближайшее ТО');
    has(ruOut, 'report', 'План/факт', 'Экспорт CSV');
    has(ruOut, 'gps', 'Грузовик / тягач');
    const csv = ruOut.messages.find((l) => l.startsWith('csv: '));
    for (const word of ['Логісти;', 'Рейси з фактом: Відхилення', 'Разом;']) assert.ok(csv.includes(word), word + ' | ' + csv);
    assert.ok(csv.includes('-219,9'), 'десяткова кома в експорті лишається');
    assert.deepEqual(r.ru.errors, []);
});

test('ru: ремонти, ТО, склад, вартість, імпорт, відповідальні — російською; експорти й український CSV — як в uk', { timeout: 600000 }, async (t) => {
    const r = await pair(t, snapshot2c2, { timezone: 'Europe/Kyiv' });
    if (!r) return;
    const { ukOut, ruOut } = r;
    compare(ukOut, ruOut);
    has(ruOut, 'repairs', 'Ремонты и склад', 'Стоимость за км', '+ Новый ремонт');
    has(ruOut, 'repairErrors', 'Выберите авто.', 'Опишите работы.');
    has(ruOut, 'stock', 'Стоимость склада:', 'Приход');
    has(ruOut, 'handlers', 'Ответственные за ремонты');
    // Імпорт українського CSV при російському інтерфейсі: файл розібрано, рядки в таблиці перегляду.
    has(ruOut, 'stockImportPreview', 'Oil filter', 'Brake pads', 'Новая запчасть', 'Приход к имеющейся', 'Импортировать');
    has(ruOut, 'stockImportXlsx', 'Нужен CSV');
    for (const m of ruOut.messages.filter((x) => !x.startsWith('costCsv: '))) assert.equal(UK_LETTER.test(m), false, m);
    const line = (name) => ruOut.messages.find((m) => m.startsWith(name + ': '));
    assert.ok(line('roles').includes('Ответственный за ремонты'), line('roles'));
    // Експорт вартості лишається українським.
    assert.ok(line('costCsv').includes('"Авто","Ремонтів","Запчастини, грн"') && line('costCsv').includes('"Разом"'), line('costCsv'));
    // messages у compare() пропущені навмисно (там переклад), тож порівнюємо з uk окремо: ті самі повідомлення в тому самому порядку, а експорти (csv, costCsv) — байт у байт як в uk
    const nameOf = (m) => m.slice(0, m.indexOf(': '));
    assert.deepEqual(ruOut.messages.map(nameOf), ukOut.messages.map(nameOf), 'ті самі повідомлення в тому самому порядку');
    for (const name of ['csv', 'costCsv']) assert.equal(line(name), ukOut.messages.find((m) => m.startsWith(name + ': ')), name + ': експорт не залежить від мови');
    assert.deepEqual(r.ru.errors, []);
});

test('ru: власний парк і телематика — російською; ті самі виклики RPC, що в uk; файл із українськими заголовками імпортується', { timeout: 600000 }, async (t) => {
    const r = await pair(t, snapshot2c3, { timezone: 'Europe/Kyiv' });
    if (!r) return;
    const { ukOut, ruOut } = r;
    compare(ukOut, ruOut);
    for (const [name, lines] of Object.entries(ruOut)) if (lines.includes('### calls')) assert.equal(callsOf(lines), callsOf(ukOut[name]), 'calls: ' + name);
    assert.ok(Object.values(ruOut).some((lines) => lines.includes('### calls')), 'у знімках є виклики RPC');
    has(ruOut, 'board', 'Собственный парк', 'Директор', 'Заявки', 'Поля и точки', 'Телематика', '+ Новая заявка');
    has(ruOut, 'boardEmpty', 'Нет заявок');
    has(ruOut, 'requesterList', 'Заказчик подразделения');
    assert.deepEqual(r.ru.errors, []);
});

test('ru: множина (one / few / many) — через Intl.PluralRules, без ручних правил', { timeout: 600000 }, async (t) => {
    const page = await kpOpen(fixture, { lang: 'ru' });
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const out = await page.evaluate(() => {
            const T = window.TcI18n;
            const forms = { one: 'сутки', few: 'суток', many: 'суток', other: 'суток' };
            const trips = { one: '{n} день', few: '{n} дня', many: '{n} дней', other: '{n} дня' };
            return [1, 2, 4, 5, 11, 21, 22, 25].map((n) => T.plural('app.billing.days_left', n, trips, { n }) + '|' + T.plural('app.units.days', n, forms));
        });
        assert.deepEqual(out.map((s) => s.split('|')[0]), ['остался 1 день', 'осталось 2 дня', 'осталось 4 дня', 'осталось 5 дней', 'осталось 11 дней', 'остался 21 день', 'осталось 22 дня', 'осталось 25 дней']);
        assert.equal(await page.evaluate(() => new Intl.PluralRules('ru-RU').select(3)), 'few');
    } finally { await page.close(); }
});

// Круговий обхід мови: uk → ru → uk і uk → en → uk дають DOM, ідентичний стартовому uk (еталони uk не чіпаємо).
test('перемикання мови: uk → ru → uk і uk → en → uk повертають DOM каркаса й входу до стартового uk', { timeout: 600000 }, async (t) => {
    const page = await kpOpen(fixture);
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        // Клас «on» на #tc-view-director ставить оновлення рольового інтерфейсу (currentOrgRole = owner) при будь-якій зміні мови, у т. ч. uk → uk:
        // у стартовому знімку його ще немає, після першого setLang він є й далі не змінюється — тож знімки не підчищаємо, а клас перевіряємо окремо.
        const shot = async () => await serializeDom(page, [...CHROME_SELECTORS, '#auth-screen']);
        const director = (lines) => lines.filter((l) => l.includes('id="tc-view-director"'));
        const initial = await shot();
        assert.equal(director(initial).length, 1);
        assert.equal(director(initial)[0].includes('class="on"'), false, 'до першої зміни мови клас on на #tc-view-director не стоїть');
        // Еталон — стартовий uk після нейтрального оновлення (uk → uk): повторний рендер рольового інтерфейсу (ініціали, title, email) від мови не залежить.
        await page.evaluate(() => window.TcI18n.setLang('uk', { explicit: true, noUrl: true }));
        const start = await shot();
        assert.equal(director(start)[0].includes('class="on"'), true, 'після першого оновлення рольового інтерфейсу клас on стоїть');
        assert.equal(start.filter((l) => /data-i18n|"[^"]/.test(l)).length > 20, true);
        assert.deepEqual(start.filter((l) => /^\s*"/.test(l)), initial.filter((l) => /^\s*"/.test(l)).map((l) => (l.trim() === '"Д"' ? l.replace('Д', '•') : l)), 'видимі тексти uk після оновлення ті самі, що на старті (крім ініціалів гостя)');
        for (const code of ['ru', 'en']) {
            await page.evaluate((c) => window.TcI18n.setLang(c, { explicit: true, noUrl: true }), code);
            await page.waitForFunction((c) => window.TcI18n.getLang() === c && document.documentElement.lang === c, code);
            const other = await shot();
            assert.notDeepEqual(other, start, code + ': інтерфейс має змінитись');
            if (code === 'ru') assert.ok(other.join('\n').includes('Реестр заявок'));
            await page.evaluate(() => window.TcI18n.setLang('uk', { explicit: true, noUrl: true }));
            await page.waitForFunction(() => window.TcI18n.getLang() === 'uk' && document.documentElement.lang === 'uk');
            assert.deepEqual(await shot(), start, 'uk → ' + code + ' → uk');
        }
        assert.deepEqual(page.errors, []);
    } finally { await page.close(); }
});

// Хвіст ru-2 (10д): /en і /ru без сесії й без ?preview=1 — префікс мови знімається з адреси (kp-entry.js, після переходу landing → app),
// мова з префікса лишається, ?query і #hash зберігаються, форма входу показана.
test('/en/ і /ru/ без сесії: префікс знято з адреси, мова з префікса застосована, query і hash збережені', { timeout: 600000 }, async (t) => {
    for (const [prefix, lang, word] of [['/en/', 'en', 'Overview'], ['/ru/', 'ru', 'Реестр заявок']]) {
        const page = await kpOpen(fixture, { urlPath: prefix + '?ref=x#top' });
        if (!page) { t.skip('no playwright-core / Chromium'); return; }
        try {
            const url = await page.evaluate(() => location.pathname + location.search + location.hash);
            assert.equal(url, '/?ref=x#top', prefix);
            assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-entry')), 'app');
            assert.equal(await page.evaluate(() => document.documentElement.lang), lang, prefix + ': мова з префікса');
            assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById('auth-screen')).display !== 'none'), true, prefix + ': форма входу');
            assert.ok((await page.evaluate(() => document.getElementById('kp-shell-side').textContent)).includes(word), prefix + ': ' + word);
            assert.deepEqual(page.errors, []);
        } finally { await page.close(); }
    }
});
