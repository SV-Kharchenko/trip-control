// Подорожній лист вантажного автомобіля (типова форма № 2, наказ 488/346): чиста логіка без DOM — розрахунок пробігу й
// пального (та сама формула, що kp_trip_sheet_close / kp_trip_sheet_fuel_norm у базі), форма → payload, тексти розділів
// для картки, PDF і Excel, помилки. Усе, що називається trip_sheet, — подорожній лист; ТТН — окремо (lib/ttn.js).
// Персональні дані водія (телефон, паспорт, ІПН, адреса) сюди не потрапляють: у payload йдуть лише ПІБ, посвідчення, табельний.
import { fmtDate, fmtUiDate } from './format.js';
import { errorText } from './errors.js';
import { ttnErrorText } from './ttn.js';
import { tr, uiDecimal, ukTr } from './i18n.js';

export const TS_STATUS_LABELS = { get issued() { return tr('kpa.ts.st_issued', 'Видано'); }, get closed() { return tr('kpa.ts.st_closed', 'Закрито'); }, get cancelled() { return tr('kpa.pay.cancelled', 'Анульовано'); } };
export const TS_FORM_NO = 'Типова форма № 2'; // i18n-keep: форма документа
export const TS_FORM_REF = 'Подорожній лист вантажного автомобіля (типова форма № 2, наказ Мінтрансу та Мінстату від 29.12.1995 № 488/346)'; // i18n-keep: форма документа

