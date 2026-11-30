// Кабінет суперадміна (#/superadmin): справжній інтерфейс у браузері (справжні стилі, lazy-модуль views/superadmin/) на макеті Supabase.
// «Глобальні функції» (рядка немає → явно + «Створити рядок»), «Організації» (підказка «не працює, бо вимкнено глобально»), «Аудит» по 50,
// підтвердження через tcModal перед кожною зміною, без горизонтального скролу на 390 / 1024 / 1366 / 1920, на телефоні рядки — картки.
// Без playwright-core / esbuild / Chromium — пропуск. Скріни: KP_SA_SHOTS=<тека> node --test tests/superadmin-ui.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { handleFakeConfig } from '../../../tests/helpers/fake-config.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SITE = fs.readFileSync(path.join(APP, '../../index.html'), 'utf8');
const siteCss = [...SITE.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');

const ORG_A = '9c000000-0000-0000-0000-00000000000a';
const ORG_B = '9c000000-0000-0000-0000-00000000000b';
const ORG_C = '9c000000-0000-0000-0000-00000000000c';

function fixtures() {
    const audit = Array.from({ length: 120 }, (_, i) => ({
        id: 120 - i, at: new Date(Date.UTC(2026, 10, 1, 12, 0) - i * 60000).toISOString(), admin_id: 'a1', admin_email: 'admin@example.com',
        action: i % 2 ? 'org.feature.set' : 'setting.set', target_type: i % 2 ? 'organization' : 'app_setting', target_id: i % 2 ? ORG_A : 'own_fleet',
        before: i % 2 ? { own_fleet: false } : { enabled: false }, after: i % 2 ? { own_fleet: true } : { enabled: true }, total: 120,
    }));
    const orgs = [
        { id: ORG_A, name: 'Агро Північ ТОВ', edrpou: '90909091', legal_form: 'ТОВ', members: 7, features: { own_fleet: true }, plan: 'control_plus', kp_contract_access: false, total: 3 },
        { id: ORG_B, name: 'Транс Захід ФОП із дуже довгою назвою для перевірки переносу рядків', edrpou: null, legal_form: 'ФОП', members: 1, features: {}, plan: 'company', total: 3 },
        // База вважає «увімкнено» і булеве true, і рядок "true" (features ->> key = 'true').
        { id: ORG_C, name: 'Рядковий прапорець', edrpou: '12345678', legal_form: 'ТОВ', members: 2, features: { own_fleet: 'true' }, plan: 'company', total: 3 },
    ];
    return { audit, orgs };
}

const ENTRY = `
import { renderSuperadmin } from './src/views/superadmin/index.js';
const cfg = window.__cfg;
const fx = window.__fx;
const calls = [];
window.__calls = calls;
window.__modals = [];
window.__answer = true;
window.tcModal = async (options) => { window.__modals.push(options); return { ok: window.__answer, value: '' }; };
let settings = cfg.settings.map((s) => ({ ...s }));
const orgs = fx.orgs.map((o) => ({ ...o }));
const planAudit = [];
const supabase = {
    rpc: async (name, args) => {
        calls.push([name, args || null]);
        if (name === 'sa_list_settings') return { data: settings, error: null };
        if (name === 'sa_search_orgs') return { data: orgs.map((o) => ({ ...o })), error: null };
        if (name === 'sa_set_org_contract') {
            orgs.find((x) => x.id === args.p_org).kp_contract_access = args.p_enabled;
            return { data: {}, error: null };
        }
        if (name === 'sa_set_org_plan') {
            if (window.__planError) return { data: null, error: { message: window.__planError } };
            const o = orgs.find((x) => x.id === args.p_org);
            planAudit.unshift({ id: 1000 + planAudit.length, at: new Date().toISOString(), admin_id: 'a1', admin_email: 'admin@example.com', action: 'org.plan.set', target_type: 'organization', target_id: args.p_org, before: { plan: o.plan }, after: { plan: args.p_plan }, total: 121 });
            o.plan = args.p_plan;
            return { data: { org_id: args.p_org, plan: args.p_plan }, error: null };
        }
        if (name === 'sa_list_audit') return { data: [...planAudit, ...fx.audit].slice(args.p_offset, args.p_offset + args.p_limit), error: null };
        if (name === 'sa_create_setting') { settings = [...settings, { key: args.p_key, enabled: args.p_enabled }]; return { data: {}, error: null }; }
        if (name === 'sa_set_setting') { settings = settings.map((s) => (s.key === args.p_key ? { ...s, enabled: args.p_enabled } : s)); return { data: {}, error: null }; }
        if (name === 'sa_list_org_agro_users') {
            return { data: [
                { user_id: 'u1', email: 'owner@agro.example', org_role: 'owner', override: null, allowed: true, reason: 'org' },
                { user_id: 'u2', email: 'logist-з-дуже-довгою-поштою@agro-pivnich.example', org_role: 'logist', override: false, allowed: false, reason: 'user_override' },
                { user_id: 'u3', email: 'new@agro.example', org_role: 'logist', override: true, allowed: false, reason: 'global_off' },
            ], error: null };
        }
        return { data: {}, error: null };
    },
};
const root = document.createElement('main'); root.id = 'kp-crm';
document.body.setAttribute('data-kp-view', 'superadmin');
document.body.append(root);
root.append(renderSuperadmin({ supabase }));
window.__ready = true;
`;

const PAGE = (cfg, fx) => `<!doctype html><html lang="uk" data-app="kp"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/site.css"><link rel="stylesheet" href="/src/crm.css"><link rel="stylesheet" href="/src/kp-shell.css"><link rel="stylesheet" href="/src/kp-superadmin.css">
</head><body class="layout-studio kp-shell-on" data-theme="${cfg.theme}"><script>window.__cfg = ${JSON.stringify(cfg)}; window.__fx = ${JSON.stringify(fx)};</script><script type="module" src="/entry.js"></script></body></html>`;

async function run(t, cfg, viewport, fn) {
    let pw; let esbuild;
    try { pw = await import('playwright-core'); esbuild = await import('esbuild'); } catch { t.skip('no playwright-core / esbuild'); return; }
    let browser;
    try { browser = await pw.chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined }); } catch { t.skip('no Chromium'); return; }
    const built = await esbuild.build({ stdin: { contents: ENTRY, resolveDir: APP, sourcefile: 'entry.js' }, bundle: true, format: 'esm', write: false, absWorkingDir: APP,
        loader: { '.css': 'empty' }, logLevel: 'silent' });
    esbuild.stop();
    const js = built.outputFiles[0].text;
    const fx = fixtures();
    const server = createServer((req, res) => {
        if (handleFakeConfig(req, res)) return;
        const url = new URL(req.url, 'http://x');
        if (url.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE(cfg, fx)); return; }
        if (url.pathname === '/site.css') { res.writeHead(200, { 'content-type': 'text/css' }); res.end(siteCss); return; }
        if (url.pathname === '/entry.js') { res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); res.end(js); return; }
        const file = path.join(APP, decodeURIComponent(url.pathname));
        if (!file.startsWith(APP) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('no'); return; }
        res.writeHead(200, { 'content-type': 'text/css' });
        res.end(fs.readFileSync(file));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        const page = await browser.newPage({ viewport });
        const errors = [];
        page.on('pageerror', (e) => errors.push(String(e)));
        await page.goto('http://127.0.0.1:' + server.address().port + '/');
        await page.waitForFunction(() => window.__ready === true);
        await page.waitForSelector('.kpsa-global');
        await page.waitForSelector('.kpsa-audit');
        await fn(page);
        assert.deepEqual(errors, []);
    } finally { await browser.close(); server.close(); }
}

