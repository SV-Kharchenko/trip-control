// ТТН (етап 4b, форма № 1-ТН): чисті функції форми — обовʼязкові реквізити (дзеркало kp_ttn_create), маса, дані для
// збереження, тексти помилок. Сервер перевіряє те саме й рахує загальну масу сам; тут — підсвітка до відправки.
import { errorText } from './errors.js';
import { kyivDate } from './format.js';
import { lazyMap, lazyPair, tr, uiDecimal } from './i18n.js';

export const TTN_MAX_LINES = 50;
// Тара й макс. маса в ТТН — автопоїзд (авто + причіп), тож до 200 т (kp_doc_ttn_mass, kp_ttn_create); картки авто й причепа лишаються до 100 т.
export const TTN_MASS_MAX_T = 200;

// Обовʼязкові реквізити ст. 48 Закону «Про автомобільний транспорт» (поле → підпис у формі й у помилці).
export const TTN_REQUIRED = [
    lazyPair('place_of_issue', () => tr('kpa.ttn.f_place', 'Місце складання')),
    lazyPair('shipper.name', () => tr('kpa.ttn.f_shipper_name', 'Вантажовідправник: повне найменування / ПІБ')),
    lazyPair('shipper.code', () => tr('kpa.ttn.f_shipper_code', 'Вантажовідправник: код ЄДРПОУ / РНОКПП / паспорт')),
    lazyPair('consignee.name', () => tr('kpa.ttn.f_consignee_name', 'Вантажоодержувач: повне найменування / ПІБ')),
    lazyPair('consignee.code', () => tr('kpa.ttn.f_consignee_code', 'Вантажоодержувач: код ЄДРПОУ / РНОКПП / паспорт')),
    lazyPair('driver.full_name', () => tr('kpa.ts.f_drv_name', 'Водій: ПІБ')),
    lazyPair('driver.license_no', () => tr('kpa.ttn.f_license_no', 'Водій: номер посвідчення')),
    lazyPair('vehicle.make_model', () => tr('kpa.ts.f_veh_model', 'Автомобіль: марка, модель')),
    lazyPair('vehicle.type', () => tr('kpa.ttn.f_veh_type', 'Автомобіль: тип')),
    lazyPair('vehicle.reg_number', () => tr('kpa.ttn.f_veh_reg', 'Автомобіль: реєстраційний номер')),
    lazyPair('vehicle.length_m', () => tr('kpa.ttn.f_length', 'Довжина ТЗ, м')),
    lazyPair('vehicle.width_m', () => tr('kpa.ttn.f_width', 'Ширина ТЗ, м')),
    lazyPair('vehicle.height_m', () => tr('kpa.ttn.f_height', 'Висота ТЗ, м')),
    lazyPair('tare_t', () => tr('kpa.ttn.f_tare', 'Тара (маса ТЗ без вантажу), т')),
    lazyPair('cargo_gross_t', () => tr('kpa.ttn.f_gross', 'Маса брутто вантажу, т')),
    lazyPair('load_point', () => tr('kpa.ttn.load_point', 'Пункт навантаження')),
    lazyPair('unload_point', () => tr('kpa.ts.unload_point', 'Пункт розвантаження')),
];
// Причіп / напівпричіп — обовʼязкові, якщо він є (вказано номер або марку).
export const TTN_TRAILER_REQUIRED = [
    lazyPair('vehicle.trailer_make_model', () => tr('kpa.ttn.f_trl_make', 'Причіп: марка, модель')),
    lazyPair('vehicle.trailer_type', () => tr('kpa.ttn.f_trl_type', 'Причіп: тип')),
    lazyPair('vehicle.trailer_reg_number', () => tr('kpa.ttn.f_trl_reg', 'Причіп: реєстраційний номер')),
];
export const TTN_FIELD_LABELS = lazyMap([
    ...TTN_REQUIRED, ...TTN_TRAILER_REQUIRED,
    lazyPair('customer.name', () => tr('kpa.ttn.f_customer_name', 'Замовник: найменування')), lazyPair('customer.code', () => tr('kpa.ttn.f_customer_code', 'Замовник: код')),
    lazyPair('forwarder.name', () => tr('kpa.ttn.f_forwarder_name', 'Експедитор: найменування')), lazyPair('forwarder.code', () => tr('kpa.ttn.f_forwarder_code', 'Експедитор: код')),
    lazyPair('cargo_net_t', () => tr('kpa.ttn.f_net', 'Маса нетто вантажу, т')), lazyPair('max_mass_t', () => tr('kpa.ttn.f_max_mass', 'Максимально дозволена маса, т')),
    lazyPair('places_count', () => tr('kpa.ttn.f_places', 'Кількість місць')), lazyPair('total_amount', () => tr('kpa.ttn.f_total_amount', 'Усього відпущено на суму')), lazyPair('vat_amount', () => tr('kpa.ttn.f_vat_amount', 'У тому числі ПДВ')),
    lazyPair('operations', () => tr('kpa.ttn.operations_title', 'Вантажно-розвантажувальні операції')), lazyPair('transport_kind', () => tr('kpa.ttn.transport_kind', 'Вид перевезень')),
    lazyPair('vehicle_parking_place', () => tr('kpa.ttn.f_parking', 'Місце, де зберігається автомобіль')), lazyPair('readdressing', () => tr('kpa.ttn.f_readdress', 'Переадресування вантажу')),
    lazyPair('seal_note', () => tr('kpa.ttn.f_seal', 'Номер пломби')), lazyPair('accompanying_docs', () => tr('kpa.ttn.f_accompanying', 'Супровідні документи')), lazyPair('received_by', () => tr('kpa.ttn.f_received', 'Отримав водій / експедитор')),
    lazyPair('released_by', () => tr('kpa.ttn.f_released', 'Здав')), lazyPair('accepted_by', () => tr('kpa.ttn.f_accepted', 'Прийняв')),
]);