export const TS_FIELD_LABELS = {
    get doc_date() { return tr('kpa.ts.f_doc_date', 'Дата видачі'); }, get number() { return tr('kpa.ts.f_number', 'Номер'); }, get series() { return tr('kpa.ts.f_series', 'Серія'); }, get valid_from() { return tr('kpa.ts.f_valid_from', 'Дійсний з'); }, get valid_to() { return tr('kpa.ts.f_valid_to', 'Дійсний по'); },
    get 'driver.full_name'() { return tr('kpa.ts.f_drv_name', 'Водій: ПІБ'); }, get 'driver.license_no'() { return tr('kpa.ts.f_drv_license', 'Водій: посвідчення'); }, get 'driver.tab_no'() { return tr('kpa.ts.f_drv_tab', 'Водій: табельний номер'); },
    get 'vehicle.make_model'() { return tr('kpa.ts.f_veh_model', 'Автомобіль: марка, модель'); }, get 'vehicle.reg_number'() { return tr('kpa.ts.f_veh_reg', 'Автомобіль: держномер'); }, get 'vehicle.garage_no'() { return tr('kpa.ts.f_veh_garage', 'Автомобіль: гаражний номер'); },
    get 'vehicle.trailer_make_model'() { return tr('kpa.ts.f_trl_model', 'Причіп: марка'); }, get 'vehicle.trailer_reg_number'() { return tr('kpa.ts.f_trl_reg', 'Причіп: держномер'); },
    get 'vehicle.fuel_load'() { return tr('kpa.ts.f_fuel_load', 'Норма з вантажем, л/100 км'); }, get 'vehicle.fuel_empty'() { return tr('kpa.ts.f_fuel_empty', 'Норма порожнього, л/100 км'); },
    get 'task.customer'() { return tr('kpa.ts.customer', 'Замовник'); }, get 'task.route_from'() { return tr('kpa.ts.from', 'Звідки'); }, get 'task.route_to'() { return tr('kpa.ts.to', 'Куди'); }, get 'task.feed_point'() { return tr('kpa.ts.feed', 'Подача'); }, get 'task.via'() { return tr('kpa.ts.via', 'Проміжні точки'); },
    get 'task.cargo'() { return tr('kpa.ts.cargo', 'Вантаж'); }, get 'task.tonnage'() { return tr('kpa.ts.cargo_mass', 'Маса вантажу, т'); }, get 'task.loaded_km'() { return tr('kpa.ts.tot_loaded', 'Пробіг із вантажем, км'); },
    get 'depart.at'() { return tr('kpa.ts.f_depart_at', 'Виїзд: дата і час'); }, get 'depart.odometer'() { return tr('kpa.ts.f_depart_odo', 'Виїзд: спідометр, км'); }, get 'depart.fuel_left'() { return tr('kpa.ts.f_depart_fuel', 'Виїзд: залишок пального, л'); },
    get 'depart.fuel_issued'() { return tr('kpa.ts.fuel_issued', 'Видано пального, л'); }, get 'depart.fuel_kind'() { return tr('kpa.ts.fuel_kind', 'Марка пального'); },
    get dispatcher() { return tr('kpa.ts.m_dispatcher', 'Диспетчер: ПІБ'); }, get 'medical.ok'() { return tr('kpa.ts.m_medical_ok', 'Допущений до рейсу'); },
    get 'medical.by'() { return tr('kpa.ts.f_medical_by', 'Передрейсовий медогляд: хто'); }, get 'medical.at'() { return tr('kpa.ts.f_medical_at', 'Передрейсовий медогляд: коли'); },
    get 'tech.by'() { return tr('kpa.ts.f_tech_by', 'Технічний огляд: хто'); }, get 'tech.at'() { return tr('kpa.ts.f_tech_at', 'Технічний огляд: коли'); }, get 'tech.ok'() { return tr('kpa.ts.f_tech_ok', 'Технічно справний'); },
    get 'stages.customer'() { return tr('kpa.ts.f_stage_customer', 'Етап: замовник'); }, get 'stages.ttn_no'() { return tr('kpa.ts.f_stage_ttn', 'Етап: № ТТН'); }, get 'stages.load_point'() { return tr('kpa.ts.f_stage_load', 'Етап: пункт завантаження'); }, get 'stages.unload_point'() { return tr('kpa.ts.f_stage_unload', 'Етап: пункт розвантаження'); },
    get 'stages.arrive_load_at'() { return tr('kpa.ts.f_stage_arr_load', 'Етап: прибуття на завантаження'); }, get 'stages.depart_load_at'() { return tr('kpa.ts.f_stage_dep_load', 'Етап: вибуття із завантаження'); },
    get 'stages.arrive_unload_at'() { return tr('kpa.ts.f_stage_arr_unload', 'Етап: прибуття на розвантаження'); }, get 'stages.depart_unload_at'() { return tr('kpa.ts.f_stage_dep_unload', 'Етап: вибуття з розвантаження'); },
    get 'stages.loaded_km'() { return tr('kpa.ts.f_stage_km', 'Етап: км з вантажем'); }, get 'stages.tonnage'() { return tr('kpa.ts.f_stage_t', 'Етап: тонни'); },
    get 'refuels.liters'() { return tr('kpa.ts.f_rf_liters', 'Дозаправка: літри'); }, get 'refuels.price_per_l'() { return tr('kpa.ts.f_rf_price', 'Дозаправка: ціна за л'); }, get 'refuels.refuel_at'() { return tr('kpa.ts.f_rf_at', 'Дозаправка: дата й час'); },
    get 'refuels.place'() { return tr('kpa.ts.f_rf_place', 'Дозаправка: місце / АЗС'); }, get 'refuels.pay_method'() { return tr('kpa.ts.f_rf_pay', 'Дозаправка: спосіб оплати'); }, get 'refuels.receipt_no'() { return tr('kpa.ts.f_rf_receipt', 'Дозаправка: № чека'); },
    get medical_at() { return tr('kpa.ts.f_med_at', 'Медогляд: дата й час'); }, get tech_at() { return tr('kpa.ts.f_mech_at', 'Механік: дата й час'); }, get medical_post_at() { return tr('kpa.ts.m_post_at', 'Медогляд після рейсу: дата й час'); }, get mech_return_at() { return tr('kpa.ts.m_return_at', 'Механік при поверненні: дата й час'); },
    get return_at() { return tr('kpa.ts.f_return_at', 'Повернення: дата і час'); }, get return_odometer() { return tr('kpa.ts.f_return_odo', 'Повернення: спідометр, км'); }, get return_fuel_left() { return tr('kpa.ts.f_return_fuel', 'Повернення: залишок пального, л'); },
};

export const TS_REQUIRED = [
    'driver.full_name', 'driver.license_no', 'vehicle.make_model', 'vehicle.reg_number', 'task.route_from', 'task.route_to',
    'depart.at', 'depart.odometer', 'depart.fuel_left',
];