const shot = async (page, name) => {
    const dir = process.env.KP_SA_SHOTS;
    if (!dir) return;
    fs.mkdirSync(dir, { recursive: true });
    await page.screenshot({ path: path.join(dir, name), fullPage: true });
};
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const callsOf = (page, name) => page.evaluate((n) => window.__calls.filter((c) => c[0] === n).map((c) => c[1]), name);
const MISSING = { theme: 'light', settings: [] };
const GLOBAL_OFF = { theme: 'light', settings: [{ key: 'own_fleet', enabled: false }] };

test('три блоки; рядка немає → явно «функція вимкнена» і «Створити рядок»; підказка в компанії з увімкненим прапорцем', async (t) => {
    await run(t, MISSING, { width: 1366, height: 900 }, async (page) => {
        const heads = await page.$$eval('.kpsa-h2', (els) => els.map((e) => e.textContent));
        assert.deepEqual(heads, ['Глобальні функції', 'Організації', 'Аудит']);
        assert.match(await page.textContent('.kpsa-global .kpsa-state'), /Рядка немає — функція вимкнена/);
        assert.equal(await page.getAttribute('.kpsa-global .kpsa-state', 'data-state'), 'missing');
        // Статус — бейдж, а не поле вводу: без рамки, не інтерактивний, з кольоровою крапкою.
        const badge = await page.$eval('.kpsa-global .kpsa-state', (e) => { const c = getComputedStyle(e); return { border: c.borderTopWidth, cursor: c.cursor, display: c.display, dot: getComputedStyle(e, '::before').content }; });
        assert.deepEqual(badge, { border: '0px', cursor: 'default', display: 'flex', dot: '""' });
        assert.equal(await page.textContent('.kpsa-global [data-act="create"]'), 'Створити рядок');
        assert.equal(await page.locator('.kpsa-global [data-act="toggle"]').count(), 0, 'перемикача, поки рядка немає, не показуємо');
        assert.match(await page.textContent(`.kpsa-org[data-org="${ORG_A}"] .kpsa-warn`), /Не працює, бо вимкнено глобально/);
        assert.equal(await page.locator(`.kpsa-org[data-org="${ORG_B}"] .kpsa-hint`).count(), 0, 'без прапорця й без глобального — без підказки');
        assert.match(await page.textContent(`.kpsa-org[data-org="${ORG_A}"]`), /ТОВ/);
        assert.equal(await noOverflow(page), true);
        await shot(page, 'superadmin-1366-light.png');
    });
});

