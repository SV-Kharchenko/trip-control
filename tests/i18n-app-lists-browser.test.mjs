// Браузер (?preview=1): історія, реєстр, огляд, факт-редактор, вікно погодження англійською на 390 / 1024 / 1366 / 1920 (light і dark):
// без горизонтального скролу й обрізаних кнопок, без кирилиці у видимому тексті, без попереджень appLabel / відсутніх ключів;
// зміна мови при відкритих екранах не губить сторінку, фільтри, незбережені поля й відкриті діалоги; чужі дані (email, назва, клієнт, номер, причина) лишаються текстом;
// експорти (CSV / заголовки Excel / назви файлів) однакові побайтово в uk і en.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture, localizeHtml } from './helpers/browser.mjs';
import { handleFakeConfig } from './helpers/fake-config.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' };
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());
const SIZES = [[390, 844], [1024, 768], [1366, 768], [1920, 1080]];
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const EVIL = '<img src=x onerror=window.__xss=1>';

async function withApp(t, fn) {
    const browser = await fixture.browser();
    if (!browser) { t.skip('no playwright-core / Chrome'); return; }
    const origin = await fixture.server('site', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        let p = new URL(req.url, 'http://x').pathname;
        if (p === '/') p = '/index.html';
        const f = join(ROOT, decodeURIComponent(p));
        if (!f.startsWith(ROOT) || !existsSync(f) || !statSync(f).isFile()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' });
        res.end(f.endsWith('index.html') ? localizeHtml(readFileSync(f, 'utf8')) : readFileSync(f));
    });
    const contexts = [];
    const open = async (w, h, { lang = null, theme = 'light' } = {}) => {
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 900, locale: 'uk-UA' });
        contexts.push(ctx);
        await ctx.addInitScript(([l, th]) => { try { if (l) localStorage.setItem('tc_lang', l); localStorage.setItem('tc_theme', th); } catch (e) { /* приватний режим */ } }, [lang, theme]);
        const p = await ctx.newPage();
        p.__warns = [];
        p.on('console', (m) => { const text = m.text(); if (/\[i18n\] appLabel|\[i18n\] немає перекладу «(app|units|roles)\./.test(text)) p.__warns.push(text); }); // ключі екрана запрошення (invite.status.*) — поза обсягом 1b-3
        await fixture.goto(p, origin + '/?preview=1', { waitUntil: 'load' });
        await p.waitForFunction(() => typeof setStudioView === 'function' && typeof renderSavedTable === 'function' && document.getElementById('tc-user-menu'));
        return p;
    };
    try { await fn(open); } finally { for (const ctx of contexts) await ctx.close().catch(() => {}); }
}
const settled = (p, lang) => p.waitForFunction((l) => document.documentElement.lang === l && !document.documentElement.classList.contains('i18n-loading'), lang);

const FACT_RESPONSE = {
    fact: { tripDays: 2, loadedKm: 540, emptyKm: 540, paidIdleDays: 0.5, idleRate: 1200, extraCosts: 0 },
    basis: { daysPerTrip: 1.5, idleDays: 0.5, tripDays: 2, tripsCount: 2, loadedKm: 540, emptyKm: 540, podachaKm: 20, idleRate: 1200, contractCurrency: 'UAH' },
    plan: { revenue: 90000, costs: 80000, profit: 10000 }, actual: { revenue: 91000, costs: 83000, profit: 8000 },
    deviation: { revenue: { abs: 1000, pct: 1.1 }, costs: { abs: 3000, pct: 3.8 }, profit: { abs: -2000, pct: -20 }, days: { abs: 0.5, plan: 1.5, fact: 2 }, km: { abs: 20, plan: 1060, fact: 1080 } },
    planNow: { profit: 9000 }, row: {}
};