const hasValue = (v) => v !== null && v !== undefined && String(v).trim() !== '';
export function toNum(value) {
    if (!hasValue(value)) return null;
    const n = Number(String(value).trim().replace(/\s/g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
}
const round1 = (n) => Math.round(n * 10) / 10;

// Нормативна витрата, л. loadedKm (пробіг із вантажем) не задано → null: весь пробіг за нормою завантаженого не рахуємо
// (тоді в картці «—» з підказкою, див. NORM_NEEDS_LOADED_KM). Немає потрібної норми → null.
export const normNeedsLoadedKm = (tr = ukTr) => tr('kpa.ts.norm_needs_km', 'Вкажіть пробіг із вантажем у завданні — без нього норму не рахуємо');
export const NORM_NEEDS_LOADED_KM = normNeedsLoadedKm();
export function fuelNorm(distance, loadedKm, fuelLoad, fuelEmpty) {
    const dist = toNum(distance);
    if (dist === null || Number.isNaN(dist) || dist < 0) return null;
    const load = toNum(fuelLoad);
    const empty = toNum(fuelEmpty);
    const lk = toNum(loadedKm);
    if (lk === null || Number.isNaN(lk)) return null;
    const loaded = Math.min(Math.max(lk, 0), dist);
    const emptyKm = dist - loaded;
    const hasLoad = load !== null && !Number.isNaN(load);
    const hasEmpty = empty !== null && !Number.isNaN(empty);
    if ((loaded > 0 && !hasLoad) || (emptyKm > 0 && !hasEmpty)) return null;
    return round1(loaded * (hasLoad ? load : 0) / 100 + emptyKm * (hasEmpty ? empty : 0) / 100);
}

// Пробіг = спідометр повернення − виїзду; фактична витрата = залишок виїзду + видано + дозаправки − залишок повернення; різниця = факт − норма
// (плюс — перевитрата, мінус — економія). Невалідні вхідні дані → errors.
export function calcTripSheet(input) {
    const i = input || {};
    const errors = {};
    const odo0 = toNum(i.depart_odometer);
    const odo1 = toNum(i.return_odometer);
    const left0 = toNum(i.depart_fuel_left);
    const left1 = toNum(i.return_fuel_left);
    const issued = toNum(i.fuel_issued) ?? 0;
    // Дозаправки в дорозі (сума літрів); без них — 0, як і раніше.
    const refueled = toNum(i.fuel_refueled) ?? 0;
    if (odo0 === null || Number.isNaN(odo0)) errors.depart_odometer = tr('kpa.ts.need_depart_odo', 'Вкажіть спідометр при виїзді');
    if (odo1 === null || Number.isNaN(odo1)) errors.return_odometer = tr('kpa.ts.need_return_odo', 'Вкажіть спідометр при поверненні');
    else if (odo0 !== null && !Number.isNaN(odo0) && odo1 < odo0) errors.return_odometer = tr('kpa.ts.not_less_depart', 'Не менше, ніж при виїзді');
    if (left0 === null || Number.isNaN(left0)) errors.depart_fuel_left = tr('kpa.ts.need_depart_fuel', 'Вкажіть залишок при виїзді');
    if (left1 === null || Number.isNaN(left1)) errors.return_fuel_left = tr('kpa.ts.need_left_return', 'Вкажіть залишок при поверненні');
    if (Object.keys(errors).length) return { distance_km: null, fuel_actual: null, fuel_norm: null, fuel_diff: null, errors };
    const distance = Math.round(odo1 - odo0);
    const actual = round1(left0 + issued + (Number.isNaN(refueled) ? 0 : refueled) - left1);
    if (actual < 0) errors.return_fuel_left = tr('kpa.ts.left_too_big', 'Залишок більший, ніж було пального (з видачею і дозаправками)');
    const norm = fuelNorm(distance, i.loaded_km, i.fuel_load, i.fuel_empty);
    return { distance_km: distance, fuel_actual: actual, fuel_norm: norm, fuel_diff: norm === null ? null : round1(actual - norm), errors };
}

// ---- Дата / час: поле datetime-local (YYYY-MM-DDTHH:mm, київський час) ↔ ISO із зсувом ----
export function kyivOffset(localIso) {
    const [date, time = '00:00'] = String(localIso).split('T');
    const probe = new Date(`${date}T${time}:00Z`);
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Kyiv', timeZoneName: 'longOffset' }).formatToParts(probe);
    const name = (parts.find((p) => p.type === 'timeZoneName') || {}).value || 'GMT+02:00';
    return name === 'GMT' ? '+00:00' : name.replace('GMT', '');
}
export function localToIso(value) {
    if (!hasValue(value)) return null;
    const v = String(value).slice(0, 16);
    return `${v}:00${kyivOffset(v)}`;
}
export function isoToLocal(iso) {
    if (!iso) return '';
    const parts = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .format(new Date(iso));
    return parts.replace(' ', 'T');
}
// date — fmtDate (документи) або fmtUiDate (екран).
export function fmtDateTime(iso, date = fmtDate) {
    if (!iso) return '—';
    const local = isoToLocal(iso);
    return `${date(local.slice(0, 10))} ${local.slice(11, 16)}`;
}

// ---- Форма ----
export function emptyTripSheet(today) {
    return {
        doc_date: today, series: '', valid_from: today, valid_to: today, client_id: '',
        driver: { id: '', full_name: '', license_no: '', tab_no: '' },
        vehicle_id: '', trailer_id: '',
        vehicle: { make_model: '', reg_number: '', garage_no: '', trailer_make_model: '', trailer_reg_number: '', fuel_load: '', fuel_empty: '' },
        task: { customer: '', route_from: '', feed_point: '', via: '', route_to: '', cargo: '', tonnage: '', loaded_km: '', planned_km: '' },
        depart: { at: '', odometer: '', fuel_left: '', fuel_issued: '', fuel_kind: 'ДП' }, // i18n-keep: марка пального в документі
        medical: { by: '', at: '', ok: false }, tech: { by: '', at: '', ok: true }, dispatcher: '',
    };
}

const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);

// Відповідь kp_calc_doc_prefill → поля форми. Строк дії: з дати рейсу на розрахункову тривалість (днів, мінімум 1).
export function tsFromPrefill(pre, today) {
    const d = emptyTripSheet(today);
    if (!pre) return d;
    const p = pre;
    const trip = (p.dates && p.dates.trip_date) || today;
    const days = Math.max(1, Math.ceil(Number(p.dates && p.dates.days) || 1));
    d.doc_date = today;
    d.valid_from = trip;
    d.valid_to = addDays(trip, days - 1);
    if (p.client) {
        d.client_id = p.client.id || '';
        d.task.customer = p.client.legal_name || p.client.name || '';
    }
    if (p.route) {
        d.task.route_from = p.route.from || '';
        d.task.route_to = p.route.to || '';
        d.task.feed_point = p.route.base || '';
        d.task.via = Array.isArray(p.route.via) ? p.route.via.join('; ') : '';
        if (p.route.dist_km !== undefined && p.route.dist_km !== null) {
            d.task.loaded_km = String(p.route.dist_km);
            d.task.planned_km = String((Number(p.route.dist_km) || 0) + (Number(p.route.feed_km) || 0));
        }
    }
    if (p.cargo && p.cargo.tonnage !== undefined && p.cargo.tonnage !== null) d.task.tonnage = String(p.cargo.tonnage).replace('.', ',');
    if (p.cargo && p.cargo.name) d.task.cargo = String(p.cargo.name);
    if (p.vehicle) {
        d.vehicle_id = p.vehicle_id || '';
        Object.assign(d.vehicle, {
            make_model: p.vehicle.make_model || '', reg_number: p.vehicle.reg_number || '',
            fuel_load: p.vehicle.fuel_load !== undefined && p.vehicle.fuel_load !== null ? String(p.vehicle.fuel_load) : '',
            fuel_empty: p.vehicle.fuel_empty !== undefined && p.vehicle.fuel_empty !== null ? String(p.vehicle.fuel_empty) : '',
        });
    }
    // Норми для листа без картки авто: сервер підставляє норми заявки / «Витратної частини» компанії (p.norms).
    if (p.norms) {
        for (const key of ['fuel_load', 'fuel_empty']) {
            if (!d.vehicle[key] && p.norms[key] !== undefined && p.norms[key] !== null) d.vehicle[key] = String(p.norms[key]);
        }
    }
    if (p.trailer) {
        d.trailer_id = p.trailer_id || '';
        Object.assign(d.vehicle, { trailer_make_model: p.trailer.make_model || '', trailer_reg_number: p.trailer.plate || '' });
    }
    if (p.driver) Object.assign(d.driver, { id: p.driver.id || '', full_name: p.driver.full_name || '', license_no: p.driver.license_no || '' });
    if (p.plan_fuel_l !== undefined && p.plan_fuel_l !== null) d.depart.fuel_issued = String(p.plan_fuel_l).replace('.', ',');
    return d;
}

export function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), obj);
}
export function setPath(obj, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    const target = keys.reduce((o, k) => o[k], obj);
    target[last] = value;
}