test('підтвердження через tcModal: скасування нічого не пише, «Створити рядок» і перемикання викликають RPC лише після підтвердження', async (t) => {
    await run(t, MISSING, { width: 1366, height: 900 }, async (page) => {
        await page.evaluate(() => { window.__answer = false; });
        await page.click('.kpsa-global [data-act="create"]');
        assert.equal((await callsOf(page, 'sa_create_setting')).length, 0, 'скасовано — без запису');
        assert.equal(await page.evaluate(() => window.__modals.length), 1);
        await page.evaluate(() => { window.__answer = true; });
        await page.click('.kpsa-global [data-act="create"]');
        await page.waitForSelector('.kpsa-global [data-act="toggle"]');
        assert.deepEqual(await callsOf(page, 'sa_create_setting'), [{ p_key: 'own_fleet', p_enabled: false }]);
        assert.equal(await page.getAttribute('.kpsa-global .kpsa-state', 'data-state'), 'off');
        await page.click('.kpsa-global [data-act="toggle"]');
        await page.waitForFunction(() => document.querySelector('.kpsa-global .kpsa-state').getAttribute('data-state') === 'on');
        assert.deepEqual(await callsOf(page, 'sa_set_setting'), [{ p_key: 'own_fleet', p_enabled: true }]);
        const titles = await page.evaluate(() => window.__modals.map((m) => m.title));
        assert.match(titles[2], /Увімкнути «Власний парк» для всієї платформи/);
        assert.match(await page.textContent(`.kpsa-org[data-org="${ORG_A}"]`), /ТОВ/);
        assert.equal(await page.locator(`.kpsa-org[data-org="${ORG_A}"] .kpsa-warn`).count(), 0, 'після глобального вмикання підказки «не працює» немає');
    });
});

test('прапорець компанії: перемикач питає підтвердження, потім sa_set_org_feature; скасування нічого не пише', async (t) => {
    await run(t, GLOBAL_OFF, { width: 1366, height: 900 }, async (page) => {
        await page.evaluate(() => { window.__answer = false; });
        await page.click(`.kpsa-org[data-org="${ORG_B}"] input[type="checkbox"]`);
        assert.equal((await callsOf(page, 'sa_set_org_feature')).length, 0);
        await page.evaluate(() => { window.__answer = true; });
        await page.click(`.kpsa-org[data-org="${ORG_B}"] input[type="checkbox"]`);
        await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'sa_set_org_feature'));
        assert.deepEqual(await callsOf(page, 'sa_set_org_feature'), [{ p_org: ORG_B, p_key: 'own_fleet', p_enabled: true }]);
        assert.match(await page.evaluate(() => window.__modals[1].title), /Транс Захід/);
    });
});