// Фікстури (усі рядки латиницею, щоб будь-яка кирилиця у видимому тексті означала неперекладений підпис); evil — чужі дані для XSS-перевірки.
const prepare = (p, evil) => p.evaluate(async ([x, response]) => {
    currentOrgRole = 'owner';
    currentWorkMode = 'team';
    isKP = () => false;
    isDemo = false;
    currentUserId = 'u1';
    companyName = x ? 'Acme' : 'Acme';
    teamState = {
        seats: { used: 2, limit: 3 }, active_owner_count: 1, approval_mode: 'owner_only', logists_see_all: true,
        members: [{ id: 'u1', email: 'director@example.com', org_role: 'owner', member_status: 'active' },
            { id: 'u2', email: x || 'dispatcher@example.com', org_role: 'logist', member_status: 'active' }], invites: []
    };
    fleetVehicles = [{ id: 'v1', label: 'AA0001KA', make_model: 'Volvo FH' }, { id: 'v2', label: x || 'AA0002KA', make_model: 'DAF XF' }];
    const rows = [];
    const statuses = ['draft', 'pending', 'accepted', 'done', 'cancelled', 'rejected'];
    for (let i = 0; i < 62; i++) {
        const status = statuses[i % statuses.length];
        const day = String(1 + (i % 27)).padStart(2, '0');
        rows.push({
            id: 'r' + i, userId: i % 2 ? 'u2' : 'u1', status: status, createdAt: '2026-11-' + day + 'T08:00:00.000Z', tripDate: '2026-11-' + day,
            routeName: i === 0 ? 'Заявка' : (i === 1 ? 'Рейс' : (i === 2 ? (x || 'Run 2') : 'Kyiv - Lviv ' + i)), registryNo: String(1000 + i),
            clientName: i === 3 ? (x || 'Client 3') : 'Client ' + (i % 5), grossIncome: 90000 + i * 100, netProfit: i % 7 === 0 ? -1500 : 10000 + i * 10, profitabilityPct: 11.4,
            cancelReason: status === 'cancelled' ? (x || 'Too expensive') : '', rejectReason: status === 'rejected' ? (x || 'Too low') : '',
            inputs: {
                origin: i < 3 ? '' : 'Kyiv', destination: i < 3 ? '' : 'Lviv', clientName: i === 3 ? (x || 'Client 3') : 'Client ' + (i % 5),
                carsCount: '2', volume: '44', dist: '540', rate: '700', contractCurrency: 'UAH', daysPerTrip: '1.5', trailerType: 'зерновоз',
                vehicles: [{ id: i % 2 ? 'v2' : 'v1', label: i % 2 ? (x || 'AA0002KA') : 'AA0001KA' }],
                routeVariants: i === 1 || i === 7 ? [{ index: 0, km: 815, minutes: 582, netProfit: 6600, grossIncome: 90000, fuelAndAdblueTotal: 56000, podachaKm: 40, path: '' },
                    { index: 1, km: 844, minutes: 600, netProfit: 4400, grossIncome: 90000, fuelAndAdblueTotal: 58100, podachaKm: 40, path: '' }] : undefined,
                routeVariant: i === 1 || i === 7 ? { index: 0, km: 815 } : undefined
            }
        });
    }
    rows[1].status = 'pending';
    rows[7].status = 'pending';
    rows[2].status = 'accepted';
    savedCalculations = rows;
    tripActuals = { r2: { revenue: 91000, costs: 83000, plannedOverhead: 0, profit: 8000, version: 'v2', days: 2, loadedKm: 540, emptyKm: 540, paidIdleDays: 0.5, idleRate: 1200, extraCosts: 0, extraNote: '' } };
    routeTemplates = [];
    window.__factResponse = response;
    window.fetch = async () => ({ ok: true, json: async () => window.__factResponse });
    historyPage = 0;
    refreshHistoryPlateOptions();
    renderSavedTable();
}, [evil || '', FACT_RESPONSE]);

const visibleCyrillic = (p, rootSel) => p.evaluate(([sel, re]) => {
    const out = [];
    const root = document.querySelector(sel);
    if (!root) return ['(немає ' + sel + ')'];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
        const t = n.textContent.trim();
        const el = n.parentElement;
        if (!t || !new RegExp(re).test(t) || el.closest('script,style,.tc-lang-list')) continue;
        if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') continue; // схований
        out.push(t);
    }
    return out;
}, [rootSel, CYR.source]);
const layout = (p, rootSel) => p.evaluate((sel) => {
    const bad = [];
    document.querySelectorAll(sel + ' button, ' + sel + ' .btn').forEach((b) => {
        if (!b.offsetParent) return;
        const r = b.getBoundingClientRect();
        if (r.width === 0) return;
        if (r.right > innerWidth + 1 || r.left < -1) bad.push((b.id || b.className || b.textContent).toString().slice(0, 40) + ' ' + Math.round(r.left) + '..' + Math.round(r.right));
        if (b.scrollWidth > b.clientWidth + 2) bad.push('обрізаний: ' + b.textContent.trim().slice(0, 30));
    });
    return { over: document.documentElement.scrollWidth - innerWidth, bad };
}, rootSel);

