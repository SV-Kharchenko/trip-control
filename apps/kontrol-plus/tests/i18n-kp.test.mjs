// i18n фаза 2a: мова каркаса й вхідних екранів Контроль+, ролі, юридичні документи, храповик, лістинг Google Play.
// Незмінність української версії — i18n-kp-golden.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { checkKp, unmanagedLines } from '../../../scripts/i18n-check.mjs';
import { amountInWords } from '../src/lib/amount-words.js';
import { massInWords, placesInWords } from '../src/lib/count-words.js';
import { ttnHeading } from '../src/lib/ttn-text.js';
import { roleLabel } from '../src/shell-menu.js';
import { kpOpen, serializeDom, snapshotScreens, CHROME_SELECTORS } from './helpers/kp-app.mjs';

const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

const read = (p) => fs.readFileSync(new URL(p, new URL('../', import.meta.url)), 'utf8');
const CYR = /[А-Яа-яЄєІіЇїҐґ]/;
// Перемикач мови показує назви мов їхньою мовою — це не переклад.
// Значення атрибутів (value="фоп" — дані) не рахуємо, крім тих, що видно: title, aria-label, placeholder, alt.
const visible = (line) => (line.trim().startsWith('<') ? (line.match(/(?:title|aria-label|placeholder|alt)="[^"]*"/g) || []).join(' ') : line);
// Прихований банер запрошення заповнюється (перекладеним) текстом лише під час показу.
const cyrillic = (lines) => lines.map(visible).filter((l) => CYR.test(l.replace(/Українська|УКР|Укр|Мова|Запрошення в команду/g, '')));
function withoutSiteNodes(lines) {
    let depth = null;
    return lines.filter((line) => {
        const indent = line.length - line.trimStart().length;
        if (depth !== null && indent > depth) return false;
        depth = /id="(tc-view-switch|tc-avatar-btn|tc-user-menu)"/.test(line) ? indent : null;
        return depth === null;
    });
}
const golden = JSON.parse(read('tests/fixtures/i18n-kp-uk-golden.json'));

test('uk за замовчуванням: браузер en-US без вибору мови не перемикає Контроль+', async (t) => {
    const page = await kpOpen(fixture, { locale: 'en-US' });
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        assert.deepEqual(await page.evaluate(() => [TcI18n.getLang(), document.documentElement.lang]), ['uk', 'uk']);
        assert.deepEqual(await serializeDom(page, ['#auth-screen']), golden.login);
    } finally { await page.close(); }
});

for (const [name, opts] of [['tc_lang=en', { lang: 'en' }], ['шлях /en/', { urlPath: '/en/' }]]) {
    test('en через ' + name + ': каркас, вхід, реєстрація, пейвол і помилки без українських рядків', async (t) => {
        const page = await kpOpen(fixture, opts);
        if (!page) { t.skip('no playwright-core / Chromium'); return; }
        try {
            assert.equal(await page.evaluate(() => TcI18n.getLang()), 'en');
            const screens = await snapshotScreens(page);
            for (const key of Object.keys(screens)) assert.deepEqual(cyrillic(screens[key]), [], key);
            assert.match(screens.chrome.join('\n'), /"Overview"/);
            assert.deepEqual(page.errors, []);
        } finally { await page.close(); }
    });
}

test('перемикання мови без перезавантаження: каркас стає англійським і повертається в український еталон', async (t) => {
    const page = await kpOpen(fixture);
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    const set = async (lang) => {
        await page.evaluate((l) => TcI18n.setLang(l, { explicit: true }), lang);
        await page.waitForFunction((l) => TcI18n.getLang() === l, lang);
        await page.waitForTimeout(300);
    };
    try {
        await page.evaluate(() => { window.__marker = 1; });
        await set('en');
        assert.deepEqual(cyrillic(await serializeDom(page, CHROME_SELECTORS)), []);
        await set('uk');
        // Вузли самого сайту, переставлені в шапку (меню користувача, «Директор | Логіст»): їх стан виставляє перемальовування сайту.
        assert.deepEqual(withoutSiteNodes(await serializeDom(page, CHROME_SELECTORS)), withoutSiteNodes(golden.chrome));
        assert.equal(await page.evaluate(() => window.__marker), 1, 'сторінка не перезавантажувалась');
        assert.deepEqual(page.errors, []);
    } finally { await page.close(); }
});

// Фіктивний англійський рантайм: tr() бере переклад зі справжніх словників.
async function withEnglish(fn) {
    const dict = {};
    globalThis.TcI18n = { register: (lang, ns, entries) => Object.assign(dict, entries), t: (key, uk) => (key in dict ? dict[key] : uk), locale: () => 'en-GB' };
    try {
        for (const ns of ['common', 'kp']) new Function('TcI18n', read('../../assets/i18n/en/' + ns + '.js'))(globalThis.TcI18n);
        await fn();
    } finally { delete globalThis.TcI18n; }
}

test('ролі: ключі з БД мапляться на підписи uk і en', async () => {
    const roles = ['owner', 'director', 'logist', 'repair_manager', 'requester'];
    assert.deepEqual(roles.map((r) => roleLabel(r)), ['Директор', 'Менеджер', 'Логіст', 'Відповідальний за ремонти', 'Замовник підрозділу']);
    await withEnglish(() => assert.deepEqual(roles.map((r) => roleLabel(r)), ['Director', 'Manager', 'Dispatcher', 'Repairs manager', 'Department requester']));
});

test('юридичні документи лишаються українськими при англійському інтерфейсі', async () => {
    await withEnglish(() => {
        for (const text of [amountInWords(1234.5), massInWords(1500), placesInWords(3), JSON.stringify(ttnHeading({ number: '7', date: '2026-11-03' }))]) {
            assert.match(String(text), CYR, String(text));
        }
    });
});

test('храповик: модулі 2a без некерованих українських рядків; новий такий рядок ловиться', () => {
    assert.deepEqual(checkKp(), []);
    assert.equal(unmanagedLines("const a = tr('kpa.ui.x', 'Закрити');\n// коментар\nconst b = 'канон'; // i18n-keep: дані\n").length, 0);
    assert.equal(unmanagedLines("const a = 'Нова кнопка';\n").length, 1);
});

test('лістинг Google Play en-US у межах лімітів і без кирилиці та цін', () => {
    for (const [file, max] of [['title', 30], ['short-description', 80], ['full-description', 4000]]) {
        const text = read('store-listing/en-US/' + file + '.txt').replace(/\r\n/g, '\n').trim();
        assert.ok(text.length > 0 && [...text].length <= max, file + ': ' + [...text].length + ' > ' + max);
        assert.equal(CYR.test(text), false, file);
        assert.equal(/price|pricing|payment|subscription|tariff|\$|€|₴|UAH/i.test(text), false, file);
    }
});

test('/en і /en/ у Контроль+ віддають той самий index.html з тим самим CSP, що й /', () => {
    const cfg = JSON.parse(read('vercel.json'));
    for (const source of ['/en', '/en/', '/ru', '/ru/']) assert.ok(cfg.rewrites.some((r) => r.source === source && r.destination === '/index.html'), source);
    const csp = cfg.headers.filter((h) => h.headers.some((x) => x.key === 'Content-Security-Policy') && h.source !== '/(.*)');
    const matches = (path) => csp.filter((h) => new RegExp('^' + h.source + '$').test(path)).map((h) => h.source);
    for (const path of ['/en', '/en/', '/ru', '/ru/']) assert.deepEqual(matches(path), matches('/'), path);
});
