// Знімок DOM калькулятора для тестів мови: усі секції меню, результат і режим «Детально».
// Знімається ВЕСЬ текст (також у прихованих секціях) і значущі атрибути; data-i18n* у знімок не входять, щоб розмітка рантайму не міняла еталон.
export const CALC_SECTIONS = ['route', 'fuel', 'extras', 'costs', 'recent', 'vehicle'];
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt', 'data-text', 'data-placeholder', 'data-label'];
// Зони калькулятора: шапка з конвертером курсів, KPI-смуга, колонки (меню, поля, мапа, результат, «Детально»).
const ZONES = '#sticky-top, #tc-kpi-bar, #studio-columns';
const SKIP = 'script,style,noscript,svg,.tc-lang-list,#map,.leaflet-container,.gm-style,#tc-user-menu,[data-lang-switch]';

// Повертає { path: text } для вузлів усередині document.body (без скриптів, мапи й меню користувача).
export function collectDom(page) {
    return page.evaluate(([attrs, skip, zones]) => {
        const out = {};
        const idx = (el) => { let i = 0; for (let s = el; (s = s.previousElementSibling);) i++; return i; };
        const pathOf = (el) => {
            const parts = [];
            for (let e = el; e && e !== document.body; e = e.parentElement) parts.unshift(e.tagName.toLowerCase() + (e.id ? '#' + e.id : ':' + idx(e)));
            return parts.join('>');
        };
        const walk = (el) => {
            if (el.matches && el.matches(skip)) return;
            for (const a of attrs) { const v = el.getAttribute && el.getAttribute(a); if (v) out[pathOf(el) + '@' + a] = v; }
            for (const n of el.childNodes) {
                if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, ' ').trim(); if (t) out[pathOf(el) + '#text' + Array.prototype.indexOf.call(el.childNodes, n)] = t; }
                else if (n.nodeType === 1) walk(n);
            }
        };
        document.querySelectorAll(zones).forEach(walk);
        return out;
    }, [ATTRS, SKIP, ZONES]);
}

const FAKE_RESULT = { grossIncome: 184250, netIncome: 184250, marginalIncome: 70000, ebitda: 48000, netProfit: 28450, profitabilityPct: 15.4, breakevenFullPerTon: 612, breakevenMarginPerTon: 500, breakevenEbitdaPerTon: 550, breakevenGapPerTon: 30, marginPerTon: 100, ebitdaPerTon: 80, fuelAndAdblueTotal: 62000, driverTotal: 1000, toTotal: 1000, extrasTotal: 0, taxesTotal: 9000, overheadTotal: 12000, assignedTonnage: 20, detailedRows: [] };

// Готує стан «є результат» без запиту на сервер (так само, як тест перемальовування результату).
export function seedResult(page) {
    return page.evaluate((result) => {
        const payload = { volume: 20, rate: 1000, calcType: 'готівковий' };
        lastExport = { payload, result, routeName: 'Тест' };
        applyCalcResult(result, payload, 'Тест', calcRequestId);
    }, FAKE_RESULT);
}

async function pick(page, key) {
    await page.evaluate((k) => { const b = document.querySelector('#tc-calc-nav .tc-nav-item[data-key="' + k + '"]'); if (b) b.click(); }, key);
    await page.waitForTimeout(60);
}

// Обходить стани: кожна секція, «Детально»; повертає { стан: знімок } і лишає калькулятор у першій секції.
export async function snapshotStates(page) {
    const states = {};
    for (const key of CALC_SECTIONS) { await pick(page, key); states['section:' + key] = await collectDom(page); }
    await pick(page, 'route');
    await page.evaluate(() => setCalcDetail(true));
    await page.waitForTimeout(60);
    states.detail = await collectDom(page);
    await page.evaluate(() => setCalcDetail(false));
    await page.waitForTimeout(60);
    return states;
}

export const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
// Українське, що лишається в en-знімку: дозволені лише дані користувача, демо-дані, назви міст і брендів (НЕ службові підписи).
export const DATA_ALLOWED = /Тест|Агросвіт|Захід Транс|Київ|Одеса|Житомир|Умань|Вінниця|Львів|Ізмаїл|Жашків|Чорноморськ|АГ|Доступ діє до —/g;
// Єдина свідома зміна uk-тексту відносно еталона (golden НЕ перегенеровується): #contract-fx-note мав у розмітці один текст, а updateContractCurrencyUi() писав інший;
// тепер обидва місця беруть правильний за змістом (app.calc.rate_idle_time_return_cargo). Тест порівнює з еталоном, до якого застосована ця одна заміна.
export const GOLDEN_TEXT_CHANGES = [{
    pathEnd: 'contract-fx-note#text0',
    from: 'Розцінка, простій і зворотний вантаж. Витрати компанії лишаються в гривні.',
    to: 'Розцінка, простій, зворотний вантаж і супутні витрати. Решта витрат компанії лишається в гривні.',
}];
export function goldenWithChanges(golden) {
    const out = {};
    for (const [state, dom] of Object.entries(golden)) {
        out[state] = { ...dom };
        for (const change of GOLDEN_TEXT_CHANGES) for (const path of Object.keys(dom)) if (path.endsWith(change.pathEnd)) {
            if (dom[path] !== change.from) throw new Error('еталон: ' + path + ' не «' + change.from + '»');
            out[state][path] = change.to;
        }
    }
    return out;
}
export function cyrillicLeftovers(states, allowed = DATA_ALLOWED) {
    const bad = [];
    for (const [state, dom] of Object.entries(states)) for (const [path, text] of Object.entries(dom)) if (CYR.test(text.replace(allowed, ''))) bad.push(state + ' ' + path.slice(-90) + ' = ' + text);
    return bad;
}

// Справжній результат із сервера (api/calculate.js) замість заглушки: рядки «Детально», view з обсягом, подачею, зворотним вантажем і пальним.
export function seedServerResult(page, result, payload) {
    return page.evaluate(([r, body]) => {
        lastExport = { payload: body, result: r, routeName: 'Тест' };
        applyCalcResult(r, body, 'Тест', calcRequestId);
    }, [result, payload]);
}
