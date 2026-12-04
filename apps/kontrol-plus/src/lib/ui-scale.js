// Масштаб інтерфейсу Контроль+: чиста логіка (без DOM). Масштаб — це змінна --ui-scale і базовий font-size на <html>
// (calc(16px * var(--ui-scale))), тож усе, що в rem/em, росте разом; zoom і transform не використовуються.
// Така сама логіка продубльована в public/kp-entry.js (ранній застосунок у <head>, до першого кадру); тест
// tests/ui-scale.test.mjs перевіряє, що обидві дають однаковий результат на всіх порогах.
export const UI_SCALE_KEY = 'kp.uiScale';
export const SCALE_MIN = 80;
export const SCALE_MAX = 130;
export const SCALE_STEP = 5;
export const SCALE_DEFAULT = 100;
// Нижче цієї ширини вікна (телефон, TWA) контролу немає, а масштаб завжди 100%.
export const SCALE_MOBILE_MAX = 768;

// Ширина вікна → авто-масштаб, %. Пороги: <1280 → 85; 1280–1439 → 90 (1366); 1440–1799 → 95; 1800–2199 → 100 (1920);
// 2200–2799 → 110; ≥2800 → 120.
const AUTO_STEPS = [[2800, 120], [2200, 110], [1800, 100], [1440, 95], [1280, 90]];
export function autoScale(width) {
    const w = Number(width);
    if (!Number.isFinite(w)) return SCALE_DEFAULT;
    for (const [from, value] of AUTO_STEPS) if (w >= from) return value;
    return 85;
}

// Найближчий крок 5% у діапазоні 80–130; сміття → 100.
export function clampScale(value) {
    if (value === null || value === undefined || value === '') return SCALE_DEFAULT;
    const n = Number(value);
    if (!Number.isFinite(n)) return SCALE_DEFAULT;
    const stepped = Math.round(n / SCALE_STEP) * SCALE_STEP;
    return Math.min(SCALE_MAX, Math.max(SCALE_MIN, stepped));
}

// delta — +1 або −1 крок.
export function stepScale(value, delta) {
    return clampScale(clampScale(value) + delta * SCALE_STEP);
}

export function isMobileWidth(width) {
    return Number(width) < SCALE_MOBILE_MAX;
}

export const DEFAULT_PREF = Object.freeze({ mode: 'auto', value: SCALE_DEFAULT });

// Збережене значення (рядок JSON) → { mode, value }. Нове або зіпсоване → авто.
export function parsePref(raw) {
    if (!raw) return { ...DEFAULT_PREF };
    let data;
    try { data = JSON.parse(raw); } catch { return { ...DEFAULT_PREF }; }
    if (!data || typeof data !== 'object' || (data.mode !== 'auto' && data.mode !== 'manual')) return { ...DEFAULT_PREF };
    return { mode: data.mode, value: clampScale(data.value) };
}

export function readPref(storage) {
    try { return parsePref(storage.getItem(UI_SCALE_KEY)); } catch { return { ...DEFAULT_PREF }; }
}

export function writePref(storage, pref) {
    const clean = { mode: pref.mode === 'manual' ? 'manual' : 'auto', value: clampScale(pref.value) };
    try { storage.setItem(UI_SCALE_KEY, JSON.stringify(clean)); } catch { /* приватний режим: масштаб діє до перезавантаження */ }
    return clean;
}

// Підсумковий масштаб, %: телефон — завжди 100, «авто» — за шириною, «вручну» — збережене значення.
export function effectiveScale(pref, width) {
    if (isMobileWidth(width)) return SCALE_DEFAULT;
    return pref.mode === 'manual' ? clampScale(pref.value) : autoScale(width);
}

// Ручна зміна (−/+/повзунок/«Скинути») вимикає «Авто» до наступного натискання «Авто».
export function manualPref(value) {
    return { mode: 'manual', value: clampScale(value) };
}
export function autoPref(width) {
    return { mode: 'auto', value: autoScale(width) };
}
