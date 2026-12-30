// Локалізація публічного сайту: версія словників у всіх HTML, hreflang і sitemap, rewrites /en/*, незмінний <html lang="uk"> в index.html,
// збірка Контроль+ копіює assets/i18n, словники en (ролі, одиниці, мета), перевірка scripts/i18n-check.mjs.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { check, template } from '../scripts/i18n-check.mjs';
import { SITE_DIRS } from '../apps/kontrol-plus/scripts/sync-site.mjs';

const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const PAGES = ['index.html', 'landing/kontrol-plus.html', 'landing/park-control.html', '404.html', 'offline.html'];
const LEGAL = readdirSync(new URL('../legal/', import.meta.url)).filter((f) => f.endsWith('.html')).map((f) => 'legal/' + f);
const i18nSrc = read('assets/i18n/i18n.js');
const VERSION = /var I18N_VERSION = '([\d-]+)'/.exec(i18nSrc)[1];

function dict(lang, ns) {
    const out = {};
    vm.runInNewContext(read('assets/i18n/' + lang + '/' + ns + '.js'), { TcI18n: { register: (_l, _n, d) => Object.assign(out, d) } });
    return out;
}

test('I18N_VERSION збігається з ?v= рантайму в усіх HTML, що його підключають (index, продукти, 404, offline, legal)', () => {
    for (const file of [...PAGES, ...LEGAL]) {
        const tags = [...read(file).matchAll(/<script src="\/assets\/i18n\/i18n\.js\?v=([\d-]+)"><\/script>/g)];
        assert.equal(tags.length, 1, file + ': один <script> i18n.js');
        assert.equal(tags[0][1], VERSION, file + ': ?v= збігається з I18N_VERSION');
    }
    // Словники вантажить рантайм за тією ж константою
    assert.match(i18nSrc, /'\/assets\/i18n\/' \+ code \+ '\/' \+ ns \+ '\.js\?v=' \+ I18N_VERSION/);
    // Рантайм у <head>, до розмітки сторінки (синхронно, без defer)
    for (const file of PAGES) {
        const html = read(file);
        const at = html.indexOf('/assets/i18n/i18n.js');
        assert.ok(at > 0 && at < html.indexOf('</head>'), file + ': у <head>');
        assert.ok(html.indexOf('i18n-loading') > 0 && html.indexOf('i18n-loading') < at, file + ': клас i18n-loading ставить inline-скрипт до рантайму');
        assert.match(html, /setTimeout\(function \(\) \{[^}]*classList\.remove\('i18n-loading'\); \}, 1500\)/, file + ': fail-open через 1500 мс');
    }
});

test('нові ресурси (assets/landing.css, product-pages.css|js) мають піднятий ?v=', () => {
    assert.match(read('index.html'), /landing\.css\?v=2026-12-08/);
    assert.match(read('index.html'), /landing\.js\?v=2026-12-08/);
    for (const f of ['landing/kontrol-plus.html', 'landing/park-control.html']) {
        assert.match(read(f), /product-pages\.js\?v=2027-01-04/);
        assert.match(read(f), /product-pages\.css\?v=2027-01-04/);
    }
});

test('<html lang="uk"> в index.html незмінний і зустрічається рівно один раз (scripts/site-html.mjs шукає його буквально)', () => {
    const html = read('index.html');
    assert.ok(html.startsWith('<!DOCTYPE html>\n<html lang="uk">\n<head>'));
    assert.equal(html.split('<html lang="uk">').length - 1, 1);
    assert.equal(/<html[^>]*data-/.test(html), false, 'статичний тег <html> без додаткових атрибутів');
});