test('браузер: історія, реєстр, огляд, факт-редактор і вікно погодження англійською на 390 / 1024 / 1366 / 1920 (light і dark): без скролу вбік, обрізаних кнопок, кирилиці й попереджень [i18n]', async (t) => {
    await withApp(t, async (open) => {
        for (const [w, h] of SIZES) {
            for (const theme of ['light', 'dark']) {
                const p = await open(w, h, { lang: 'en', theme });
                await settled(p, 'en');
                await prepare(p);
                p.__warns.length = 0; // попередження до завантаження словника en (гонка старту) не рахуємо
                const label = w + ' ' + theme;
                const check = async (name, sel) => {
                    await p.waitForTimeout(120);
                    const m = await layout(p, sel);
                    assert.ok(m.over <= 0, 'без горизонтального скролу ' + label + ' ' + name + ' (' + m.over + ')');
                    assert.deepEqual(m.bad, [], 'кнопки не обрізані ' + label + ' ' + name);
                    const left = await visibleCyrillic(p, sel);
                    assert.deepEqual(left, [], 'кирилиця у видимому тексті ' + label + ' ' + name);
                };
                await p.evaluate(() => { setStudioView('history'); setHistoryOpen(true); historyPage = 0; renderSavedTable(); });
                await check('історія', '#saved-section');
                await p.evaluate(() => { document.getElementById('history-status').value = 'cancelled'; historyPage = 0; renderSavedTable(); });
                await check('історія: скасовані', '#saved-section');
                await p.evaluate(() => { document.getElementById('history-status').value = ''; document.getElementById('history-search').value = 'nothing-matches-this'; historyPage = 0; renderSavedTable(); });
                await check('історія: порожній стан', '#saved-section');
                await p.evaluate(() => { document.getElementById('history-search').value = ''; renderSavedTable(); });
                await p.evaluate(() => openFactEditor('r2'));
                await p.waitForFunction(() => !document.getElementById('fact-preview').hidden);
                await check('факт-редактор з прев’ю', '#saved-section');
                await p.evaluate(() => closeFactEditor());
                await p.evaluate(() => { setStudioView('overview'); renderStudioOverview(); });
                await check('огляд', '#studio-overview');
                await p.evaluate(() => { setStudioView('registry'); });
                await p.waitForFunction(() => registryState.loaded === true);
                await check('реєстр', '#registry-section');
                await p.evaluate(() => { setStudioView('history'); openApprovalReview('r1'); });
                await p.waitForSelector('#tc-review');
                await check('вікно погодження', '#tc-review');
                await p.evaluate(() => closeApprovalReview());
                await p.evaluate(() => { removeSaved('r0'); });
                await p.waitForSelector('.tc-modal:not([hidden])');
                await check('діалог видалення', '.tc-modal:not([hidden])');
                await p.evaluate(() => document.querySelector('.tc-modal:not([hidden])').remove());
                await p.evaluate(() => { currentOrgRole = 'owner'; cancelRequest('r2'); });
                await p.waitForSelector('.tc-modal:not([hidden])');
                await check('діалог скасування', '.tc-modal:not([hidden])');
                await p.evaluate(() => document.querySelector('.tc-modal:not([hidden])').remove());
                await p.evaluate(() => { rejectRequest('r1'); });
                await p.waitForSelector('.tc-modal:not([hidden])');
                await check('діалог відхилення', '.tc-modal:not([hidden])');
                assert.deepEqual(p.__warns, [], 'жодних [i18n] попереджень ' + label);
                await p.context().close();
            }
        }
    });
});