// Поля, змінені вручну відносно підставленого із заявки (snapshot — копія значень на момент підстановки).
export function prefillSnapshot(d, paths) {
    return Object.fromEntries(paths.map((p) => [p, String(getPath(d, p) ?? '')]));
}
export function changedPaths(d, snapshot) {
    return Object.keys(snapshot || {}).filter((p) => String(getPath(d, p) ?? '') !== snapshot[p]);
}

export function validateTripSheet(d) {
    const errors = {};
    for (const path of TS_REQUIRED) if (!hasValue(getPath(d, path))) errors[path] = tr('kpa.doc.required_field', 'Обовʼязкове поле');
    for (const path of ['depart.odometer', 'depart.fuel_left', 'depart.fuel_issued', 'vehicle.fuel_load', 'vehicle.fuel_empty', 'task.tonnage', 'task.loaded_km']) {
        const n = toNum(getPath(d, path));
        if (n !== null && (Number.isNaN(n) || n < 0)) errors[path] = tr('kpa.ts.num_min0', 'Число не менше 0');
    }
    if (hasValue(d.valid_from) && hasValue(d.valid_to) && d.valid_to < d.valid_from) errors.valid_to = tr('kpa.ts.not_before_valid', 'Не раніше, ніж «дійсний з»');
    return errors;
}