test('аудит: сторінки по 50, «Далі» просить зсув 50, текст «було → стало»', async (t) => {
    await run(t, GLOBAL_OFF, { width: 1366, height: 900 }, async (page) => {
        assert.equal(await page.locator('.kpsa-audit').count(), 50);
        assert.deepEqual((await callsOf(page, 'sa_list_audit'))[0], { p_from: null, p_to: null, p_target_type: null, p_limit: 50, p_offset: 0 });
        assert.match(await page.textContent('#kpsa-audit .kpsa-pager'), /1–50 з 120/);
        assert.match(await page.textContent('#kpsa-audit .kpsa-audit'), /вимкнено → увімкнено/);
        assert.equal(await page.isDisabled('#kpsa-audit [data-act="prev"]'), true);
        await page.click('#kpsa-audit [data-act="next"]');
        await page.waitForFunction(() => document.querySelector('#kpsa-audit .kpsa-pager').textContent.includes('51–100'));
        assert.equal((await callsOf(page, 'sa_list_audit')).pop().p_offset, 50);
        await page.click('#kpsa-audit [data-act="next"]');
        await page.waitForFunction(() => document.querySelector('#kpsa-audit .kpsa-pager').textContent.includes('101–120'));
        assert.equal(await page.locator('.kpsa-audit').count(), 20);
        assert.equal(await page.isDisabled('#kpsa-audit [data-act="next"]'), true);
    });
});

for (const theme of ['light', 'dark']) {
    for (const [width, height] of [[390, 844], [1024, 768], [1366, 800], [1920, 1080]]) {
        test(`${width}px ${theme}: без горизонтального скролу${width <= 700 ? '; рядки — картки з підписами' : ''}`, async (t) => {
            await run(t, { ...GLOBAL_OFF, theme }, { width, height }, async (page) => {
                assert.equal(await noOverflow(page), true, 'сторінка не скролиться вбік');
                const tooWide = await page.$$eval('.kpsa-row', (rows) => rows.filter((r) => r.scrollWidth > r.clientWidth + 1).length);
                assert.equal(tooWide, 0, 'жоден рядок не виходить за межі');
                if (width <= 700) {
                    const cols = await page.$eval('.kpsa-org', (el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
                    assert.equal(cols, 1, 'картка в одну колонку');
                    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.kpsa-org .kpsa-cell'), '::before').content), '"Тип: "');
                }
                await shot(page, `superadmin-${width}-${theme}.png`);
            });
        });
    }
}

test('features {own_fleet:"true"} (рядок) показується як увімкнено — так само, як у базі; false-рядок — вимкнено', async (t) => {
    await run(t, GLOBAL_OFF, { width: 1366, height: 900 }, async (page) => {
        assert.equal(await page.isChecked(`.kpsa-org[data-org="${ORG_C}"] input[type="checkbox"]`), true);
        assert.match(await page.textContent(`.kpsa-org[data-org="${ORG_C}"] .kpsa-warn`), /Не працює, бо вимкнено глобально/);
        assert.equal(await page.isChecked(`.kpsa-org[data-org="${ORG_B}"] input[type="checkbox"]`), false);
        await page.click(`.kpsa-org[data-org="${ORG_C}"] input[type="checkbox"]`);
        await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'sa_set_org_feature'));
        assert.deepEqual(await callsOf(page, 'sa_set_org_feature'), [{ p_org: ORG_C, p_key: 'own_fleet', p_enabled: false }], 'вимикаємо те, що було увімкнено');
    });
});