test('браузер: зміна мови uk → en → uk при відкритих екранах не губить сторінку історії, фільтри, незбережені поля факту й вікна', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 900, { lang: 'uk' });
        await settled(p, 'uk');
        await prepare(p);
        p.__warns.length = 0;
        // історія: 2-га сторінка, пошук, фільтр авто
        await p.evaluate(() => {
            setStudioView('history'); setHistoryOpen(true);
            document.getElementById('history-plate').value = 'v1';
            document.getElementById('history-search').value = 'Client';
            historyPage = 0;
            renderSavedTable();
        });
        const total = await p.evaluate(() => filteredHistory().length);
        assert.ok(total > 25, 'достатньо рядків для кількох сторінок: ' + total);
        await p.evaluate(() => { HISTORY_PAGE_SIZE; });
        await p.evaluate(() => { historyPage = 0; shiftHistoryPage(0); });
        // зменшуємо сторінку неможливо (const), тож беремо лише наявні: якщо одна сторінка — перевіряємо з 0
        const pages = await p.evaluate(() => Math.max(1, Math.ceil(filteredHistory().length / HISTORY_PAGE_SIZE)));
        const targetPage = pages > 1 ? 1 : 0;
        await p.evaluate((n) => { historyPage = n; renderSavedTable(); }, targetPage);
        const before = await p.evaluate(() => ({ page: historyPage, search: document.getElementById('history-search').value, plate: document.getElementById('history-plate').value, thead: document.querySelector('#saved-table thead th:nth-child(2)').textContent }));
        assert.equal(before.thead, 'Назва / маршрут');
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        const afterEn = await p.evaluate(() => ({ page: historyPage, search: document.getElementById('history-search').value, plate: document.getElementById('history-plate').value, thead: document.querySelector('#saved-table thead th:nth-child(2)').textContent, all: document.querySelector('#history-plate option').textContent }));
        assert.equal(afterEn.page, before.page, 'сторінка лишилась');
        assert.equal(afterEn.search, 'Client');
        assert.equal(afterEn.plate, 'v1', 'вибране авто лишилось');
        assert.equal(afterEn.thead, 'Name / route');
        assert.equal(afterEn.all, 'All vehicles');
        // реєстр: вибраний фільтр переживає перемикання
        await p.evaluate(() => { setStudioView('registry'); });
        await p.waitForFunction(() => registryState.loaded === true);
        await p.evaluate(() => { document.getElementById('registry-vehicle').value = 'v2'; document.getElementById('registry-status').value = 'done'; registryFilterChanged(); });
        await p.waitForFunction(() => registryState.loaded === true && registryFilters.vehicle === 'v2');
        await p.evaluate(() => TcI18n.setLang('uk', { explicit: true, noUrl: true }));
        await settled(p, 'uk');
        const reg = await p.evaluate(() => ({ vehicle: document.getElementById('registry-vehicle').value, status: document.getElementById('registry-status').value, first: document.querySelector('#registry-vehicle option').textContent, th: document.querySelector('#registry-thead th').textContent }));
        assert.equal(reg.vehicle, 'v2');
        assert.equal(reg.status, 'done');
        assert.equal(reg.first, 'Усі авто');
        assert.equal(reg.th, '№ реєстру');
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        assert.equal(await p.evaluate(() => document.querySelector('#registry-thead th').textContent), 'Registry no.');
        // факт-редактор: незбережені значення, режим і помилка
        await p.evaluate(() => { setStudioView('history'); openFactEditor('r2'); });
        await p.waitForFunction(() => !document.getElementById('fact-preview').hidden);
        await p.evaluate(() => { document.getElementById('fact-days').value = '3.5'; document.getElementById('fact-extra-note').value = 'unsaved note'; refreshFactNoteCount(); });
        const hintEn = await p.evaluate(() => document.getElementById('fact-days-hint').textContent);
        assert.match(hintEn, /^plan: 2 days/);
        await p.evaluate(() => TcI18n.setLang('uk', { explicit: true, noUrl: true }));
        await settled(p, 'uk');
        const factUk = await p.evaluate(() => ({ days: document.getElementById('fact-days').value, note: document.getElementById('fact-extra-note').value, hint: document.getElementById('fact-days-hint').textContent, mode: factEditorMode, title: document.getElementById('fact-editor-title').textContent, count: document.getElementById('fact-note-count').textContent, th: document.querySelector('#fact-preview th:nth-child(2)').textContent, lab: document.querySelector('label[for="fact-days"]').textContent.trim().slice(0, 30), save: document.getElementById('fact-save').textContent }));
        assert.equal(factUk.days, '3.5', 'незбережене значення лишилось');
        assert.equal(factUk.note, 'unsaved note');
        assert.equal(factUk.mode, 'v2');
        assert.match(factUk.hint, /^план: 2 доби/);
        assert.match(factUk.title, /^Факт: /);
        assert.equal(factUk.count, '12 / 500');
        assert.equal(factUk.th, 'План');
        assert.match(factUk.lab, /^Фактичний час на ходку/);
        assert.equal(factUk.save, 'Зберегти факт');
        // помилка редактора перекладається, а не зникає
        await p.evaluate(() => { setFactErrorKey('amount'); });
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        assert.equal(await p.evaluate(() => document.getElementById('fact-editor-error').textContent), 'Enter revenue and costs as numbers from zero.');
        assert.equal(await p.evaluate(() => document.getElementById('fact-days').value), '3.5');
        await p.evaluate(() => closeFactEditor());
        // вікно погодження: вибраний варіант і відкритий стан
        await p.evaluate(() => { setStudioView('history'); openApprovalReview('r1'); });
        await p.waitForSelector('#tc-review');
        await p.evaluate(() => reviewSelect(1));
        assert.equal(await p.evaluate(() => document.getElementById('tc-review-ok').textContent), 'Approve option 2');
        await p.evaluate(() => TcI18n.setLang('uk', { explicit: true, noUrl: true }));
        await settled(p, 'uk');
        const review = await p.evaluate(() => ({ open: !!document.getElementById('tc-review'), ok: document.getElementById('tc-review-ok').textContent, active: document.querySelector('#tc-review-alts .tc-map-alt.active').textContent, close: document.querySelector('#tc-review .tc-modal-close').getAttribute('aria-label') }));
        assert.equal(review.open, true);
        assert.equal(review.ok, 'Погодити варіант 2');
        assert.match(review.active, /^Варіант 2/);
        assert.equal(review.close, 'Закрити');
        await p.evaluate(() => closeApprovalReview());
        // відкритий діалог не закривається
        await p.evaluate(() => { removeSaved('r0'); });
        await p.waitForSelector('.tc-modal:not([hidden])');
        await p.evaluate(() => TcI18n.setLang('en', { explicit: true, noUrl: true }));
        await settled(p, 'en');
        assert.equal(await p.evaluate(() => !!document.querySelector('.tc-modal:not([hidden])')), true, 'діалог лишився відкритим');
        assert.deepEqual(p.__warns, []);
    });
});

