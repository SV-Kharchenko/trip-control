// «Храповик» покриття перекладу застосунку: кількість рядків index.html із кирилицею без TcI18n.t(...) / data-i18n* по зонах.
// Нові PR (1b-2, 1b-3) лише зменшують базові рівні; збільшення — помилка (новий український текст без ключа).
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
const isComment = (l) => /^\s*(\/\/|\/\*|\*)/.test(l);
// Рядок «неперекладений»: має кирилицю, не коментар, і не є перекладеним (TcI18n.t / data-i18n / дефолт-аргумент).
const untranslated = (l) => CYR.test(l) && !isComment(l) && !/TcI18n\.t\(|\bdemoHintT\(|\bT\(|\btr\(|data-i18n/.test(l);
const markupStart = html.indexOf('<div class="container" id="main-app">');
const registryStart = html.indexOf('<section class="card" id="registry-section"');
const cabinetStart = html.indexOf('<div id="cabinet-screen">');
const scriptStart = html.indexOf('<script>', cabinetStart);

function countLines(text, skipTranslatedAttrs = false) {
    return text.split('\n').filter((l) => untranslated(l) && !(skipTranslatedAttrs && /data-i18n/.test(l))).length;
}
const fnRanges = ZONE_FUNCTIONS.map(range).filter(Boolean);
const inFn = (pos) => fnRanges.some(([a, b]) => pos >= a && pos < b);

function jsCounts() {
    let zone = 0, rest = 0, pos = scriptStart;
    for (const l of html.slice(scriptStart).split('\n')) {
        if (untranslated(l)) { if (inFn(pos)) zone++; else rest++; }
        pos += l.length + 1;
    }
    return { zone, rest };
}

// Базові рівні (PR 1b-1). Рестарт нижче — лише коли відповідні рядки справді перекладені.
const BASELINE = { markupCalcZone: 0, markupRest: 140, jsZone: 35, jsRest: 776 };

test('храповик: розмітка оболонки й «Розрахунку рейсу» (до реєстру заявок) без неперекладених рядків, решта лише зменшується', () => {
    const calcZone = html.slice(markupStart, registryStart);
    const found = calcZone.split('\n').filter((l) => untranslated(l));
    // Дозволені винятки: демо-дані, назви брендів, значення БД
    // (плейсхолдери «—» у полях, які пише JS; демо-дані; багаторядковий переклад data-i18n-html; коментарі)
    const allowed = /Агросвіт|data-i18n|Доступ діє до —|aria-label="Реєстр|Маршрут 1|Умань|Київ|Вінниця|id="(conv-res|theme-label|res-[a-z-]+)"|Модель: після|звідти <b>|<!--/;
    const bad = found.filter((l) => !allowed.test(l));
    assert.ok(bad.length <= BASELINE.markupCalcZone, 'неперекладені рядки розмітки:\n' + bad.slice(0, 15).join('\n'));
});

test('храповик: JS-зона 1b-1 і решта JS не зростають', () => {
    const { zone, rest } = jsCounts();
    assert.ok(zone <= BASELINE.jsZone, 'JS-зона 1b-1: ' + zone + ' > ' + BASELINE.jsZone);
    assert.ok(rest <= BASELINE.jsRest, 'решта JS (для 1b-2 / 1b-3): ' + rest + ' > ' + BASELINE.jsRest);
});

test('храповик: решта розмітки (реєстр, історія, кабінет, огляд, модалки) не зростає', () => {
    const restMarkup = html.slice(registryStart, scriptStart);
    assert.ok(countLines(restMarkup) <= BASELINE.markupRest, 'решта розмітки: ' + countLines(restMarkup) + ' > ' + BASELINE.markupRest);
});

test('диагностика зон: друк поточних рівнів', () => {
    const calcZone = html.slice(markupStart, registryStart);
    console.log('# coverage', JSON.stringify({ markupCalcZone: calcZone.split('\n').filter(untranslated).length, markupRest: countLines(html.slice(registryStart, scriptStart)), ...Object.fromEntries(Object.entries(jsCounts()).map(([k, v]) => ['js' + k[0].toUpperCase() + k.slice(1), v])) }));
});