export const PARTY_CODE = /^([0-9]{8}|[0-9]{9}|[0-9]{10}|[А-ЯҐЄІЇ]{2}[0-9]{6})$/; // i18n-keep: літери серії паспорта

// Права як у 4a: створюють owner / logist, анулює owner, director — перегляд (docsAccess у docs.js).

function get(obj, path) {
    return path.split('.').reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
}

function filled(value) {
    return value !== null && value !== undefined && String(value).trim() !== '';
}

// '16,5' → 16.5; '' / null → null; не число → NaN.
export function parseNum(value) {
    if (value === null || value === undefined) return null;
    if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
    const text = String(value).replace(/\s+/g, '').replace(',', '.');
    if (text === '') return null;
    return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
}

export function normalizeCode(value) {
    return String(value == null ? '' : value).replace(/\s+/g, '').toUpperCase();
}

// Тонни → кілограми цілим (без похибок float при додаванні).
function kg(value) {
    const n = parseNum(value);
    return n === null || Number.isNaN(n) ? null : Math.round(n * 1000);
}

// Загальна маса з вантажем = тара + маса брутто вантажу (15,75 + 24,09 = 39,84).
export function totalMass(tare, gross) {
    const a = kg(tare);
    const b = kg(gross);
    return a === null || b === null ? null : (a + b) / 1000;
}

// Сума мас брутто рядків, якщо маса вказана в кожному рядку; інакше null.
export function linesGross(lines) {
    const list = (lines || []).map((l) => kg(l.gross_t));
    if (!list.length || list.some((v) => v === null)) return null;
    return list.reduce((s, v) => s + v, 0) / 1000;
}

// Попередження (не помилка): загальна маса більша за максимально дозволену.
export function massWarning(tare, gross, maxMass) {
    const total = totalMass(tare, gross);
    const max = parseNum(maxMass);
    if (total === null || max === null || Number.isNaN(max) || !(max > 0)) return null;
    return total > max ? tr('kpa.ttn.mass_over', 'Загальна маса {total} т більша за максимально дозволену {max} т', { total: uiDecimal(total), max: uiDecimal(max) }) : null;
}

const fmtMass = (n) => uiDecimal(n);