test('hreflang uk / en / ru / x-default (у цьому порядку) у трьох публічних сторінках і canonical на українську версію', () => {
    const expect = { 'index.html': ['/', '/en', '/ru'], 'landing/kontrol-plus.html': ['/kontrol-plus', '/en/kontrol-plus', '/ru/kontrol-plus'], 'landing/park-control.html': ['/park-control', '/en/park-control', '/ru/park-control'] };
    for (const [file, [uk, en, ru]] of Object.entries(expect)) {
        const html = read(file);
        assert.ok(html.includes('<link rel="alternate" hreflang="uk" href="https://trip-control.com' + uk + '">'), file);
        assert.ok(html.includes('<link rel="alternate" hreflang="en" href="https://trip-control.com' + en + '">'), file);
        assert.ok(html.includes('<link rel="alternate" hreflang="ru" href="https://trip-control.com' + ru + '">'), file);
        assert.ok(html.includes('<link rel="alternate" hreflang="x-default" href="https://trip-control.com' + uk + '">'), file);
        assert.deepEqual([...html.matchAll(/<link rel="alternate" hreflang="([^"]+)"/g)].map((m) => m[1]), ['uk', 'en', 'ru', 'x-default'], file + ': порядок alternates');
        assert.ok(html.includes('<link rel="canonical" href="https://trip-control.com' + uk + '">'), file);
        assert.match(html, /<meta name="tc-i18n-page" content="[a-z-]+">/);
    }
});

test('sitemap.xml: /en/ і /ru/ адреси й xhtml-альтернативи uk, en, ru, x-default; юридичні без альтернатив; robots.txt без змін', () => {
    const xml = read('sitemap.xml');
    assert.match(xml, /xmlns:xhtml="http:\/\/www\.w3\.org\/1999\/xhtml"/);
    for (const [uk, en, ru] of [['https://trip-control.com/', 'https://trip-control.com/en', 'https://trip-control.com/ru'], ['https://trip-control.com/kontrol-plus', 'https://trip-control.com/en/kontrol-plus', 'https://trip-control.com/ru/kontrol-plus'], ['https://trip-control.com/park-control', 'https://trip-control.com/en/park-control', 'https://trip-control.com/ru/park-control']]) {
        for (const loc of [uk, en, ru]) {
            const block = xml.slice(xml.indexOf('<loc>' + loc + '</loc>'));
            assert.ok(xml.includes('<loc>' + loc + '</loc>'), loc);
            const urlBlock = block.slice(0, block.indexOf('</url>'));
            for (const [h, href] of [['uk', uk], ['en', en], ['ru', ru], ['x-default', uk]]) assert.ok(urlBlock.includes('<xhtml:link rel="alternate" hreflang="' + h + '" href="' + href + '"/>'), loc + ' ' + h);
            assert.deepEqual([...urlBlock.matchAll(/hreflang="([^"]+)"/g)].map((m) => m[1]), ['uk', 'en', 'ru', 'x-default'], loc + ': порядок alternates');
            if (loc === ru) assert.match(urlBlock, loc.endsWith('kontrol-plus') ? /<lastmod>2026-12-18<\/lastmod>/ : loc.endsWith('park-control') ? /<lastmod>2026-12-30<\/lastmod>/ : /<lastmod>2026-12-29<\/lastmod>/, loc + ' lastmod');
        }
    }
    for (const legal of ['offer', 'privacy', 'payment-refund', 'support', 'account-deletion']) {
        const at = xml.indexOf('<loc>https://trip-control.com/' + legal + '</loc>');
        assert.ok(at > 0, legal);
        const block = xml.slice(at, xml.indexOf('</url>', at));
        assert.equal(block.includes('xhtml:link'), false, legal + ': без мовних альтернатив');
        assert.equal(xml.includes('/ru/' + legal), false, legal + ': без ru-копії');
    }
    assert.equal((xml.match(/<url>/g) || []).length, 14, '5 юридичних + 3 uk + 3 en + 3 ru');
    assert.equal(read('robots.txt').includes('/en'), false, 'robots.txt не чіпали');
    assert.equal(read('robots.txt').includes('/ru'), false, 'robots.txt не чіпали (ru)');
});

test('vercel.json: rewrites /en/* без редіректів і без нових функцій', () => {
    const cfg = JSON.parse(read('vercel.json'));
    const rw = Object.fromEntries(cfg.rewrites.map((r) => [r.source, r.destination]));
    assert.equal(rw['/en'], '/en/index.html');
    assert.equal(rw['/en/'], '/en/index.html');
    assert.equal(rw['/en/kontrol-plus'], '/en/kontrol-plus.html');
    assert.equal(rw['/en/park-control'], '/en/park-control.html');
    assert.equal(rw['/kontrol-plus'], '/landing/kontrol-plus.html', 'українські rewrites на місці');
    // Жодних редіректів за мовою; єдиний — прибирання слеша /en/ → /en (без нього /en/ була б дублем сторінки).
    assert.deepEqual(cfg.redirects.filter((r) => /^\/en/.test(r.source)).map((r) => r.source), ['/en/']);
    assert.deepEqual(Object.keys(cfg.functions).sort(), ['api/agro/sso.js', 'api/poi.js'], 'функцій не додано');
});

test('vercel.json: rewrites /ru/* як для /en/*, redirect /ru/ → /ru (308), функцій не додано', () => {
    const cfg = JSON.parse(read('vercel.json'));
    const rw = Object.fromEntries(cfg.rewrites.map((r) => [r.source, r.destination]));
    assert.equal(rw['/ru'], '/ru/index.html');
    assert.equal(rw['/ru/'], '/ru/index.html');
    assert.equal(rw['/ru/kontrol-plus'], '/ru/kontrol-plus.html');
    assert.equal(rw['/ru/park-control'], '/ru/park-control.html');
    assert.deepEqual(cfg.redirects.filter((r) => /^\/ru/.test(r.source)), [{ source: '/ru/', destination: '/ru', statusCode: 308 }]);
    assert.ok(!read('vercel.json').includes('/ru/?'), 'source "/ru/?" ламає деплой');
    assert.deepEqual(Object.keys(cfg.functions).sort(), ['api/agro/sso.js', 'api/poi.js']);
});

test('збірка Контроль+ копіює assets/i18n/** (SITE_DIRS містить assets), а рантайм там неактивний', () => {
    assert.ok(SITE_DIRS.includes('assets'));
    assert.ok(existsSync(new URL('../assets/i18n/en/site.js', import.meta.url)));
    assert.match(i18nSrc, /data-app'\) === 'kp'/);
    const kpSite = read('apps/kontrol-plus/scripts/site-html.mjs');
    assert.match(kpSite, /<html lang="uk"/, 'збірка KP шукає статичний <html lang="uk">');
});

test('словники en: ролі (Директор → Director … Логіст → Dispatcher), одиниці, мета ≤ 60 / ≤ 160, без кирилиці та російських літер', () => {
    const common = dict('en', 'common'), site = dict('en', 'site');
    assert.deepEqual({ ...common }, { ...common, 'roles.owner': 'Director', 'roles.director': 'Manager', 'roles.logist': 'Dispatcher', 'roles.repair_manager': 'Repairs manager', 'roles.requester': 'Department requester' });
    assert.equal(common['units.uah'], 'UAH');
    assert.equal(common['units.km'], 'km');
    assert.equal(common['units.l'], 'l');
    assert.equal(common['units.t'], 't');
    const meta = Object.entries(site).filter(([k]) => k.startsWith('meta.'));
    assert.ok(meta.length >= 14);
    for (const [k, v] of meta) {
        if (/\.(title|ogTitle)$/.test(k)) assert.ok(v.length <= 60, k + ' ≤ 60: ' + v.length);
        if (/\.(description|ogDescription)$/.test(k)) assert.ok(v.length <= 160, k + ' ≤ 160: ' + v.length);
    }
    for (const text of [...Object.values(common), ...Object.values(site)]) {
        assert.equal(/[А-Яа-яІіЇїЄєҐґ]/.test(JSON.stringify(text)), false, 'кирилиця в en: ' + text);
        assert.equal(/[ыэъёЫЭЪЁ]/.test(JSON.stringify(text)), false);
    }
    // Підписи ролей в українському тексті публічних сторінок збігаються з roles.* (дефолти в розмітці)
    const landing = read('index.html');
    assert.ok(landing.includes('<span data-i18n="roles.owner">Директор</span>'));
    assert.ok(landing.includes('<span data-i18n="roles.logist">Логіст</span>'));
    assert.match(read('landing/park-control.html'), /<h3 data-i18n="roles\.repair_manager">Відповідальний за ремонти<\/h3>/);
    assert.match(read('landing/park-control.html'), /<h3 data-i18n="roles\.requester">Замовник підрозділу<\/h3>/);
});

test('реєстр мов: uk, en, ru (ru увімкнена в ru-3a), теки словників — en і ru, у рантаймі немає російських літер', () => {
    assert.deepEqual([...i18nSrc.matchAll(/\{ code: '(\w+)'/g)].map((m) => m[1]), ['uk', 'en', 'ru'], 'LANGS: uk, en, ru');
    assert.equal(/code: 'be'/.test(i18nSrc), false);
    const dirs = readdirSync(new URL('../assets/i18n/', import.meta.url), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    assert.deepEqual(dirs, ['en', 'ru'], 'теки словників: en і ru (ru: common, site, app, kp)');
    assert.equal(/[ыэъёЫЭЪЁ]/.test(i18nSrc), false);
});

test('npm run i18n:check: ключі, переклади, плейсхолдери, plural-форми, whitelist — без помилок; шаблон для нової мови', () => {
    assert.equal(JSON.parse(read('package.json')).scripts['i18n:check'], 'node scripts/i18n-check.mjs');
    const { errors, keys } = check();
    assert.deepEqual(errors, []);
    assert.ok(keys.size > 700);
    const tpl = template('pl');
    assert.equal(tpl['site.upd.onovyty'], 'Оновити');
    assert.equal(tpl['auth.err.rate_limit'], 'Забагато спроб входу. Спробуйте через ~{min} хв.');
    assert.equal(Object.keys(tpl).length, keys.size);
});

test('перевірка ловить помилки: відсутній переклад, плейсхолдер, кирилиця в en, plural-форми, ы/э, невикористаний ключ', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync, cpSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const root = mkdtempSync(join(tmpdir(), 'i18n-check-'));
    const src = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
    for (const f of ['index.html', 'landing/kontrol-plus.html', 'landing/park-control.html', '404.html', 'offline.html', 'assets/landing.js', 'assets/product-pages.js', 'assets/screens-viewer.js', 'assets/cost-hints.js', 'assets/osm-geo.js', 'assets/calc-menu.js', 'assets/i18n/i18n.js']) {
        mkdirSync(join(root, f, '..'), { recursive: true });
        cpSync(join(src, f), join(root, f));
    }
    mkdirSync(join(root, 'assets/i18n/en'), { recursive: true });
    mkdirSync(join(root, 'assets/i18n/pl'), { recursive: true });
    cpSync(join(src, 'assets/i18n/en/site.js'), join(root, 'assets/i18n/en/site.js'));
    cpSync(join(src, 'assets/i18n/en/common.js'), join(root, 'assets/i18n/en/common.js'));
    cpSync(join(src, 'assets/i18n/en/app.js'), join(root, 'assets/i18n/en/app.js'));
    writeFileSync(join(root, 'assets/i18n/pl/site.js'), "TcI18n.register('pl', 'site', { 'site.upd.onovyty': 'Привіт', 'auth.err.rate_limit': 'za {minuta} min', 'unused.key': { one: 'a', other: 'b' }, 'site.upd.ie_onovlennia': 'ы' });\n");
    writeFileSync(join(root, 'assets/i18n/pl/common.js'), "TcI18n.register('pl', 'common', {});\n");
    const { errors } = check(root);
    const text = errors.join('\n');
    assert.match(text, /\[pl\] немає перекладу для «site\.head\.uviity»/);
    assert.match(text, /\[pl\] «site\.upd\.onovyty»: кирилиця в перекладі/);
    assert.match(text, /\[pl\] «auth\.err\.rate_limit»: плейсхолдери \{min\} ≠ \{minuta\}/);
    assert.match(text, /\[pl\] невикористаний ключ «unused\.key»/);
    assert.match(text, /\[pl\] «unused\.key»: немає plural-форми few/);
    assert.match(text, /\[pl\] «unused\.key»: немає plural-форми many/);
    assert.match(text, /\[pl\] «site\.upd\.ie_onovlennia»: російська літера/);
    assert.equal(/\[en\]/.test(text), false, 'англійський словник у копії коректний');
});
