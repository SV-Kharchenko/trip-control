// Авто для ТТН (етап 4b): поля ТЗ (нові колонки fleet_vehicles) і строки ТО / страхування — та сама логіка підсвітки,
// що в картці авто сайту (fleetDocState в index.html): прострочено — червоний, до N днів — жовтий (N = 30 за замовчуванням).
import { parseNum } from './ttn.js';
import { lazyPair, tr, uiDecimal } from './i18n.js';

export const FLEET_DOCS = [
    lazyPair('oscpv_on', () => tr('kpa.fleet.doc_oscpv', 'ОСЦПВ')),
    lazyPair('kasko_on', () => tr('kpa.fleet.doc_kasko', 'КАСКО')),
    lazyPair('green_card_on', () => tr('kpa.fleet.doc_green', 'Зелена карта')),
    lazyPair('inspection_on', () => tr('kpa.fleet.doc_inspection', 'Техогляд')),
    lazyPair('tachograph_on', () => tr('kpa.fleet.doc_tachograph', 'Тахограф')),
    lazyPair('service_on', () => tr('kpa.fleet.doc_service', 'ТО')),
];
export const FLEET_WARN_DAYS = 30;

export function daysLeft(expiresOn, today) {
    const exp = String(expiresOn || '').slice(0, 10);
    const now = String(today || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exp) || !/^\d{4}-\d{2}-\d{2}$/.test(now)) return null;
    return Math.round((Date.parse(exp + 'T00:00:00Z') - Date.parse(now + 'T00:00:00Z')) / 86400000);
}

// 'empty' | 'overdue' | 'soon' | 'ok'.
export function docState(expiresOn, today, warnDays = FLEET_WARN_DAYS) {
    const days = daysLeft(expiresOn, today);
    if (days === null) return 'empty';
    if (days < 0) return 'overdue';
    if (days <= warnDays) return 'soon';
    return 'ok';
}

// Бейдж на згорнутому заголовку блоку «Додаткова інформація про ТО і Страхування»: кількість жовтих / червоних строків.
export function fleetBadge(vehicle, today, warnDays = FLEET_WARN_DAYS) {
    let overdue = 0;
    let soon = 0;
    for (const [key] of FLEET_DOCS) {
        const state = docState(vehicle && vehicle[key], today, warnDays);
        if (state === 'overdue') overdue += 1;
        else if (state === 'soon') soon += 1;
    }
    if (overdue) return { tone: 'overdue', count: overdue + soon, text: tr('kpa.fleet.badge_overdue', '{n} · прострочено', { n: overdue + soon }) };
    if (soon) return { tone: 'soon', count: soon, text: tr('kpa.fleet.badge_soon', '{n} · скоро', { n: soon }) };
    return null;
}

// Поля ТЗ для kp_vehicle_save — ті самі межі, що CHECK-и fleet_vehicles: тексти ≤ 100 без керівних символів,
// габарити 0 < x ≤ 30 м, тара й макс. маса 0 < x ≤ 100 т, тара < макс. маси. → { data, errors }.
export function validateVehicleTtn(input) {
    const errors = {};
    const data = {};
    for (const key of ['vehicle_type', 'trailer_make_model']) {
        const text = String(input[key] == null ? '' : input[key]).trim();
        if (text.length > 100) errors[key] = tr('kpa.fleet.max_100', 'До 100 символів');
        else if (/[\u0000-\u001F\u007F]/.test(text)) errors[key] = tr('kpa.fleet.no_control', 'Без службових символів');
        data[key] = text || null;
    }
    for (const [key, max] of [['length_m', 30], ['width_m', 30], ['height_m', 30], ['tare_t', 100], ['max_mass_t', 100]]) {
        const n = parseNum(input[key]);
        if (n !== null && (Number.isNaN(n) || n <= 0 || n > max)) errors[key] = max === 30 ? tr('kpa.fleet.range_m', 'Більше 0, до {max} м', { max }) : tr('kpa.fleet.range_t', 'Більше 0, до {max} т', { max });
        data[key] = n === null || Number.isNaN(n) ? null : n;
    }
    if (!errors.tare_t && !errors.max_mass_t && data.tare_t !== null && data.max_mass_t !== null && data.tare_t >= data.max_mass_t) {
        errors.tare_t = tr('kpa.fleet.e_tare', 'Тара має бути меншою за максимально дозволену масу');
    }
    data.default_driver_id = input.default_driver_id || null;
    return { data, errors };
}