// Маси автопоїзда з карток: тара = авто + причіп, максимально дозволена = авто + причіп (суми в кг, без похибок float).
// vehicle / trailer — картки (tare_t, max_mass_t) або null; hasTrailer — причіп вибрано в ТТН.
// Без причепа — лише авто. Причіп без маси в картці не додається, замість цього — попередження (warning).
// Авто без тари (або без макс. маси) в картці: сума автопоїзда = null (поле порожнє, нуль не підставляється), vehicleWarnings просять
// внести вручну або заповнити картку — так само, як сервер (kp_ttn_create не складає напівсуму). Картки авто немає (null) — нічого не чіпаємо.
export function trainMasses(vehicle, trailer, hasTrailer) {
    const part = (card, key) => (card ? kg(card[key]) : null);
    const vTare = part(vehicle, 'tare_t');
    const vMax = part(vehicle, 'max_mass_t');
    const tTare = hasTrailer ? part(trailer, 'tare_t') : null;
    const tMax = hasTrailer ? part(trailer, 'max_mass_t') : null;
    const sum = (v, tr) => (v === null ? null : v + (tr === null ? 0 : tr));
    const tare = sum(vTare, tTare);
    const max = sum(vMax, tMax);
    const t = (v) => (v === null ? null : v / 1000);
    const missing = hasTrailer && (tTare === null || tMax === null);
    const split = (v, trailerKg, total) => {
        if (total === null) return '';
        return hasTrailer && trailerKg !== null
            ? tr('kpa.ttn.mass_split', 'Авто {vehicle} т + причіп {trailer} т', { vehicle: fmtMass(t(v || 0)), trailer: fmtMass(t(trailerKg)) })
            : tr('kpa.ttn.mass_vehicle', 'Авто {vehicle} т', { vehicle: fmtMass(t(v || 0)) });
    };
    return {
        tare: t(tare), max: t(max),
        tareHint: split(vTare, tTare, tare), maxHint: split(vMax, tMax, max),
        trailerMassMissing: missing,
        warning: missing ? tr('kpa.ttn.mass_missing', 'немає маси причепа в картці') : '',
        vehicleWarnings: [
            ...(vehicle && vTare === null ? [tr('kpa.ttn.no_tare', 'Немає тари авто в картці — внесіть вручну або заповніть картку')] : []),
            ...(vehicle && vMax === null ? [tr('kpa.ttn.no_max_mass', 'Немає макс. маси авто в картці — внесіть вручну або заповніть картку')] : []),
        ],
    };
}

const CONTROL = /[\u0000-\u001F\u007F]/;

