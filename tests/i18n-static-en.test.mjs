// Статичні en/*.html (SEO): синхронність із джерелами, <head>, тіло, структура, rewrites, незмінність uk-сторінок, Контроль+.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { buildAll, PAGES, staleFiles } from '../scripts/i18n-build-en.mjs';
import { siteFileList } from '../apps/kontrol-plus/scripts/sync-site.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const dom = (path) => new JSDOM(read(path)).window.document;
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const ORIGIN = 'https://trip-control.com';
const urlOf = (spec) => ORIGIN + (spec.path === '/' ? '/en/' : '/en' + spec.path);

test('en/*.html синхронні з uk-сторінками і словниками; генерація детермінована', () => {
    assert.deepEqual(staleFiles(ROOT), [], 'застарілі en-файли: запусти npm run i18n:build-en');
    assert.deepEqual(buildAll(ROOT).map((p) => p.html), buildAll(ROOT).map((p) => p.html));
    assert.equal(JSON.parse(read('package.json')).scripts['i18n:build-en'], 'node scripts/i18n-build-en.mjs');
});

test('<head> en-сторінок: lang, англійські мета, self-canonical, og:locale, hreflang як в uk, маркер, словники без i18n-loading', () => {
    for (const spec of PAGES) {
        const en = dom(spec.out), uk = dom(spec.src);
        const attr = (d, s, a) => d.querySelector(s)?.getAttribute(a);
        assert.equal(en.documentElement.lang, 'en', spec.out);
        assert.ok(en.title && !CYR.test(en.title), spec.out + ' title');
        for (const s of ['meta[name="description"]', 'meta[property="og:title"]', 'meta[property="og:description"]', 'meta[name="twitter:title"]', 'meta[name="twitter:description"]']) {
            const v = attr(en, s, 'content');
            assert.ok(v && !CYR.test(v), spec.out + ' ' + s);
        }
        if (uk.querySelector('meta[property="og:image:alt"]')) assert.ok(!CYR.test(attr(en, 'meta[property="og:image:alt"]', 'content')));
        assert.equal(attr(en, 'link[rel="canonical"]', 'href'), urlOf(spec));
        assert.equal(attr(en, 'meta[property="og:url"]', 'content'), urlOf(spec));
        assert.equal(attr(en, 'meta[property="og:locale"]', 'content'), 'en_US');
        const alternates = (d) => [...d.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => l.getAttribute('hreflang') + ' ' + l.getAttribute('href'));
        assert.deepEqual(alternates(en), alternates(uk));
        assert.equal(alternates(en).length, 3);
        assert.equal(attr(en, 'meta[name="tc-i18n-static"]', 'content'), 'en');
        const head = read(spec.out).split('</head>')[0];
        assert.equal(head.includes('i18n-loading'), false, 'ніщо не ховає контент');
        const order = ['name="tc-i18n-static"', '/assets/i18n/i18n.js', '/assets/i18n/en/common.js', '/assets/i18n/en/site.js', '/assets/i18n/en/app.js'].map((s) => head.indexOf(s));
        assert.ok(order.every((at, i) => at > 0 && (!i || at > order[i - 1])), 'порядок: маркер, рантайм, словники ' + order);
    }
});

// Українське, що лишається в en-файлах поза data-i18n: значення option (канон даних), одиниці й підписи, які перемальовує JS,
// адмінка (українською за рішенням), фільтри реєстру лише для Контроль+. Список фіксований: новий нерозмічений текст валить тест.
const UNKEYED_IDS = new Set(['lp-plan-unit', 't-step-title', 't-step-kicker', 't-fx-note', 't-rate-unit', 't-idle-unit', 't-rt-unit', 't-u-toll', 't-u-border', 't-u-broker', 't-u-green', 't-u-ferry',
    'auth-invite-kicker', 'auth-login-btn', 'conv-res', 'theme-label', 'billing-banner-text', 'res-breakeven-op', 'res-income-net', 'res-margin-ton', 'res-ebitda-ton', 'fact-idle-unit',
    'admin-screen', 'adm-clients-box', 'adm-audit-box', 'registry-contract', 'registry-pay', 'billing-price-month', 'billing-price-year']);