test('AGRO: у картці компанії блок «Доступ до AGRO для користувачів» — список, селект «Як у компанії / Дозволено / Заборонено», підтвердження перед sa_set_user_agro', async (t) => {
    for (const [theme, viewport] of [['light', { width: 1366, height: 900 }], ['dark', { width: 390, height: 844 }]]) {
        await run(t, { theme, settings: [{ key: 'own_fleet', enabled: true }, { key: 'agro', enabled: true }] }, viewport, async (page) => {
            const block = `.kpsa-org[data-org="${ORG_A}"] .kpsa-agro`;
            assert.equal(await page.textContent(block + ' > summary'), 'Доступ до Park-Control для користувачів');
            assert.equal((await callsOf(page, 'sa_list_org_agro_users')).length, 0, 'до розгортання нічого не вантажимо');
            await page.click(block + ' > summary');
            await page.waitForSelector(block + ' .kpsa-agro-row');
            assert.deepEqual(await callsOf(page, 'sa_list_org_agro_users'), [{ p_org: ORG_A }]);
            const rows = await page.$$eval(block + ' .kpsa-agro-row', (els) => els.map((e) => ({
                email: e.querySelector('b').textContent, value: e.querySelector('select').value, eff: e.querySelector('.kpsa-agro-eff').textContent,
                options: [...e.querySelectorAll('option')].map((o) => o.textContent),
            })));
            assert.deepEqual(rows.map((r) => r.value), ['', 'false', 'true']);
            assert.deepEqual(rows[0].options, ['Як у компанії', 'Дозволено', 'Заборонено']);
            assert.equal(rows[0].eff, 'Доступ є · за прапорцем компанії');
            assert.equal(rows[1].eff, 'Доступу немає · персональне налаштування');
            assert.equal(rows[2].eff, 'Доступу немає · вимкнено глобально');
            assert.equal(await noOverflow(page), true, 'без горизонтального скролу');
            await shot(page, 'superadmin-agro-' + viewport.width + '-' + theme + '.png');
            // Скасування в діалозі: нічого не пишемо, селект повертається.
            await page.evaluate(() => { window.__answer = false; });
            await page.selectOption(block + ' .kpsa-agro-row[data-user="u1"] select', 'false');
            await page.waitForFunction(() => window.__modals.length >= 1);
            assert.equal((await callsOf(page, 'sa_set_user_agro')).length, 0);
            assert.equal(await page.inputValue(block + ' .kpsa-agro-row[data-user="u1"] select'), '');
            // Підтвердження: sa_set_user_agro із булевим значенням; «Як у компанії» → null.
            await page.evaluate(() => { window.__answer = true; });
            await page.selectOption(block + ' .kpsa-agro-row[data-user="u1"] select', 'true');
            await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'sa_set_user_agro'));
            await page.selectOption(block + ' .kpsa-agro-row[data-user="u2"] select', '');
            await page.waitForFunction(() => window.__calls.filter((c) => c[0] === 'sa_set_user_agro').length === 2);
            assert.deepEqual(await callsOf(page, 'sa_set_user_agro'), [{ p_user: 'u1', p_allowed: true }, { p_user: 'u2', p_allowed: null }]);
            const titles = await page.evaluate(() => window.__modals.map((m) => m.title));
            assert.match(titles[0], /Доступ до Park-Control для owner@agro\.example: «Заборонено»\?/);
            assert.equal(await page.locator('.kpsa-global[data-key="agro"]').count(), 1, 'Park-Control — у глобальних функціях');
        });
    }
});

test('тариф: бейдж «Сайт» / «Контроль+» у рядку, сегмент у картці; підтвердження, sa_set_org_plan, оновлений бейдж і підпис у журналі', async (t) => {
    await run(t, GLOBAL_OFF, { width: 1366, height: 900 }, async (page) => {
        const badge = (org) => page.textContent(`.kpsa-org[data-org="${org}"] .kpsa-plan-badge`);
        assert.equal(await badge(ORG_A), 'Контроль+');
        assert.equal(await badge(ORG_B), 'Сайт');
        assert.match(await page.textContent(`.kpsa-org[data-org="${ORG_B}"] .kpsa-plan`), /Модулі \(Власний парк, Park-Control\) працюють лише на тарифі Контроль\+\./);
        assert.equal(await page.getAttribute(`.kpsa-org[data-org="${ORG_B}"] .kpsa-seg-btn[data-plan="company"]`, 'aria-pressed'), 'true');
        // Той самий тариф — діалогу немає. Скасування нічого не пише.
        await page.click(`.kpsa-org[data-org="${ORG_B}"] .kpsa-seg-btn[data-plan="company"]`);
        assert.equal(await page.evaluate(() => window.__modals.length), 0);
        await page.evaluate(() => { window.__answer = false; });
        await page.click(`.kpsa-org[data-org="${ORG_B}"] .kpsa-seg-btn[data-plan="control_plus"]`);
        assert.equal((await callsOf(page, 'sa_set_org_plan')).length, 0);
        await page.evaluate(() => { window.__answer = true; });
        await page.click(`.kpsa-org[data-org="${ORG_B}"] .kpsa-seg-btn[data-plan="control_plus"]`);
        await page.waitForFunction((id) => document.querySelector(`.kpsa-org[data-org="${id}"] .kpsa-plan-badge`).textContent === 'Контроль+', ORG_B);
        assert.deepEqual(await callsOf(page, 'sa_set_org_plan'), [{ p_org: ORG_B, p_plan: 'control_plus' }]);
        const titles = await page.evaluate(() => window.__modals.map((m) => m.title));
        assert.equal(titles[1], 'Увімкнути тариф Контроль+ для «Транс Захід ФОП із дуже довгою назвою для перевірки переносу рядків»?');
        assert.equal(await page.getAttribute(`.kpsa-org[data-org="${ORG_B}"] .kpsa-seg-btn[data-plan="control_plus"]`, 'aria-pressed'), 'true');
        await page.waitForFunction(() => /Тариф компанії/.test(document.querySelector('#kpsa-audit').textContent));
        assert.match(await page.textContent('#kpsa-audit .kpsa-audit'), /Тариф компанії[\s\S]*Сайт → Контроль\+/);
        // Перехід на «Сайт»: застереження в тексті діалогу.
        await page.click(`.kpsa-org[data-org="${ORG_A}"] .kpsa-seg-btn[data-plan="company"]`);
        await page.waitForFunction((id) => document.querySelector(`.kpsa-org[data-org="${id}"] .kpsa-plan-badge`).textContent === 'Сайт', ORG_A);
        const last = await page.evaluate(() => window.__modals[window.__modals.length - 1]);
        assert.equal(last.title, 'Перевести «Агро Північ ТОВ» на тариф Сайт?');
        assert.equal(last.text, 'Розділи Контроль+ (клієнти, GPS, ремонти, документи, план/факт) стануть недоступні, дані не видаляються.');
        assert.deepEqual((await callsOf(page, 'sa_set_org_plan')).pop(), { p_org: ORG_A, p_plan: 'company' });
        assert.equal(await noOverflow(page), true);
        await shot(page, 'superadmin-plan-1366.png');
    });
});