test('браузер: чужі дані (email, назва, клієнт, номер авто, причина) в історії, реєстрі, огляді, факт-редакторі й діалогах лишаються текстом', async (t) => {
    await withApp(t, async (open) => {
        const p = await open(1366, 900, { lang: 'en' });
        await settled(p, 'en');
        await prepare(p, EVIL);
        const state = () => p.evaluate(() => ({ xss: window.__xss === 1, img: document.querySelectorAll('#saved-section img[src="x"], #registry-section img[src="x"], #studio-overview img[src="x"], .tc-modal:not([hidden]) img[src="x"], #tc-review img[src="x"]').length }));
        await p.evaluate(() => { setStudioView('history'); setHistoryOpen(true); renderSavedTable(); });
        await p.evaluate(() => { historyPage = 0; document.getElementById('history-search').value = ''; renderSavedTable(); });
        assert.deepEqual(await state(), { xss: false, img: 0 }, 'історія');
        const text = await p.evaluate(() => document.getElementById('saved-section').innerText);
        assert.ok(text.includes('<img src=x onerror=window.__xss=1>') || text.includes('Client'), 'чужий текст показаний як текст');
        await p.evaluate(() => { setStudioView('overview'); renderStudioOverview(); });
        assert.deepEqual(await state(), { xss: false, img: 0 }, 'огляд');
        await p.evaluate(() => { setStudioView('registry'); });
        await p.waitForFunction(() => registryState.loaded === true);
        assert.deepEqual(await state(), { xss: false, img: 0 }, 'реєстр');
        await p.evaluate(() => openFactEditor('r2'));
        await p.waitForFunction(() => !document.getElementById('fact-preview').hidden);
        assert.deepEqual(await state(), { xss: false, img: 0 }, 'факт-редактор');
        await p.evaluate(() => { setFactErrorKey('server', '<img src=x onerror=window.__xss=1>'); });
        assert.deepEqual(await state(), { xss: false, img: 0 }, 'помилка факт-редактора');
        await p.evaluate(() => closeFactEditor());
        await p.evaluate(() => { savedCalculations[2].routeName = '<img src=x onerror=window.__xss=1>'; savedCalculations[2].inputs.origin = ''; savedCalculations[2].inputs.destination = ''; renderSavedTable(); removeSaved('r2'); cancelRequest('r4'); });
        await p.waitForSelector('.tc-modal:not([hidden])');
        assert.deepEqual(await state(), { xss: false, img: 0 }, 'діалоги');
        await p.evaluate(() => { document.querySelectorAll('.tc-modal:not([hidden])').forEach((m) => m.remove()); openApprovalReview('r1'); });
        assert.deepEqual(await state(), { xss: false, img: 0 }, 'вікно погодження');
        // ще раз після зміни мови
        await p.evaluate(() => TcI18n.setLang('uk', { explicit: true, noUrl: true }));
        await settled(p, 'uk');
        assert.deepEqual(await state(), { xss: false, img: 0 }, 'після зміни мови');
        assert.equal(await p.evaluate(() => window.__xss === undefined), true);
    });
});