// Тара й макс. маса причепа (kp_trailer_save, CHECK fleet_trailers): 0 < x ≤ 100 т, макс. маса не менша за тару.
// → { data: { tare_t, max_mass_t }, errors }.
export function validateTrailerMasses(input) {
    const errors = {};
    const data = {};
    for (const key of ['tare_t', 'max_mass_t']) {
        const n = parseNum(input[key]);
        if (n !== null && (Number.isNaN(n) || n <= 0 || n > 100)) errors[key] = tr('kpa.fleet.range_t', 'Більше 0, до {max} т', { max: 100 });
        data[key] = n === null || Number.isNaN(n) ? null : n;
    }
    if (!errors.tare_t && !errors.max_mass_t && data.tare_t !== null && data.max_mass_t !== null && data.tare_t > data.max_mass_t) {
        errors.max_mass_t = tr('kpa.fleet.e_max_mass', 'Макс. маса не може бути меншою за тару');
    }
    return { data, errors };
}

export const TRAILER_CAPACITY_TOLERANCE_T = 0.5;
const kgOf = (value) => { const n = parseNum(value); return n === null || Number.isNaN(n) ? null : Math.round(n * 1000); };

// Підказка «вантажопідйомність = макс. маса − тара» (кг цілими, без похибок float) і попередження, якщо заявлена
// вантажопідйомність причепа розходиться з розрахунковою більше ніж на 0,5 т. → { calc: число т | null, text, warning }.
export function trailerCapacityNote(tare, maxMass, capacity) {
    const t = kgOf(tare);
    const m = kgOf(maxMass);
    const c = kgOf(capacity);
    const fmt = (kgValue) => uiDecimal(kgValue / 1000);
    const base = tr('kpa.fleet.cap_formula', 'Вантажопідйомність = макс. маса − тара');
    if (t === null || m === null || m < t) return { calc: null, text: base + '.', warning: '' };
    const calc = (m - t) / 1000;
    const warning = c !== null && Math.abs(c - (m - t)) > Math.round(TRAILER_CAPACITY_TOLERANCE_T * 1000)
        ? tr('kpa.fleet.cap_warn', 'Вантажопідйомність причепа ({c} т) розходиться з розрахунковою ({calc} т) більше ніж на 0,5 т: перевірте тару, макс. масу чи вантажопідйомність', { c: fmt(c), calc: fmt(m - t) })
        : '';
    return { calc, text: tr('kpa.fleet.cap_value', '{base}: {value} т.', { base, value: fmt(m - t) }), warning };
}

const DRIVER_LICENSE = /^[0-9A-ZА-ЯҐЄІЇ]{1,30}$/; // i18n-keep: літери номера посвідчення

// Персональні дані водія (картка водія): телефон, паспорт, ІПН / РНОКПП (рівно 10 цифр), адреса. У ТТН не потрапляють.
// Ті самі правила, що в CHECK-обмеженнях і kp_driver_details_save (міграція 20261028095424).
export function validateDriverDetails(input) {
    const errors = {};
    const src = input || {};
    const phone = String(src.phone || '').replace(/[\s()\-]/g, '');
    const passport = String(src.passport || '').replace(/\s/g, '').toUpperCase();
    const ipn = String(src.ipn || '').replace(/\s/g, '');
    const address = String(src.address || '').replace(/\s+/g, ' ').trim();
    if (phone && !/^\+?[0-9]{10,15}$/.test(phone)) errors.phone = tr('kpa.fleet.e_phone', 'Телефон: 10–15 цифр, напр. +380671234567');
    if (passport && !/^([A-ZА-ЯІЇЄҐ]{2}[0-9]{6}|[0-9]{9})$/.test(passport)) errors.passport = tr('kpa.fleet.e_passport', 'Серія й номер: 2 літери + 6 цифр (АА123456) або ID-картка з 9 цифр'); // i18n-keep: літери серії паспорта в перевірці
    if (ipn && !/^[0-9]{10}$/.test(ipn)) errors.ipn = tr('kpa.fleet.e_ipn', 'ІПН / РНОКПП — рівно 10 цифр');
    if (address.length > 300) errors.address = tr('kpa.fleet.e_address', 'Адреса — до 300 символів');
    return { data: { phone: phone || null, passport: passport || null, ipn: ipn || null, address: address || null }, errors };
}

export function validateDriver(input) {
    const errors = {};
    const full_name = String(input.full_name || '').replace(/\s+/g, ' ').trim();
    const license_no = String(input.license_no || '').replace(/\s+/g, '').toUpperCase();
    if (!full_name) errors.full_name = tr('kpa.fleet.e_name', 'Вкажіть ПІБ водія');
    else if (full_name.length > 200) errors.full_name = tr('kpa.fleet.max_200', 'До 200 символів');
    if (license_no && !DRIVER_LICENSE.test(license_no)) errors.license_no = tr('kpa.fleet.e_license', 'Серія й номер посвідчення: літери й цифри, до 30');
    return { data: { full_name, license_no: license_no || null }, errors };
}