// Перевірка до відправлення: { поле: текст }. Ті самі правила, що kp_ttn_create.
export function validateTtn(data) {
    const errors = {};
    const d = data || {};
    for (const [path, label] of TTN_REQUIRED) {
        if (!filled(get(d, path))) errors[path] = tr('kpa.ttn.err_required', '{label} — обовʼязково', { label });
    }
    const v = d.vehicle || {};
    if (filled(v.trailer_reg_number) || filled(v.trailer_make_model)) {
        for (const [path, label] of TTN_TRAILER_REQUIRED) if (!filled(get(d, path))) errors[path] = tr('kpa.ttn.err_required_trailer', '{label} — обовʼязково, якщо є причіп', { label });
    }
    for (const party of ['shipper', 'consignee', 'customer', 'forwarder']) {
        const p = d[party] || {};
        const code = normalizeCode(p.code);
        if (code && !PARTY_CODE.test(code)) errors[party + '.code'] = tr('kpa.ttn.err_code', 'Код: ЄДРПОУ (8 цифр), РНОКПП (10), ID-картка (9) або серія й номер паспорта');
        // Необовʼязкова сторона (замовник, експедитор): якщо щось вказано — потрібні і назва, і код.
        if ((party === 'customer' || party === 'forwarder') && (filled(p.name) || filled(p.code) || filled(p.address))) {
            if (!filled(p.name)) errors[party + '.name'] = tr('kpa.ttn.err_with_code', '{label} — вкажіть разом із кодом', { label: TTN_FIELD_LABELS[party + '.name'] });
            if (!filled(p.code)) errors[party + '.code'] = tr('kpa.ttn.err_with_name', '{label} — вкажіть разом із назвою', { label: TTN_FIELD_LABELS[party + '.code'] });
        }
    }
    for (const key of ['vehicle.length_m', 'vehicle.width_m', 'vehicle.height_m']) {
        const n = parseNum(get(d, key));
        if (n !== null && (Number.isNaN(n) || n <= 0 || n > 30)) errors[key] = tr('kpa.ttn.err_dim', '{label}: від 0 до 30 м', { label: TTN_FIELD_LABELS[key] });
    }
    for (const [key, max] of [['tare_t', TTN_MASS_MAX_T], ['max_mass_t', TTN_MASS_MAX_T], ['cargo_gross_t', 1000], ['cargo_net_t', 1000]]) {
        const n = parseNum(d[key]);
        if (n !== null && (Number.isNaN(n) || n <= 0 || n > max)) errors[key] = tr('kpa.ttn.err_mass', '{label}: більше 0, до {max} т', { label: TTN_FIELD_LABELS[key], max });
    }
    const gross = parseNum(d.cargo_gross_t);
    const net = parseNum(d.cargo_net_t);
    if (!errors.cargo_net_t && net !== null && gross !== null && !Number.isNaN(gross) && net > gross) errors.cargo_net_t = tr('kpa.ttn.err_net_gross', 'Маса нетто не може бути більшою за брутто');
    const places = parseNum(d.places_count);
    if (places !== null && (Number.isNaN(places) || !Number.isInteger(places) || places < 0)) errors.places_count = tr('kpa.ttn.err_places', 'Кількість місць — ціле число від 0');
    const total = parseNum(d.total_amount);
    const vat = parseNum(d.vat_amount);
    if (total !== null && (Number.isNaN(total) || total < 0)) errors.total_amount = tr('kpa.ttn.err_sum', 'Сума — число від 0');
    if (vat !== null && (Number.isNaN(vat) || vat < 0 || total === null || vat > total)) errors.vat_amount = tr('kpa.ttn.err_vat', 'ПДВ — не більше загальної суми (і лише разом із сумою)');
    for (const key of ['place_of_issue', 'load_point', 'unload_point']) {
        if (filled(d[key]) && CONTROL.test(String(d[key]))) errors[key] = tr('kpa.ttn.err_control', '{label}: без службових символів', { label: TTN_FIELD_LABELS[key] });
    }
    const lines = d.lines || [];
    if (!lines.length) errors.lines = tr('kpa.ttn.err_no_lines', 'Додайте хоча б один рядок вантажу');
    else if (lines.length > TTN_MAX_LINES) errors.lines = tr('kpa.ttn.err_max_lines', 'Не більше {max} рядків вантажу', { max: TTN_MAX_LINES });
    lines.forEach((l, i) => {
        if (!filled(l.cargo_name)) errors['lines.' + i] = tr('kpa.ttn.err_line_name', 'Рядок {n}: найменування вантажу', { n: i + 1 });
        else if (l.owner_price && filled(l.price)) errors['lines.' + i] = tr('kpa.ttn.err_line_owner', 'Рядок {n}: облікова ціна власника — без ціни', { n: i + 1 });
        else {
            const g = parseNum(l.gross_t);
            if (g !== null && (Number.isNaN(g) || g <= 0 || g > 1000)) errors['lines.' + i] = tr('kpa.ttn.err_line_gross', 'Рядок {n}: маса брутто більше 0', { n: i + 1 });
        }
    });
    const sum = linesGross(lines);
    if (!errors.lines && sum !== null && gross !== null && !Number.isNaN(gross) && Math.round(sum * 1000) !== Math.round(gross * 1000)) {
        errors.cargo_gross_t = tr('kpa.ttn.err_gross_sum', 'Маса брутто вантажу не дорівнює сумі мас у рядках ({sum} т)', { sum: uiDecimal(sum) });
    }
    return errors;
}

function party(p) {
    if (!p) return null;
    const out = { name: String(p.name || '').trim(), code: normalizeCode(p.code), address: String(p.address || '').trim() };
    if (!out.name && !out.code && !out.address) return null;
    return out;
}

function num(value) {
    const n = parseNum(value);
    return n === null || Number.isNaN(n) ? null : n;
}

function text(value) {
    const t = String(value == null ? '' : value).trim();
    return t || null;
}

