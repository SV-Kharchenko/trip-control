// Автопарк і Водії — один шаблон: пошук + «Додати», список лише для читання, картка по кліку. Тут — чисті дані шаблону
// (специфікації полів карток, пошук), без DOM; відображення — views/registry.js.
import { tr } from './i18n.js';

export const FLEET_TRAILER_TYPES = ['зерновоз', 'рефрижератор', 'тент', 'цистерна']; // i18n-keep: значення типу причепа (дані в БД)

// Пошук водіїв — ТІЛЬКИ за ПІБ: нижній регістр, зайві пробіли й апострофи не заважають.
export function normName(value) {
    return String(value === null || value === undefined ? '' : value)
        .toLowerCase()
        .replace(/[’'`ʼ]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

export function driverMatches(fullName, query) {
    const q = normName(query);
    return !q || normName(fullName).includes(q);
}

// width: s 110 | m 150 | ph 170 | l 220 | xl 300 | xxl 360 (px, див. .kpc у crm.css).
export const VEHICLE_FIELDS = [
    { key: 'label', get label() { return tr('kpa.veh.plate', 'Держномер'); }, width: 'm', maxlength: 40, required: true, owner: true, placeholder: 'AA 0000 XX', get hint() { return tr('kpa.veh.plate_hint', 'Державний номер автомобіля, як у техпаспорті. Має бути унікальним в автопарку.'); } },
    { key: 'make_model', get label() { return tr('kpa.veh.make_model', 'Марка / модель'); }, width: 'l', maxlength: 80, owner: true, get hint() { return tr('kpa.veh.make_model_hint', 'Марка і модель, напр. DAF XF 480.'); } },
    { key: 'vehicle_type', get label() { return tr('kpa.veh.type', 'Тип ТЗ'); }, width: 'l', maxlength: 100, get placeholder() { return tr('kpa.veh.type_ph', 'напр. тягач сідловий'); }, get hint() { return tr('kpa.veh.type_hint', 'Тип транспортного засобу: тягач сідловий, бортовий, рефрижератор.'); } },
    { get section() { return tr('kpa.veh.sec_ttn', 'Для ТТН'); } },
    { key: 'length_m', get label() { return tr('kpa.veh.length', 'Довжина автопоїзда'); }, width: 's', get suffix() { return tr('kpa.veh.m', 'м'); }, inputmode: 'decimal', get hint() { return tr('kpa.veh.length_hint', 'Довжина автопоїзда (авто з причепом), м. Потрапляє в ТТН.'); } },
    { key: 'width_m', get label() { return tr('kpa.veh.width', 'Ширина'); }, width: 's', get suffix() { return tr('kpa.veh.m', 'м'); }, inputmode: 'decimal', get hint() { return tr('kpa.veh.width_hint', 'Ширина автопоїзда, м. Потрапляє в ТТН.'); } },
    { key: 'height_m', get label() { return tr('kpa.veh.height', 'Висота'); }, width: 's', get suffix() { return tr('kpa.veh.m', 'м'); }, inputmode: 'decimal', get hint() { return tr('kpa.veh.height_hint', 'Висота автопоїзда, м. Потрапляє в ТТН.'); } },
    { key: 'tare_t', get label() { return tr('kpa.veh.tare', 'Тара'); }, width: 's', get suffix() { return tr('kpa.veh.t', 'т'); }, inputmode: 'decimal', get hint() { return tr('kpa.veh.tare_hint', 'Власна маса порожнього авто за техпаспортом, т.'); } },
    { key: 'max_mass_t', get label() { return tr('kpa.veh.max_mass', 'Макс. дозволена маса'); }, width: 's', get suffix() { return tr('kpa.veh.t', 'т'); }, inputmode: 'decimal', get hint() { return tr('kpa.veh.max_mass_hint', 'Максимально дозволена повна маса за техпаспортом, т.'); } },
    { key: 'default_driver_id', get label() { return tr('kpa.veh.driver', 'Водій за замовчуванням'); }, width: 'l', type: 'driver', get hint() { return tr('kpa.veh.driver_hint', 'Водій, який підставляється в документи для цього авто.'); } },
    { key: 'default_trailer_id', get label() { return tr('kpa.veh.trailer', 'Причіп за замовчуванням'); }, width: 'l', type: 'trailer', owner: true, get hint() { return tr('kpa.veh.trailer_hint', 'Причіп, який зазвичай ходить з цим авто. Підставляється в документи.'); } },
    { get section() { return tr('kpa.veh.sec_terms', 'Строки ТО й страхування'); } },
    { key: 'oscpv_on', get label() { return tr('kpa.veh.oscpv', 'ОСЦПВ до'); }, width: 'm', type: 'date', owner: true, get hint() { return tr('kpa.veh.oscpv_hint', 'Дата, до якої діє поліс ОСЦПВ.'); } },
    { key: 'kasko_on', get label() { return tr('kpa.veh.kasko', 'КАСКО до'); }, width: 'm', type: 'date', owner: true, get hint() { return tr('kpa.veh.kasko_hint', 'Дата, до якої діє поліс КАСКО.'); } },
    { key: 'green_card_on', get label() { return tr('kpa.veh.green', 'Зелена карта до'); }, width: 'm', type: 'date', owner: true, get hint() { return tr('kpa.veh.green_hint', 'Дата, до якої діє «Зелена карта» (міжнародне страхування).'); } },
    { key: 'inspection_on', get label() { return tr('kpa.veh.inspection', 'Техогляд до'); }, width: 'm', type: 'date', owner: true, get hint() { return tr('kpa.veh.inspection_hint', 'Дата, до якої дійсний технічний огляд.'); } },
    { key: 'tachograph_on', get label() { return tr('kpa.veh.tachograph', 'Тахограф до'); }, width: 'm', type: 'date', owner: true, get hint() { return tr('kpa.veh.tachograph_hint', 'Дата наступного калібрування (повірки) тахографа.'); } },
    { key: 'service_on', get label() { return tr('kpa.veh.service', 'ТО до'); }, width: 'm', type: 'date', owner: true, get hint() { return tr('kpa.veh.service_hint', 'Дата наступного планового ТО.'); } },
];

export const TRAILER_FIELDS = [
    { key: 'plate', get label() { return tr('kpa.veh.trailer_no', 'Номер причепа'); }, width: 'm', maxlength: 40, required: true, owner: true, placeholder: 'AA 0000 XX', get hint() { return tr('kpa.veh.trailer_no_hint', 'Державний номер причепа, як у техпаспорті.'); } },
    { key: 'type', get label() { return tr('kpa.veh.trailer_type', 'Тип причепа'); }, width: 'm', type: 'trailer_type', owner: true },
    { key: 'make_model', get label() { return tr('kpa.veh.make_model', 'Марка / модель'); }, width: 'l', maxlength: 100 },
    { key: 'capacity_t', get label() { return tr('kpa.veh.capacity', 'Вантажопідйомність'); }, width: 's', get suffix() { return tr('kpa.veh.t', 'т'); }, inputmode: 'decimal', get hint() { return tr('kpa.veh.capacity_hint', 'Вантажопідйомність причепа, т.'); } },
    { key: 'volume_m3', get label() { return tr('kpa.veh.volume', 'Обʼєм'); }, width: 's', get suffix() { return tr('kpa.veh.m3', 'м³'); }, inputmode: 'decimal', get hint() { return tr('kpa.veh.volume_hint', 'Обʼєм кузова причепа, м³.'); } },
    { get section() { return tr('kpa.veh.sec_ttn', 'Для ТТН'); } },
    { key: 'tare_t', get label() { return tr('kpa.veh.tare', 'Тара'); }, width: 's', get suffix() { return tr('kpa.veh.t', 'т'); }, inputmode: 'decimal', get hint() { return tr('kpa.veh.trailer_tare_hint', 'Власна маса порожнього причепа за техпаспортом, т. Додається до тари авто в ТТН.'); } },
    { key: 'max_mass_t', get label() { return tr('kpa.veh.max_mass', 'Макс. дозволена маса'); }, width: 's', get suffix() { return tr('kpa.veh.t', 'т'); }, inputmode: 'decimal', get hint() { return tr('kpa.veh.trailer_max_hint', 'Максимально дозволена повна маса причепа за техпаспортом, т. Додається до макс. маси авто в ТТН.'); } },
    { get section() { return tr('kpa.veh.sec_terms', 'Строки ТО й страхування'); } },
    { key: 'oscpv_on', get label() { return tr('kpa.veh.oscpv', 'ОСЦПВ до'); }, width: 'm', type: 'date', owner: true, get hint() { return tr('kpa.veh.trailer_oscpv_hint', 'Дата, до якої діє поліс ОСЦПВ (якщо причіп застраховано окремо).'); } },
    { key: 'kasko_on', get label() { return tr('kpa.veh.kasko', 'КАСКО до'); }, width: 'm', type: 'date', owner: true, get hint() { return tr('kpa.veh.kasko_hint', 'Дата, до якої діє поліс КАСКО.'); } },
    { key: 'green_card_on', get label() { return tr('kpa.veh.green', 'Зелена карта до'); }, width: 'm', type: 'date', owner: true, get hint() { return tr('kpa.veh.green_hint', 'Дата, до якої діє «Зелена карта» (міжнародне страхування).'); } },
];

export const DRIVER_FIELDS = [
    { key: 'full_name', get label() { return tr('kpa.veh.full_name', 'ПІБ'); }, width: 'xl', maxlength: 200, required: true, get placeholder() { return tr('kpa.veh.full_name_ph', 'Прізвище Імʼя По батькові'); } },
    { key: 'license_no', get label() { return tr('kpa.veh.license', 'Посвідчення'); }, width: 'm', maxlength: 30, get placeholder() { return tr('kpa.veh.license_ph', 'серія й номер'); }, get hint() { return tr('kpa.veh.license_hint', 'Серія й номер посвідчення водія. Потрапляє в ТТН і подорожній лист.'); } },
    { get section() { return tr('kpa.veh.sec_personal', 'Особисті дані (лише директор змінює; у ТТН не потрапляють)'); } },
    { key: 'phone', get label() { return tr('kpa.common.phone', 'Телефон'); }, width: 'ph', maxlength: 25, details: true, inputmode: 'tel', placeholder: '+380…' },
    { key: 'passport', get label() { return tr('kpa.veh.passport', 'Паспорт (серія / номер)'); }, width: 'm', maxlength: 12, details: true, get placeholder() { return tr('kpa.veh.passport_ph', 'АА123456 або 9 цифр'); } },
    { key: 'ipn', get label() { return tr('kpa.term.ipn', 'ІПН / РНОКПП'); }, width: 'm', maxlength: 10, details: true, inputmode: 'numeric', get placeholder() { return tr('kpa.veh.digits10', '10 цифр'); } },
    { key: 'address', get label() { return tr('kpa.common.address', 'Адреса'); }, width: 'xxl', maxlength: 300, details: true },
];

export const numText = (value) => (value === null || value === undefined || value === '' ? '' : String(value).replace('.', ','));
