// Контроль+ у браузері без збірки dist: index.html сайту з тим самим інжектом (scripts/site-html.mjs), міст — esbuild з src/.
// Без входу й без мережі (зовнішні запити відсікає helpers/browser.mjs). Використовують tests/i18n-kp-*.test.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { injectSite } from '../../scripts/site-html.mjs';
import { buildEntry, localizeHtml } from '../../../../tests/helpers/browser.mjs';
import { handleFakeConfig } from '../../../../tests/helpers/fake-config.mjs';

export const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const ROOT = path.resolve(APP, '../..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/json', '.ico': 'image/x-icon' };
const CSS = ['crm', 'kp-shell', 'kp-registry', 'kp-win-scope', 'kp-windows', 'kp-calc', 'kp-dashboard', 'kp-report', 'kp-mobile', 'kp-site-rem', 'cabinet-slot', 'kp-own-fleet', 'kp-superadmin'];

const ENTRY = `
import { startBridge } from './src/bridge.js';
import { renderPaywall } from './src/views/paywall.js';
import { renderAgroStub } from './src/views/agro-stub.js';
import { errorText } from './src/lib/errors.js';
import { h, toast, spinner } from './src/ui.js';
import { renderClients } from './src/views/clients.js';
import { renderClientCard } from './src/views/client-card.js';
import { renderClientForm } from './src/views/client-form.js';
import { renderCabinetRequisites } from './src/views/company.js';
import { renderContracts } from './src/views/contracts.js';
import { renderContractsTab } from './src/views/docs-contracts.js';
import { renderRegistry, cardField, cardLayout } from './src/views/registry.js';
import { drawRequest } from './src/views/request-window.js';
import { linkClientPanel } from './src/views/docs-link-client.js';
import { VEHICLE_FIELDS, TRAILER_FIELDS, DRIVER_FIELDS } from './src/lib/registry.js';
import * as hints from './src/lib/form-hints.js';
import { scanProblem, sigProblem, contractErrorText, contractLabel } from './src/lib/contracts.js';
import { parseCsv, buildImportRows, importTemplateCsv } from './src/lib/csv.js';
import { openKepWidget } from './src/lib/kep-widget.js';
import { STATUS_LABELS } from './src/lib/format.js';
import { validateClient } from './src/lib/validate.js';
import { renderDocs } from './src/views/docs.js';
import { renderDebts } from './src/views/docs-debts.js';
import { requestDocsNotice } from './src/views/docs-request-picker.js';
import * as docsLib from './src/lib/docs.js';
import * as ttnLib from './src/lib/ttn.js';
import * as ttnHints from './src/lib/ttn-hints.js';
import * as tsLib from './src/lib/trip-sheet.js';
import * as stagesLib from './src/lib/trip-sheet-stages.js';
import * as refuelsLib from './src/lib/trip-sheet-refuels.js';
import * as otherLib from './src/lib/other-docs.js';
import * as tabsLib from './src/lib/docs-tabs.js';
import * as requestsLib from './src/lib/docs-requests.js';
import { renderDashboard } from './src/views/dashboard.js';
import { renderFleetPage } from './src/views/fleet.js';
import { renderDrivers } from './src/views/drivers.js';
import * as gpsViewLib from './src/views/gps.js';
import * as gpsMapLib from './src/views/gps-map.js';
import { renderStats } from './src/views/stats.js';
import { renderReport } from './src/views/report.js';
import * as dashboardLib from './src/lib/dashboard.js';
import * as fleetLib from './src/lib/fleet.js';
import * as statsLib from './src/lib/stats.js';
import * as reportLib from './src/lib/report.js';
import * as gpsCatalogLib from './src/lib/gps-catalog.js';
import { renderRepairs, repairsTabs, partsSummary, maintenanceByRepair } from './src/views/repairs.js';
import { setRepairCopy, partOptionLabel } from './src/views/repairs-form.js';
import { importCanCommit } from './src/views/repairs-import.js';
import { maintenanceTable, paintRepairsBadge } from './src/views/repairs-maintenance.js';
import { costTable } from './src/views/repairs-cost.js';
import * as repairsLib from './src/lib/repairs.js';
import { renderOwnFleet, renderOwnFleetCard, renderRequestersBlock } from './src/views/own-fleet/index.js';
import { readReportFile } from './src/views/own-fleet/telematics-import.js';
import * as ownFleetLib from './src/lib/own-fleet.js';
import * as tmSummaryLib from './src/lib/telematics/summary.js';
import * as tmImportLib from './src/lib/telematics/import.js';
import * as tmAdapterLib from './src/lib/telematics/adapter.js';
import * as tmApiLib from './src/lib/telematics/agrocontrol-api.js';
import * as tmParseLib from './src/lib/telematics/parse.js';
import * as tmXlsxLib from './src/lib/telematics/xlsx-read.js';
import * as maintenanceLib from './src/lib/maintenance.js';
const views = { renderClients, renderClientCard, renderClientForm, renderCabinetRequisites, renderContracts, renderContractsTab, renderRegistry, cardField, cardLayout, drawRequest, linkClientPanel,
    renderDocs, renderDebts, requestDocsNotice,
    renderDashboard, renderFleetPage, renderDrivers, renderGps: gpsViewLib.renderGps, renderStats, renderReport,
    renderRepairs, repairsTabs, partsSummary, maintenanceByRepair, setRepairCopy, partOptionLabel, importCanCommit, maintenanceTable, paintRepairsBadge, costTable,
    renderOwnFleet, renderOwnFleetCard, renderRequestersBlock, readReportFile,
    VEHICLE_FIELDS, TRAILER_FIELDS, DRIVER_FIELDS, sectionTitle: (text) => h('h3', { class: 'kpc-section' }, text) };
// Тексти, що не потрапляють у знімки екранів.
async function messages() {
    const thrown = async (fn) => { try { await fn(); return ''; } catch (e) { return e.message; } };
    return [
        ...Object.entries(hints).flatMap(([name, dict]) => Object.keys(dict).map((k) => name + '.' + k + ': ' + dict[k])),
        ...Object.keys(STATUS_LABELS).map((k) => k + ': ' + STATUS_LABELS[k]),
        ...[null, { name: 'a.doc', size: 1 }, { name: 'a.pdf', size: 0 }, { name: 'a.pdf', size: 1e8 }].map((f) => scanProblem(f)),
        ...[null, { name: 'a.pdf', size: 1 }, { name: 'a.p7s', size: 0 }].map((f) => sigProblem(f)),
        ...['MEMBER_PERMISSION_DENIED', 'CONTRACT_CANCELLED', 'CONTRACT_LOCKED', 'CONTRACT_FILE_MISSING', 'CONTRACT_FILE_TOO_BIG', 'CONTRACT_BAD', 'CLIENT_NOT_FOUND', '42501', ''].map((m) => contractErrorText({ message: m })),
        contractLabel({ number: '7', contract_date: '2026-01-15' }),
        await thrown(() => parseCsv('a;"b')),
        await thrown(() => parseCsv('a'.repeat(1100000))),
        await thrown(() => parseCsv('a\\n1\\n2\\n3', { maxRows: 1 })),
        await thrown(() => buildImportRows('')),
        await thrown(() => buildImportRows('x;y\\n1;2')),
        await thrown(() => openKepWidget(null)),
        await thrown(() => openKepWidget({ widget_url: 'a', widget_origin: 'b' })),
        importTemplateCsv(),
        JSON.stringify(validateClient({ name: '', legal_form: 'x', iban: 'UA000000000000000000000000000', contract_date: '1900-01-01', notes: 'n'.repeat(4001), contract_no: 'n'.repeat(101) })),
        JSON.stringify([validateClient({ name: 'a', legal_form: 'tov' }).warnings, validateClient({ name: 'a', legal_form: 'fop', vat_payer: true, edrpou: '12345678' }).warnings]),
    ];
}
const libs = { docsLib, ttnLib, ttnHints, tsLib, stagesLib, refuelsLib, otherLib, tabsLib, requestsLib, dashboardLib, fleetLib, statsLib, reportLib, gpsViewLib, gpsMapLib, gpsCatalogLib, repairsLib, maintenanceLib, ownFleetLib, tmSummaryLib, tmImportLib, tmAdapterLib, tmApiLib, tmParseLib, tmXlsxLib };
window.__kp = { renderPaywall, renderAgroStub, errorText, toast, spinner, views, messages, libs };
startBridge().then((ok) => { window.__kpReady = ok; });
`;