// Дані для kp_ttn_create: числа — числами, порожні — null.
export function ttnPayload(d) {
    const v = d.vehicle || {};
    return {
        place_of_issue: text(d.place_of_issue),
        transport_kind: text(d.transport_kind),
        vehicle_parking_place: text(d.vehicle_parking_place),
        readdressing: text(d.readdressing),
        seal_note: text(d.seal_note),
        shipper: party(d.shipper),
        consignee: party(d.consignee),
        customer: party(d.customer),
        forwarder: party(d.forwarder),
        driver: { id: d.driver && d.driver.id ? d.driver.id : null, full_name: text(d.driver && d.driver.full_name), license_no: text(d.driver && d.driver.license_no) },
        vehicle_id: d.vehicle_id || null,
        vehicle: {
            make_model: text(v.make_model), type: text(v.type), reg_number: text(v.reg_number),
            trailer_make_model: text(v.trailer_make_model), trailer_type: text(v.trailer_type), trailer_reg_number: text(v.trailer_reg_number),
            length_m: num(v.length_m), width_m: num(v.width_m), height_m: num(v.height_m),
        },
        tare_t: num(d.tare_t),
        max_mass_t: num(d.max_mass_t),
        cargo_net_t: num(d.cargo_net_t),
        cargo_gross_t: num(d.cargo_gross_t),
        load_point: text(d.load_point),
        unload_point: text(d.unload_point),
        places_count: num(d.places_count),
        accompanying_docs: text(d.accompanying_docs),
        total_amount: num(d.total_amount),
        vat_amount: num(d.vat_amount),
        received_by: text(d.received_by),
        released_by: text(d.released_by),
        accepted_by: text(d.accepted_by),
        operations: (d.operations || []).map((o) => ({
            op: o.op, gross_t: num(o.gross_t), tare_t: num(o.tare_t), net_t: num(o.net_t),
            arrival: text(o.arrival), departure: text(o.departure), idle: text(o.idle),
        })),
        lines: (d.lines || []).map(normalizeCargoLine).map((l) => ({
            cargo_name: text(l.cargo_name), animal_id: text(l.animal_id), animal_kind: text(l.animal_kind), temperature: text(l.temperature),
            unit: text(l.unit), places: num(l.places), price: l.owner_price ? null : num(l.price), owner_price: Boolean(l.owner_price),
            amount: num(l.amount), packaging: text(l.packaging), docs: text(l.docs), gross_t: num(l.gross_t), bulk: Boolean(l.bulk),
        })),
    };
}

// Графа 5 «Одиниця вимірювання» — назва (т, кг, шт…). Якщо туди вписали число (кількість), одиниця стає «т», а число йде в
// «Кількість місць» і «Маса брутто» (лише в порожні графи).
export const DEFAULT_UNIT = 'т'; // i18n-keep: одиниця в документі
export function normalizeCargoLine(line) {
    const l = line || {};
    const unit = String(l.unit === null || l.unit === undefined ? '' : l.unit).trim();
    if (!/^\d+(?:[.,]\d+)?$/.test(unit)) return l;
    const value = Number(unit.replace(',', '.'));
    const empty = (v) => v === null || v === undefined || v === '';
    return {
        ...l,
        unit: DEFAULT_UNIT,
        gross_t: empty(l.gross_t) ? value : l.gross_t,
    };
}

export function emptyLine() {
    return { cargo_name: '', unit: 'т', places: '', price: '', owner_price: false, amount: '', packaging: '', docs: '', gross_t: '', bulk: false }; // i18n-keep: одиниця в документі
}