test('тариф: помилка бази показується через superadminErrorText, бейдж не змінюється', async (t) => {
    await run(t, GLOBAL_OFF, { width: 390, height: 844 }, async (page) => {
        await page.evaluate(() => { window.__planError = 'SUPERADMIN_REQUIRED'; });
        await page.click(`.kpsa-org[data-org="${ORG_B}"] .kpsa-seg-btn[data-plan="control_plus"]`);
        await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'sa_set_org_plan'));
        assert.equal(await page.textContent(`.kpsa-org[data-org="${ORG_B}"] .kpsa-plan-badge`), 'Сайт');
        await page.waitForFunction(() => /Немає доступу: ця сторінка лише для адміністраторів платформи\./.test(document.body.textContent));
        assert.equal(await noOverflow(page), true);
        await shot(page, 'superadmin-plan-390.png');
    });
});

test('договір: блок лише в компанії Контроль+; увімкнення й вимкнення через підтвердження та sa_set_org_contract; кнопка за вмістом на 390–1920', async (t) => {
    for (const [width, height] of [[390, 844], [1024, 768], [1366, 800], [1920, 1080]]) {
        await run(t, GLOBAL_OFF, { width, height }, async (page) => {
            const block = `.kpsa-org[data-org="${ORG_A}"] .kpsa-contract`;
            assert.equal(await page.locator(`.kpsa-org[data-org="${ORG_B}"] .kpsa-contract`).count(), 0, 'на «Сайті» договору немає');
            assert.equal(await page.getAttribute(block, 'data-contract'), 'false');
            const sizes = await page.$eval(block, (el) => [el.querySelector('[data-act="contract"]').getBoundingClientRect().width, el.getBoundingClientRect().width]);
            assert.ok(sizes[0] < sizes[1] * 0.8, 'кнопка не на всю ширину: ' + sizes);
            await page.evaluate(() => { window.__answer = false; });
            await page.click(block + ' [data-act="contract"]');
            assert.equal((await callsOf(page, 'sa_set_org_contract')).length, 0);
            await page.evaluate(() => { window.__answer = true; });
            await page.click(block + ' [data-act="contract"]');
            await page.waitForSelector(block + '[data-contract="true"]');
            await page.click(block + ' [data-act="contract"]');
            await page.waitForSelector(block + '[data-contract="false"]');
            assert.deepEqual(await callsOf(page, 'sa_set_org_contract'), [{ p_org: ORG_A, p_enabled: true }, { p_org: ORG_A, p_enabled: false }]);
            assert.equal(await noOverflow(page), true);
            await shot(page, 'superadmin-contract-' + width + '.png');
        });
    }
});