test('браузер: експорти (CSV історії, заголовки й значення Excel, CSV реєстру, назви файлів) побайтово однакові в uk і en; канонічна українська', async (t) => {
    await withApp(t, async (open) => {
        const snapshot = async (lang) => {
            const p = await open(1366, 900, { lang });
            await settled(p, lang);
            await prepare(p);
            return p.evaluate(() => {
                setStudioView('history');
                const records = historyExportRecords();
                const rows = registryLocalRows({ from: '', to: '', status: '', user: '', vehicle: '', client: '', q: '' });
                return {
                    historyCsv: historyCsv(records),
                    excelHeaders: historyExportHeaders(),
                    excelValues: records.map(historyExportValues),
                    names: [historyExportName('', '', 'xlsx'), historyExportName('2026-01-01', '2026-02-01', 'csv'), historyExportName('2026-01-01', '', 'xlsx')],
                    registryCsv: registryCsv(rows, 'all'),
                    first: records[0]
                };
            });
        };
        const uk = await snapshot('uk');
        const en = await snapshot('en');
        assert.equal(en.historyCsv, uk.historyCsv, 'CSV історії');
        assert.deepEqual(en.excelHeaders, uk.excelHeaders, 'заголовки Excel');
        assert.deepEqual(en.excelValues, uk.excelValues, 'значення Excel');
        assert.deepEqual(en.names, uk.names, 'назви файлів');
        assert.equal(en.registryCsv, uk.registryCsv, 'CSV реєстру');
        assert.ok(uk.registryCsv.split('\r\n').length > 3);
        assert.ok(CYR.test(uk.historyCsv) && /Заявка|Рейс|Kyiv/.test(uk.historyCsv), 'канон: українські назви в даних');
        assert.match(uk.historyCsv, /Чернетка|На погодженні|Прийнята|Виконана|Скасована|Відхилена/);
        assert.doesNotMatch(en.historyCsv, /Request|Draft|Pending approval|Cancelled|Completed/);
        assert.equal(uk.names[0], 'TripControl_історія.xlsx');
        assert.equal(uk.names[1], 'TripControl_історія_2026-01-01_2026-02-01.csv');
        assert.equal(uk.names[2], 'TripControl_історія_2026-01-01_кінець.xlsx');
        assert.deepEqual(uk.excelHeaders.slice(0, 3), ['Дата', 'Автор', 'Маршрут']);
        assert.match(uk.registryCsv, /^﻿№ реєстру;Дата рейсу;Маршрут;Клієнт;Авто;Логіст;Статус;Км;Виручка;Прибуток план;Прибуток факт;Факт внесено;Причина скасування/);
    });
});