// Початкові дані форми з kp_ttn_prefill: вантажовідправник і вантажоодержувач порожні (рішення 26.10).
export function ttnFromPrefill(pre) {
    const p = pre || {};
    const vehicle = p.vehicle || {};
    const net = p.cargo_net_t === null || p.cargo_net_t === undefined ? '' : String(p.cargo_net_t);
    return {
        doc_date: kyivDate(),
        place_of_issue: p.place_of_issue || '',
        transport_kind: '',
        vehicle_parking_place: '',
        readdressing: '',
        seal_note: '',
        shipper: { name: '', code: '', address: '' },
        consignee: { name: '', code: '', address: '' },
        customer: p.customer ? { ...p.customer } : { name: '', code: '', address: '' },
        forwarder: { name: '', code: '', address: '' },
        driver: p.driver ? { id: p.driver.id || null, full_name: p.driver.full_name || '', license_no: p.driver.license_no || '' } : { id: null, full_name: '', license_no: '' },
        vehicle_id: p.vehicle_id || null,
        vehicle: {
            make_model: vehicle.make_model || '', type: vehicle.type || '', reg_number: vehicle.reg_number || '',
            trailer_make_model: vehicle.trailer_make_model || '', trailer_type: vehicle.trailer_type || '', trailer_reg_number: vehicle.trailer_reg_number || '',
            length_m: vehicle.length_m ?? '', width_m: vehicle.width_m ?? '', height_m: vehicle.height_m ?? '',
        },
        tare_t: p.tare_t ?? '',
        max_mass_t: p.max_mass_t ?? '',
        cargo_net_t: net,
        cargo_gross_t: net,
        load_point: p.load_point || '',
        unload_point: p.unload_point || '',
        places_count: '',
        accompanying_docs: '',
        total_amount: '',
        vat_amount: '',
        received_by: p.driver && p.driver.full_name ? p.driver.full_name + ', водій' : '', // i18n-keep: підпис у документі
        released_by: '',
        accepted_by: '',
        operations: [{ op: 'load' }, { op: 'unload' }],
        lines: [{ ...emptyLine(), gross_t: net }],
    };
}

// Створення ТТН: сервер копіює поточні підпис і печатку реквізитів у знімок (/api/docs/assets → id), потім
// kp_ttn_create з тим самим id (як createDocument у 4a). Реквізити змінили між кроками — ще одна спроба.
// → { id } або { error } (помилка сервера — для підсвітки поля).
export async function createTtn(app, params, callApi) {
    let error = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const prep = await callApi(app, '/api/docs/assets', {});
        if (!prep.ok) return { error: { message: prep.code === 'KP_FORBIDDEN' ? 'KP_FORBIDDEN' : prep.error || 'ASSETS_FAILED' } };
        const res = await app.supabase.rpc('kp_ttn_create', { ...params, p_id: prep.doc_id });
        if (!res.error) return { id: res.data };
        error = res.error;
        if (!/DOC_ASSETS_NOT_COPIED/.test(String(error.message || ''))) break;
    }
    return { error };
}

export function ttnFileName(doc, ext = 'pdf') {
    return `ttn_${doc.number}_${String(doc.doc_date || kyivDate()).slice(0, 10)}${doc.status === 'cancelled' ? '_anulovano' : ''}.${ext}`;
}