const txt = (v) => (hasValue(v) ? String(v).trim() : null);
const numOrNull = (v) => (hasValue(v) ? String(v).trim().replace(',', '.') : null);

// Те, що йде в kp_trip_sheet_create (p_data). Персональних даних водія тут немає за конструкцією.
export function tripSheetPayload(d) {
    return {
        series: txt(d.series), valid_from: d.valid_from, valid_to: d.valid_to,
        driver: { id: txt(d.driver.id), full_name: txt(d.driver.full_name), license_no: txt(d.driver.license_no), tab_no: txt(d.driver.tab_no) },
        vehicle_id: txt(d.vehicle_id), trailer_id: txt(d.trailer_id),
        vehicle: {
            make_model: txt(d.vehicle.make_model), reg_number: txt(d.vehicle.reg_number), garage_no: txt(d.vehicle.garage_no),
            trailer_make_model: txt(d.vehicle.trailer_make_model), trailer_reg_number: txt(d.vehicle.trailer_reg_number),
            fuel_load: numOrNull(d.vehicle.fuel_load), fuel_empty: numOrNull(d.vehicle.fuel_empty),
        },
        task: {
            customer: txt(d.task.customer), route_from: txt(d.task.route_from), route_to: txt(d.task.route_to), feed_point: txt(d.task.feed_point),
            via: hasValue(d.task.via) ? String(d.task.via).split(/[;\n]/).map((s) => s.trim()).filter(Boolean) : [],
            cargo: txt(d.task.cargo), tonnage: numOrNull(d.task.tonnage), loaded_km: numOrNull(d.task.loaded_km), planned_km: numOrNull(d.task.planned_km),
        },
        depart: {
            at: localToIso(d.depart.at), odometer: numOrNull(d.depart.odometer), fuel_left: numOrNull(d.depart.fuel_left),
            fuel_issued: numOrNull(d.depart.fuel_issued) ?? '0', fuel_kind: txt(d.depart.fuel_kind),
        },
        medical: { by: txt(d.medical.by), at: localToIso(d.medical.at) },
        tech: { by: txt(d.tech.by), at: localToIso(d.tech.at), ok: Boolean(d.tech.ok) },
    };
}

