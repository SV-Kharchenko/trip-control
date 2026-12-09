// «Храповик» покриття перекладу застосунку: кількість рядків index.html із кирилицею без TcI18n.t(...) / tHtml / plural / appLabel / data-i18n* по зонах.
// Рядки, де кирилиця лише в коментарі (// … або /* … */, <!-- … -->), не рахуються.
// «0» чесний: український текст, який лишається свідомо, позначається маркерами з обов'язковою причиною:
//   JS:      // i18n-uk-source:start <причина> … // i18n-uk-source:end   (регіон: джерела підписів, експорти, адмінка, KP-only, фікстури)
//            // i18n-keep: <причина>                                    (канонічне українське значення; в кінці рядка або окремим рядком над ним)
//   розмітка: <!-- i18n-uk-source:start <причина> --> … <!-- i18n-uk-source:end -->
// Сумарні лічильники маркованих рядків (ignoredRegionLines, keepLines) можуть лише спадати від BASELINE.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const ZONE_FUNCTIONS = ['buildOnePage', 'updateOnePage', 'applyCalcResult', 'onExtrasToggle', 'stepSummaryText', 'updateStepSummaries', 'paintProfitHero', 'arrangeDispatcherForm', 'writeTripActual',
    'syncRateMode', 'updateRouteBar', 'cascadeRows', 'initMap', 'calculateGoogleRoute', 'calculateBackhaulRoute', 'applyMainRoute', 'syncTrialBanner', 'runPoiSegments', 'paintRouteOverlays',
    'loadGoogleMaps', 'saveRouteTemplate', 'renderVehicleFace', 'saveCalculation', 'renderMergedRecent', 'updateMapRouteLabel', 'syncBillingBanner', 'renderVehicleMenuList', 'renderVehicleBreakdown',
    'renderVehicleTons', 'updateContractCurrencyUi', 'renderCostWarnings', 'renderTemplateList', 'removeTemplate', 'fillDemoTrip', 'fetchNBURates', 'roleLabel', 'paintCascade', 'paintKpiBar',
    'paintPreviewRouteAlts', 'poiFailureText', 'poiPresentation', 'recomputeDemoOsmRoute', 'initDemoOsmRoute', 'renderRouteAlternatives', 'renderKpiSparklines', 'renderChart', 'trialBackhaulRoute',
    'trialGoogleRoute', 'trialMapsNote', 'trialMapsStatus', 'trialOsmRoute', 'trialRefund', 'trialTake', 'searchPOIsAlongRoute', 'toggleMapExpand', 'toggleResultDock', 'updateVehicleSplitNote',
    'variantKmMinText', 'variantNoteText', 'routeVariantLabel', 'opFuelMissing', 'opAccRow', 'setRateDelta', 'syncStudioSums', 'syncTrailerExtras', 'demoSaveLimitText', 'fxSuffix', 'notifySaved',
    'notifySaveError', 'applyTripInputs', 'applyLandingDraft', 'applySampleTripIfEmpty', 'viewLabel', 'headerInitials', 'syncHeaderChrome', 'tcModal', 'showCalcStep', 'calcMenuSummary', 'setRouteBusy',
    'addWaypointRow', 'addPoiMarker', 'billingStatusText', 'refreshSetupChecklist'];