const TTN_ERRORS = [
    [/KP_FORBIDDEN/, () => tr('kpa.doc.e_forbidden', 'Недостатньо прав для цієї дії.')],
    [/CALC_NOT_ACCEPTED/, () => tr('kpa.ts.e_not_accepted', 'Спершу прийміть заявку: документ створюється лише з прийнятої заявки.')],
    [/REQUISITES_REQUIRED/, () => tr('kpa.ttn.e_requisites', 'Спершу заповніть реквізити компанії: назва, ЄДРПОУ або ІПН (перевізник у ТТН — ваша компанія).')],
    [/TTN_BAD_LINES/, () => tr('kpa.ttn.e_bad_lines', 'Перевірте рядки вантажу: найменування, маса більша за 0, 1–50 рядків; облікова ціна власника — без ціни.')],
    [/TTN_MASS_MISMATCH/, () => tr('kpa.ttn.e_mass_mismatch', 'Маса брутто вантажу не дорівнює сумі мас у рядках.')],
    [/TTN_DRIVER_FORBIDDEN/, () => tr('kpa.ttn.e_driver', 'Водія не знайдено серед водіїв вашої компанії.')],
    [/TTN_VEHICLE_FORBIDDEN/, () => tr('kpa.ttn.e_vehicle', 'Авто не знайдено серед авто вашої компанії.')],
    [/TTN_BAD_DATA/, () => tr('kpa.ttn.e_bad', 'Перевірте дані ТТН.')],
    [/DOC_TRIP_FORBIDDEN/, () => tr('kpa.doc.e_trip_forbidden', 'Рейс не належить цьому клієнту або недоступний вам.')],
    [/DOC_NUMBER_TAKEN/, () => tr('kpa.ttn.e_number_taken', 'ТТН з таким номером цього року вже є (номери анульованих теж зайняті).')],
    [/DOC_BAD_NUMBER/, () => tr('kpa.doc.e_bad_number', 'Номер — ціле число від 1.')],
    [/DOC_NOT_FOUND/, () => tr('kpa.ttn.e_not_found', 'ТТН не знайдено.')],
    [/DOC_ALREADY_CANCELLED/, () => tr('kpa.ttn.e_cancelled', 'ТТН уже анульовано.')],
    [/DOC_CANCEL_REASON/, () => tr('kpa.doc.e_cancel_reason', 'Вкажіть причину анулювання (до 500 символів).')],
    [/DOC_ASSETS_NOT_COPIED|DOC_ID_TAKEN/, () => tr('kpa.ttn.e_assets', 'Не вдалося додати підпис і печатку до ТТН. Спробуйте ще раз.')],
    [/CLIENT_NOT_FOUND/, () => tr('kpa.ttn.e_client', 'Клієнта не знайдено.')],
    [/CLIENT_ARCHIVED/, () => tr('kpa.ttn.e_client_archived', 'Клієнт в архіві — поверніть його з архіву, щоб виписати ТТН.')],
    [/VEHICLE_NOT_FOUND/, () => tr('kpa.ttn.e_no_vehicle', 'Авто не знайдено.')],
    [/VEHICLE_DRIVER_FORBIDDEN/, () => tr('kpa.ttn.e_driver', 'Водія не знайдено серед водіїв вашої компанії.')],
    [/DRIVER_BAD_NAME/, () => tr('kpa.ttn.e_drv_name', 'Вкажіть ПІБ водія (до 200 символів).')],
    [/DRIVER_BAD_LICENSE/, () => tr('kpa.ttn.e_drv_license', 'Номер посвідчення — до 30 символів.')],
    [/DRIVER_LIMIT/, () => tr('kpa.ttn.e_drv_limit', 'У довіднику вже 500 водіїв.')],
    [/DRIVER_BAD_PHONE/, () => tr('kpa.ttn.e_drv_phone', 'Телефон: 10–15 цифр, напр. +380671234567.')],
    [/DRIVER_BAD_PASSPORT/, () => tr('kpa.ttn.e_drv_passport', 'Паспорт: 2 літери + 6 цифр (АА123456) або ID-картка з 9 цифр.')],
    [/DRIVER_BAD_IPN/, () => tr('kpa.ttn.e_drv_ipn', 'ІПН / РНОКПП — рівно 10 цифр.')],
    [/DRIVER_BAD_ADDRESS/, () => tr('kpa.ttn.e_drv_address', 'Адреса — до 300 символів.')],
    [/DRIVER_NOT_FOUND/, () => tr('kpa.ttn.e_drv_missing', 'Водія не знайдено.')],
    [/BAD_DATE/, () => tr('kpa.ttn.e_date', 'Перевірте дату (не пізніше завтрашньої).')],
    [/BAD_PERIOD/, () => tr('kpa.ttn.e_period', 'Перевірте період: «з» не пізніше «по», не довше двох років.')],
];

// TTN_FIELD_REQUIRED:<поле> / TTN_FIELD_INVALID:<поле> / VEHICLE_FIELD_INVALID:<поле> → текст із назвою поля.
export function ttnErrorField(error) {
    const message = String((error && (error.message || error.error_description)) || error || '');
    const m = /(TTN_FIELD_REQUIRED|TTN_FIELD_INVALID|VEHICLE_FIELD_INVALID):([a-z_.]+)/.exec(message);
    return m ? { kind: m[1], field: m[2] } : null;
}

export function ttnErrorText(error) {
    const field = ttnErrorField(error);
    if (field) {
        const label = TTN_FIELD_LABELS[field.field] || TTN_FIELD_LABELS['vehicle.' + field.field] || field.field;
        return field.kind === 'TTN_FIELD_REQUIRED' ? tr('kpa.doc.field_required', '{label} — обовʼязково.', { label }) : tr('kpa.doc.field_invalid', '{label} — перевірте значення.', { label });
    }
    const message = String((error && (error.message || error.error_description)) || error || '');
    for (const [pattern, t] of TTN_ERRORS) if (pattern.test(message)) return t();
    return errorText(error);
}
