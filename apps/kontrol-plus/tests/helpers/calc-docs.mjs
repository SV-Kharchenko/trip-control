// Модалка «Документи заявки» (index.html: showCalcDocs / calcDocButtons) у Контроль+: знімок DOM у стані «модалку відкрито» для кількох відповідей RPC.
// RPC підміняються на клієнті (без мережі); самі документи (ТТН, подорожній лист) лишаються українськими, перекладається лише інтерфейс модалки.
import { kpServer } from './kp-app.mjs';

export const DOC_ROWS = {
    ttn: [{ number_text: '000123', number: 123, doc_date: '2026-11-03', status: 'issued' }, { number_text: '000124', number: 124, doc_date: '2026-11-04', status: 'closed' }, { number_text: '000125', number: 125, doc_date: '2026-11-05', status: 'cancelled' }],
    ts: [{ number_text: 'ПЛ-77', number: 77, doc_date: '2026-11-03', status: 'issued' }],
    billed: [{ kind: 'act', number_text: 'А-15', doc_date: '2026-11-06', status: 'issued' }, { kind: 'invoice', number_text: 'Р-9', doc_date: '2026-11-07', status: 'cancelled' }, { kind: 'ttn', number_text: 'x', doc_date: '2026-11-01', status: 'issued' }],
};
export const SCENARIOS = {
    full: { ttn: DOC_ROWS.ttn, ts: DOC_ROWS.ts, billed: DOC_ROWS.billed },
    empty: { ttn: [], ts: [], billed: [] },
    failed: { error: true },
};

export async function openCalcPage(fixture, lang) {
    const browser = await fixture.browser();
    const origin = browser && await kpServer(fixture);
    if (!browser || !origin) return null;
    const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, locale: 'uk-UA' });
    await page.addInitScript((value) => { try { if (value) localStorage.setItem('tc_lang', value); localStorage.setItem('tc_theme', 'light'); } catch (e) { /* приватний режим */ } }, lang);
    await fixture.goto(page, origin + '/?preview=1');
    await page.waitForSelector('#tc-calc-nav .tc-nav-item', { timeout: 20000 });
    await page.waitForFunction((l) => document.documentElement.lang === l && !document.documentElement.classList.contains('i18n-loading'), lang || 'uk');
    await page.waitForTimeout(600);
    return page;
}

// Відкриває модалку для сценарію; повертає { toasts } (помилка завантаження показується тостом, модалка не відкривається).
export async function openDocs(page, name) {
    return page.evaluate(async ([scenario]) => {
        window.__toasts = [];
        window.showToast = function (text) { window.__toasts.push(text); };
        currentOrgRole = 'owner';
        const id = savedCalculations[0].id;
        supabaseClient.rpc = async (fn) => {
            if (scenario.error) return { data: null, error: { message: 'x' } };
            if (fn === 'kp_ttn_list') return { data: scenario.ttn, error: null };
            if (fn === 'kp_trip_sheet_list') return { data: scenario.ts, error: null };
            return { data: scenario.billed, error: null };
        };
        window.__docsPromise = showCalcDocs(id);
        await new Promise((r) => setTimeout(r, 300));
        return { toasts: window.__toasts.slice() };
    }, [SCENARIOS[name]]);
}
export function modalSnapshot(page) {
    return page.evaluate(() => {
        const m = document.querySelector('.tc-modal[aria-labelledby="tc-modal-title"]');
        return m ? m.outerHTML.replace(/\sdata-i18n(?:-attr|-html)?="[^"]*"/g, '') : null;
    });
}
export async function closeDocs(page) {
    await page.evaluate(async () => { const b = document.querySelector('.tc-modal[aria-labelledby="tc-modal-title"] [data-act="ok"]'); if (b) b.click(); await window.__docsPromise; });
}
// Кнопки рядка історії (calcDocButtons) для прийнятої заявки.
export function docButtons(page) {
    return page.evaluate(() => { currentOrgRole = 'owner'; return calcDocButtons(Object.assign({}, savedCalculations[0], { status: 'accepted' })); });
}