test('тіло en-сторінок: перекладене без кирилиці; структура DOM та сама, що в uk; ресурси не змінені', () => {
    for (const spec of PAGES) {
        const en = dom(spec.out), uk = dom(spec.src);
        const shape = (d) => [...d.body.querySelectorAll('[data-i18n],[data-i18n-html],[data-i18n-attr],[id]')]
            .map((e) => [e.tagName, e.id, e.getAttribute('data-i18n'), e.getAttribute('data-i18n-html'), e.getAttribute('data-i18n-attr')].join('|'));
        assert.deepEqual(shape(en), shape(uk), spec.out);
        // data-i18n-html: словник заміняє <em> на <i> (whitelist рантайму), тому рахуємо елементи поза такими вузлами
        const count = (d) => [...d.body.querySelectorAll('*')].filter((e) => !e.parentElement.closest('[data-i18n-html]')).length;
        assert.equal(count(en), count(uk), spec.out + ': кількість елементів');
        for (const el of en.body.querySelectorAll('*')) {
            if (/^(SCRIPT|STYLE)$/.test(el.tagName)) continue;
            if (el.matches('[data-i18n],[data-i18n-html]')) assert.ok(!CYR.test(el.textContent), spec.out + ' ' + (el.getAttribute('data-i18n') || el.getAttribute('data-i18n-html')) + ': ' + el.textContent);
            for (const part of (el.getAttribute('data-i18n-attr') || '').split(';').filter(Boolean)) {
                assert.ok(!CYR.test(el.getAttribute(part.split(':')[0].trim()) || ''), spec.out + ' ' + part);
            }
            const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('');
            if (CYR.test(own) && !el.closest('[data-i18n],[data-i18n-html]') && el.tagName !== 'OPTION') {
                const id = el.closest('[id]')?.id;
                assert.ok(UNKEYED_IDS.has(id), spec.out + ': нерозмічений текст поза списком (#' + id + '): ' + own.trim());
            }
        }
        const assets = (d) => [...d.querySelectorAll('link[href^="/assets/"],script[src^="/"],img[src]')].map((e) => e.getAttribute('src') || e.getAttribute('href')).filter((s) => !s.startsWith('/assets/i18n/en/'));
        assert.deepEqual(assets(en), assets(uk), spec.out + ': шляхи ресурсів');
        for (const a of en.querySelectorAll('a[href]')) assert.equal(['/', '/kontrol-plus', '/park-control'].includes(a.getAttribute('href')), false, spec.out + ': посилання без /en/');
    }
});

test('vercel.json: /en* ведуть на статичні файли, по одному rewrite; юридичні й невідомі /en/* без rewrite; sitemap без дублів', () => {
    const rewrites = JSON.parse(read('vercel.json')).rewrites;
    assert.deepEqual(rewrites.filter((r) => /^\/en(\/|$)/.test(r.source)).map((r) => [r.source, r.destination]), [
        ['/en', '/en/index.html'], ['/en/', '/en/index.html'], ['/en/kontrol-plus', '/en/kontrol-plus.html'], ['/en/park-control', '/en/park-control.html']
    ]);
    const sitemap = read('sitemap.xml');
    for (const spec of PAGES) assert.equal(sitemap.split('<loc>' + urlOf(spec) + '</loc>').length, 2, urlOf(spec));
});

test('uk-сторінки відрізняються від main лише ?v= рантайму i18n (до мерджу цієї гілки)', (t) => {
    const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    try { git('cat-file', '-e', 'origin/main'); } catch { return t.skip('немає origin/main'); }
    try { git('cat-file', '-e', 'origin/main:en/index.html'); return t.skip('статичні en-сторінки вже в main'); } catch { /* ще не змерджено */ }
    const files = ['index.html', 'landing/kontrol-plus.html', 'landing/park-control.html', '404.html', 'offline.html',
        ...['offer', 'privacy', 'payment-refund', 'support', 'account-deletion'].map((n) => 'legal/' + n + '.html')];
    const strip = (s) => s.replace(/\r\n/g, '\n').replace(/i18n\/i18n\.js\?v=[\d-]+/g, 'i18n/i18n.js');
    for (const f of files) assert.equal(strip(read(f)), strip(git('show', 'origin/main:' + f)), f);
});

test('Контроль+: тека en/ не копіюється в збірку', () => {
    assert.deepEqual(siteFileList(ROOT).filter((f) => f.startsWith('en/')), []);
});