// Діапазон тіла функції (з урахуванням рядків і коментарів)
function range(name) {
    const m = new RegExp('\\n    (?:async )?function ' + name + '\\(').exec(html);
    if (!m) return null;
    const start = m.index + 1;
    let i = html.indexOf('{', html.indexOf(')', start)), depth = 0, mode = null;
    for (; i < html.length; i++) {
        const c = html[i], n = html[i + 1];
        if (mode === 'line') { if (c === '\n') mode = null; continue; }
        if (mode === 'block') { if (c === '*' && n === '/') { mode = null; i++; } continue; }
        if (mode) { if (c === '\\') { i++; continue; } if (c === mode) mode = null; continue; }
        if (c === '/' && n === '/') { mode = 'line'; continue; }
        if (c === '/' && n === '*') { mode = 'block'; continue; }
        if (c === "'" || c === '"' || c === '`') { mode = c; continue; }
        if (c === '{') depth++;
        if (c === '}') { depth--; if (depth === 0) return [start, i + 1]; }
    }
    return null;
}
// Рядок «перекладений»: TcI18n.t / tHtml / plural / appLabel / appDaysWord, демо-підказка, data-i18n*.
const TRANSLATED = /TcI18n\.(?:t|tHtml|plural)\(|\bappLabel\(|\bappDaysWord\(|\bdemoHintT\(|\bT\(|\btr\(|data-i18n/;

const markupStart = html.indexOf('<div class="container" id="main-app">');
const registryStart = html.indexOf('<section class="card" id="registry-section"');
const cabinetStart = html.indexOf('<div id="cabinet-screen">');
const scriptStart = html.indexOf('<script>', cabinetStart);

// Код рядка без коментарів: у розмітці прибираємо <!-- … -->, у JS — // … і /* … */ (з урахуванням лапок). Стан блочних коментарів тече між рядками.
function stripComments(line, isJs, st) {
    let out = '', i = 0;
    const endTok = isJs ? '*/' : '-->';
    if (st.block) {
        const e = line.indexOf(endTok);
        if (e < 0) return '';
        st.block = false;
        i = e + endTok.length;
    }
    let q = null;
    for (; i < line.length; i++) {
        const c = line[i], n = line[i + 1];
        if (isJs) {
            if (q) { out += c; if (c === '\\') { out += line[i + 1] || ''; i++; } else if (c === q) q = null; continue; }
            if (c === '/' && n === '/') break;
            if (c === '/' && n === '*') { const e = line.indexOf('*/', i + 2); if (e < 0) { st.block = true; break; } i = e + 1; continue; }
            if (c === "'" || c === '"' || c === '`') { q = c; out += c; continue; }
            out += c;
        } else {
            if (line.startsWith('<!--', i)) { const e = line.indexOf('-->', i + 4); if (e < 0) { st.block = true; break; } i = e + 2; continue; }
            out += c;
        }
    }
    return out;
}
const MARK_START = /i18n-uk-source:start(?:\s+(.*?))?\s*(?:-->|\*\/)?\s*$/;
const MARK_END = /i18n-uk-source:end\b/;
const KEEP = /i18n-keep:(?:\s*(.*?))?\s*(?:-->|\*\/)?\s*$/;

// Розбір усього файлу: для кожного рядка — зона, чи неперекладений, чи в регіоні, чи keep; плюс помилки розмітки маркерів.
function analyze() {
    const lines = html.split('\n');
    const calcZoneEnd = registryStart, fnRanges = ZONE_FUNCTIONS.map(range).filter(Boolean);
    const st = { block: false };
    const res = { markupCalcZone: 0, markupRest: 0, jsZone: 0, jsRest: 0, ignoredRegionLines: 0, keepLines: 0, errors: [], bad: { markupCalcZone: [], markupRest: [], jsZone: [], jsRest: [] } };
    let pos = 0, region = null, keepNext = null;
    lines.forEach((l, idx) => {
        const lineStart = pos;
        pos += l.length + 1;
        const isJs = lineStart >= scriptStart;
        const inMarkup = lineStart >= markupStart && !isJs;
        const code = stripComments(l, isJs, st);
        const no = idx + 1;
        if (lineStart >= markupStart) {
            const s = MARK_START.exec(l);
            if (s && /i18n-uk-source:start/.test(l)) {
                if (region) res.errors.push('рядок ' + no + ': вкладений i18n-uk-source:start (відкритий з ' + region.line + ')');
                else if (!s[1] || s[1].trim().length < 8) res.errors.push('рядок ' + no + ': i18n-uk-source:start без причини');
                else region = { line: no };
                return;
            }
            if (MARK_END.test(l)) {
                if (!region) res.errors.push('рядок ' + no + ': i18n-uk-source:end без start');
                region = null;
                return;
            }
        }
        const k = KEEP.exec(l);
        const hasKeep = /i18n-keep:/.test(l);
        if (hasKeep && (!k || !k[1] || k[1].trim().length < 4)) res.errors.push('рядок ' + no + ': i18n-keep без причини');
        const standaloneKeep = hasKeep && /^\s*(\/\/|<!--|\/\*)/.test(l);
        if (standaloneKeep) { keepNext = no; return; }
        const keepHere = hasKeep || keepNext === no - 1;
        keepNext = null;
        if (lineStart < markupStart) return;
        if (!CYR.test(code) || TRANSLATED.test(code)) return;
        if (region) { res.ignoredRegionLines++; return; }
        if (keepHere) { res.keepLines++; return; }
        let zone;
        if (inMarkup) {
            zone = lineStart < calcZoneEnd ? 'markupCalcZone' : 'markupRest';
            // демо-дані, назви брендів, значення БД у розмітці оболонки (плейсхолдери «—» у полях, які пише JS)
            if (zone === 'markupCalcZone' && /Агросвіт|Доступ діє до —|aria-label="Реєстр|Маршрут 1|Умань|Київ|Вінниця|id="(conv-res|theme-label|res-[a-z-]+)"|Модель: після|звідти <b>/.test(l)) return;
        } else if (isJs) zone = fnRanges.some(([a, b]) => lineStart >= a && lineStart < b) ? 'jsZone' : 'jsRest';
        else return;
        res[zone]++;
        res.bad[zone].push(no + ': ' + l.trim().slice(0, 160));
    });
    if (region) res.errors.push('i18n-uk-source:start з рядка ' + region.line + ' не закритий');
    return res;
}
const R = analyze();

// Базові рівні. Зони розмітки й JS — 0 (поза маркерами); маркований текст (регіони, keep) може лише спадати.
const BASELINE = { markupCalcZone: 0, markupRest: 0, jsZone: 8, jsRest: 69, ignoredRegionLines: 228, keepLines: 48 }; // частина A (1b-3): решта JS — факт-редактор, пропозиція, залишки 1b-1; частина B опускає до 0

test('маркери i18n-uk-source / i18n-keep: парні, не вкладені, з причиною', () => {
    assert.deepEqual(R.errors, []);
});

test('храповик: розмітка оболонки й «Розрахунку рейсу» без неперекладених рядків', () => {
    assert.ok(R.markupCalcZone <= BASELINE.markupCalcZone, 'неперекладені рядки розмітки:\n' + R.bad.markupCalcZone.slice(0, 15).join('\n'));
});

test('храповик: решта розмітки (реєстр, історія, кабінет, огляд, модалки) не зростає', () => {
    assert.ok(R.markupRest <= BASELINE.markupRest, 'решта розмітки: ' + R.markupRest + ' > ' + BASELINE.markupRest + '\n' + R.bad.markupRest.slice(0, 15).join('\n'));
});

test('храповик: JS-зона 1b-1 і решта JS не зростають', () => {
    assert.ok(R.jsZone <= BASELINE.jsZone, 'JS-зона 1b-1: ' + R.jsZone + ' > ' + BASELINE.jsZone + '\n' + R.bad.jsZone.slice(0, 15).join('\n'));
    assert.ok(R.jsRest <= BASELINE.jsRest, 'решта JS: ' + R.jsRest + ' > ' + BASELINE.jsRest + '\n' + R.bad.jsRest.slice(0, 25).join('\n'));
});

test('храповик: марковані регіони й i18n-keep не зростають', () => {
    assert.ok(R.ignoredRegionLines <= BASELINE.ignoredRegionLines, 'рядків у i18n-uk-source: ' + R.ignoredRegionLines + ' > ' + BASELINE.ignoredRegionLines);
    assert.ok(R.keepLines <= BASELINE.keepLines, 'рядків з i18n-keep: ' + R.keepLines + ' > ' + BASELINE.keepLines);
});

test('диагностика зон: друк поточних рівнів', () => {
    const { bad, errors, ...rest } = R;
    console.log('# coverage', JSON.stringify(rest));
    // COV_DUMP=1: повний перелік неперекладених рядків (для роботи над храповиком)
    if (process.env.COV_DUMP) for (const zone of Object.keys(bad)) for (const l of bad[zone]) console.log('# bad ' + zone + ' ' + l);
});