let bundle = null;
// Російська ще не в LANGS (до ru-3), тож у тестах її вмикає лише цей тестовий сервер: i18n.js віддається з рядком ru у LANGS.
export const RU_LANG_ROW = "{ code: 'ru', native: 'Русский', short: 'RU', intl: 'ru-RU', og: 'ru_RU' }";
export function withRuLang(src) {
    const row = "{ code: 'en', native: 'English', short: 'EN', intl: 'en-GB', og: 'en_US' }";
    if (!src.includes(row)) throw new Error('i18n.js: рядок en у LANGS не знайдено');
    return src.replace(row, row + ',\n        ' + RU_LANG_ROW);
}
export async function kpServer(fixture, { ru = false } = {}) {
    if (bundle === null) bundle = await buildEntry({ contents: ENTRY, resolveDir: APP, options: { loader: { '.css': 'empty' } } });
    if (bundle === null) return null;
    const css = CSS.map((name) => '/src/' + name + '.css').filter((p) => fs.existsSync(path.join(APP, p)));
    const page = () => injectSite(localizeHtml(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')), { js: '/bridge.js', css });
    return fixture.server(ru ? 'kp-ru' : 'kp', (req, res) => {
        if (handleFakeConfig(req, res)) return;
        let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        if (p === '/' || p === '/en/' || p === '/en' || p === '/ru/' || p === '/ru') { res.writeHead(200, { 'content-type': TYPES['.html'] }); res.end(page()); return; }
        if (p === '/bridge.js') { res.writeHead(200, { 'content-type': TYPES['.js'] }); res.end(bundle); return; }
        if (ru && p === '/assets/i18n/i18n.js') { res.writeHead(200, { 'content-type': TYPES['.js'] }); res.end(withRuLang(fs.readFileSync(path.join(ROOT, p), 'utf8'))); return; }
        const base = p.startsWith('/src/') ? APP : p.startsWith('/assets/') || p.startsWith('/legal/') ? ROOT : path.join(APP, 'public');
        const file = path.join(base, p);
        if (!file.startsWith(base) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('no'); return; }
        res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
        res.end(fs.readFileSync(file));
    });
}

// Сторінка гостя (екран входу + каркас). lang: null — нічого не збережено; urlPath — '/' або '/en/'.
export async function kpOpen(fixture, { width = 1366, height = 900, lang = null, forceRu = false, urlPath = '/', android = false, locale = 'en-US', timezone = undefined } = {}) {
    const browser = await fixture.browser();
    const origin = browser && await kpServer(fixture, { ru: forceRu || lang === 'ru' || urlPath.startsWith('/ru') });
    if (!browser || !origin) return null;
    const page = await browser.newPage({ viewport: { width, height }, locale, timezoneId: timezone });
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(String(e)));
    await page.addInitScript(([value, twa]) => {
        try {
            if (value && !sessionStorage.getItem('seeded')) { localStorage.setItem('tc_lang', value); sessionStorage.setItem('seeded', '1'); }
            if (twa) sessionStorage.setItem('kp-android-app', '1');
        } catch (e) { /* приватний режим */ }
    }, [lang, android]);
    await fixture.goto(page, origin + urlPath);
    await page.waitForFunction(() => window.__kpReady === true && document.getElementById('kp-shell-side') && getComputedStyle(document.getElementById('auth-screen')).display !== 'none');
    await page.waitForTimeout(300);
    return page;
}

// Канонічний текст DOM: тег, відсортовані атрибути, текстові вузли. Вузли перемикача мови (.tc-lang, рядок «Мова інтерфейсу» кабінету) не враховуються:
// це єдина навмисна зміна української розмітки Контроль+.
export function serializeDom(page, selectors) {
    return page.evaluate((list) => {
        const out = [];
        const skip = (el) => el.matches('script, style, .tc-lang, #cabrow-uiLang, .tc-legal-footer__lang');
        const walk = (node, depth) => {
            const pad = ' '.repeat(depth);
            if (node.nodeType === 3) { const t = node.textContent.replace(/\s+/g, ' ').trim(); if (t) out.push(pad + '"' + t + '"'); return; }
            if (node.nodeType !== 1 || skip(node)) return;
            const attrs = [...node.attributes].filter((a) => a.name !== 'style').map((a) => a.name + '=' + JSON.stringify(a.value)).sort().join(' ');
            out.push(pad + '<' + node.tagName.toLowerCase() + (attrs ? ' ' + attrs : '') + '>');
            for (const child of node.childNodes) walk(child, depth + 1);
        };
        for (const sel of list) { out.push('### ' + sel); const el = document.querySelector(sel); if (el) walk(el, 0); }
        return out;
    }, selectors);
}

export const CHROME_SELECTORS = ['#kp-shell-side', '#kp-shell-top', '#kp-shell-back', '#kp-side', '#kp-calc-tabs'];

// Знімок усіх екранів 2a: каркас, вхід, реєстрація, відновлення пароля, пейвол, заглушка, тексти помилок.
export async function snapshotScreens(page) {
    const out = {};
    out.chrome = await serializeDom(page, CHROME_SELECTORS);
    out.login = await serializeDom(page, ['#auth-screen']);
    await page.click('#auth-tab-signup');
    out.signup = await serializeDom(page, ['#auth-screen']);
    await page.click('#auth-tab-login');
    await page.click('#auth-forgot-btn').catch(() => {});
    out.reset = await serializeDom(page, ['#auth-screen']);
    await page.evaluate(() => {
        const box = document.createElement('div');
        box.id = 't-views';
        box.append(window.__kp.renderPaywall({ context: { org_name: 'Demo' }, siteUrl: 'https://trip-control.com', android: false }),
            window.__kp.renderPaywall({ context: null, siteUrl: 'https://trip-control.com', android: false }),
            window.__kp.renderPaywall({ context: null, siteUrl: 'https://trip-control.com', android: true }),
            window.__kp.renderAgroStub({ tcKpAgro: true }), window.__kp.renderAgroStub({ tcKpAgro: false }), window.__kp.spinner());
        document.body.append(box);
    });
    out.views = await serializeDom(page, ['#t-views']);
    out.errors = await page.evaluate(() => [
        { message: 'CONTROL_PLUS_REQUIRED' }, { message: 'Invalid login credentials' }, { message: 'Email not confirmed' }, { message: 'Failed to fetch' },
        { code: '42501', message: 'x' }, { code: 'PGRST301', message: 'x' }, { message: 'unknown' },
        { message: 'ODOMETER_DECREASE', details: '125000|2026-11-03', hint: 'prev' },
    ].map((e) => window.__kp.errorText(e)));
    return out;
}