export function closePayload(c) {
    return { return_at: localToIso(c.return_at), return_odometer: numOrNull(c.return_odometer), return_fuel_left: numOrNull(c.return_fuel_left) };
}

// ---- Тексти розділів (картка, PDF, Excel — один порядок) ----
const DASH = '—';
const v = (x) => (hasValue(x) ? String(x) : DASH);
const n1 = (x, t) => (x === null || x === undefined || x === '' ? DASH : uiDecimal(Number(x), t));

export function tsHeading(doc, tr = ukTr) {
    return tr('kpa.ts.heading', 'Подорожній лист вантажного автомобіля № {number}', { number: doc.number_text || (doc.prefix || '') + doc.number });
}

export function tsSections(doc, tr = ukTr) {
    const date = tr === ukTr ? fmtDate : fmtUiDate;
    const dateTime = (iso) => fmtDateTime(iso, date);
    const veh = doc.vehicle || {};
    const drv = doc.driver || {};
    const task = doc.task || {};
    const carrier = doc.carrier || {};
    const closed = doc.status === 'closed';
    const via = Array.isArray(task.via) ? task.via.join('; ') : '';
    return [
        { title: tr('kpa.ts.sec_header', 'Шапка'), rows: [
            [tr('kpa.ts.f_number', 'Номер'), doc.number_text || (doc.prefix || '') + doc.number],
            [tr('kpa.ts.f_doc_date', 'Дата видачі'), date(doc.doc_date)],
            [tr('kpa.ts.validity', 'Строк дії'), `${date(doc.valid_from)} — ${date(doc.valid_to)}`],
            [tr('kpa.ts.carrier', 'Перевізник'), [carrier.name, carrier.code ? tr('kpa.ts.carrier_code', 'код {code}', { code: carrier.code }) : null, carrier.address].filter(Boolean).join(', ') || DASH],
        ] },
        { title: tr('kpa.ts.sec_vehicle', 'ТЗ і водій'), rows: [
            [tr('kpa.common.vehicle', 'Автомобіль'), [veh.make_model, veh.reg_number].filter(Boolean).join(', ') || DASH],
            [tr('kpa.ts.garage_no', 'Гаражний номер'), v(veh.garage_no)],
            [tr('kpa.common.trailer', 'Причіп'), [veh.trailer_make_model, veh.trailer_reg_number].filter(Boolean).join(', ') || DASH],
            [tr('kpa.ts.f_fuel_load', 'Норма з вантажем, л/100 км'), n1(veh.fuel_load, tr)],
            [tr('kpa.ts.f_fuel_empty', 'Норма порожнього, л/100 км'), n1(veh.fuel_empty, tr)],
            [tr('kpa.common.driver', 'Водій'), drv.full_name || DASH],
            [tr('kpa.ts.license', 'Посвідчення водія'), v(drv.license_no)],
            [tr('kpa.ts.tab_no', 'Табельний номер'), v(drv.tab_no)],
        ] },
        { title: tr('kpa.ts.sec_task', 'Завдання'), rows: [
            [tr('kpa.ts.customer', 'Замовник'), v(task.customer)],
            [tr('kpa.ts.from', 'Звідки'), v(task.route_from)],
            [tr('kpa.ts.feed', 'Подача'), v(task.feed_point)],
            [tr('kpa.ts.via', 'Проміжні точки'), via || DASH],
            [tr('kpa.ts.to', 'Куди'), v(task.route_to)],
            [tr('kpa.ts.cargo', 'Вантаж'), v(task.cargo)],
            [tr('kpa.ts.cargo_mass', 'Маса вантажу, т'), n1(task.tonnage, tr)],
            [tr('kpa.ts.loaded_plan', 'Пробіг із вантажем (план), км'), n1(task.loaded_km, tr)],
        ] },
        { title: tr('kpa.ts.sec_depart', 'Виїзд'), rows: [
            [tr('kpa.ts.depart_at', 'Дата і час виїзду'), dateTime(doc.depart_at)],
            [tr('kpa.ts.odometer', 'Спідометр, км'), n1(doc.depart_odometer, tr)],
            [tr('kpa.ts.fuel_left', 'Залишок пального, л'), n1(doc.depart_fuel_left, tr)],
            [tr('kpa.ts.fuel_issued', 'Видано пального, л'), n1(doc.fuel_issued, tr)],
            [tr('kpa.ts.fuel_kind', 'Марка пального'), v(doc.fuel_kind)],
        ] },
        { title: tr('kpa.ts.sec_return', 'Повернення'), rows: closed ? [
            [tr('kpa.ts.return_at', 'Дата і час повернення'), dateTime(doc.return_at)],
            [tr('kpa.ts.odometer', 'Спідометр, км'), n1(doc.return_odometer, tr)],
            [tr('kpa.ts.fuel_left', 'Залишок пального, л'), n1(doc.return_fuel_left, tr)],
        ] : [[tr('kpa.common.status', 'Статус'), doc.status === 'cancelled' ? tr('kpa.pay.cancelled', 'Анульовано') : tr('kpa.ts.not_closed', 'Не закрито — дані повернення ще не внесено')]] },
    ];
}

export function tsFileName(doc, ext = 'pdf') {
    return `podorozhnii_list_${doc.number}_${String(doc.doc_date || '').slice(0, 10)}${doc.status === 'cancelled' ? '_anulovano' : ''}.${ext}`;
}

// ---- Помилки ----
const TS_ERRORS = [
    [/KP_FORBIDDEN/, () => tr('kpa.doc.e_forbidden', 'Недостатньо прав для цієї дії.')],
    [/CALC_NOT_ACCEPTED/, () => tr('kpa.ts.e_not_accepted', 'Спершу прийміть заявку: документ створюється лише з прийнятої заявки.')],
    [/TS_NOT_ISSUED/, () => tr('kpa.ts.e_not_issued', 'Лист уже закрито або анульовано.')],
    [/TS_CLOSED_IMMUTABLE/, () => tr('kpa.ts.e_closed', 'Закритий лист не змінюється й не анулюється.')],
    [/TS_ODOMETER_DECREASE/, () => tr('kpa.ts.e_odo', 'Спідометр при поверненні не може бути меншим, ніж при виїзді.')],
    [/TS_RETURN_BEFORE_DEPART/, () => tr('kpa.ts.e_return_before', 'Повернення не може бути раніше виїзду.')],
    [/TS_PRETRIP_LOCKED/, () => tr('kpa.ts.e_pretrip', 'Передрейсові відмітки (медогляд, механік на виїзді) після виїзду не змінюються.')],
    [/TS_FUEL_NEGATIVE/, () => tr('kpa.ts.e_fuel_neg', 'Залишок пального при поверненні більший, ніж було з видачею і дозаправками.')],
    [/TS_BAD_DATA/, () => tr('kpa.ts.e_bad', 'Некоректні дані листа.')],
    [/DOC_IMMUTABLE/, () => tr('kpa.ts.e_immutable', 'Виданий лист не змінюється.')],
    [/DOC_NUMBER_TAKEN/, () => tr('kpa.ts.e_number', 'Такий номер уже використано.')],
    [/DOC_CANCEL_REASON/, () => tr('kpa.doc.e_cancel_reason', 'Вкажіть причину анулювання (до 500 символів).')],
    [/DOC_NOT_FOUND/, () => tr('kpa.ts.e_not_found', 'Лист не знайдено.')],
];

export function tsErrorField(error) {
    const message = String((error && (error.message || error.error_description)) || error || '');
    const m = /(TS_FIELD_REQUIRED|TS_FIELD_INVALID|TTN_FIELD_INVALID):([a-z_.]+)/.exec(message);
    return m ? { kind: m[1], field: m[2] } : null;
}

export function tsErrorText(error) {
    const field = tsErrorField(error);
    if (field) {
        const label = TS_FIELD_LABELS[field.field] || field.field;
        return field.kind === 'TS_FIELD_REQUIRED' ? tr('kpa.doc.field_required', '{label} — обовʼязково.', { label }) : tr('kpa.doc.field_invalid', '{label} — перевірте значення.', { label });
    }
    const message = String((error && (error.message || error.error_description)) || error || '');
    for (const [pattern, t] of TS_ERRORS) if (pattern.test(message)) return t();
    return /REQUISITES_REQUIRED|CLIENT_|DRIVER_|VEHICLE_|TRAILER_/.test(message) ? ttnErrorText(error) : errorText(error);
}
