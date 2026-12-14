// Коди помилок з міграцій Контроль+ і типові помилки Postgres / Supabase Auth → зрозумілий текст.
import { fmtDay, fmtNum, tr } from './i18n.js';

// Показник одометра поза межами сусідніх баз (kp_odometer_guard, етап 3b): межа — 'prev' (попередня база, нове
// значення менше) або 'next' (наступна база, нове значення більше — вставка «в минуле»).
export function odometerDecreaseText(km, readOn, kind = 'prev') {
    const params = { km: fmtNum(km), date: fmtDay(readOn) };
    return kind === 'next'
        ? tr('kpa.err.odometer_next', 'Показник одометра більший за наступний ({km} км на {date})', params)
        : tr('kpa.err.odometer_prev', 'Показник одометра менший за попередній ({km} км на {date})', params);
}

// ODOMETER_DECREASE з бази: DETAIL 'км|РРРР-ММ-ДД', HINT 'prev' / 'next'.
export function odometerErrorText(error) {
    if (!error || !/ODOMETER_DECREASE/.test(String(error.message || ''))) return null;
    const [km, readOn] = String(error.details || '').split('|');
    return km && readOn ? odometerDecreaseText(km, readOn, error.hint === 'next' ? 'next' : 'prev') : tr('kpa.err.odometer', 'Показник одометра менший за попередній.');
}

const BY_MESSAGE = [
    [/CONTROL_PLUS_REQUIRED/, () => tr('kpa.err.plan', 'Цей розділ доступний у тарифі Контроль+.')],
    [/CLIENT_NOT_FOUND/, () => tr('kpa.err.client_not_found', 'Клієнта не знайдено або він належить іншій організації.')],
    [/CLIENT_LINK_FORBIDDEN/, () => tr('kpa.err.link_forbidden', 'Привʼязати можна лише власний рейс (директор — будь-який рейс організації).')],
    [/CLIENT_LINK_ORG_MISMATCH/, () => tr('kpa.err.link_org', 'Рейс і клієнт мають бути з однієї організації.')],
    [/CLIENT_ORG_IMMUTABLE/, () => tr('kpa.err.client_org', 'Клієнта не можна перенести в іншу організацію.')],
    [/BAD_PERIOD/, () => tr('kpa.err.bad_period', 'Перевірте період: «з» не пізніше «по», не довше двох років.')],
    [/BAD_GROUP/, () => tr('kpa.err.bad_group', 'Невідоме групування звіту.')],
    [/GPS_MAP_FORBIDDEN/, () => tr('kpa.err.gps_map', 'Привʼязку юнітів до авто змінює лише директор компанії.')],
    [/GPS_VEHICLE_TAKEN|gps_vehicles_integration_vehicle_uidx/, () => tr('kpa.err.gps_taken', 'Це авто вже привʼязане до іншого юніта.')],
    [/GPS_VEHICLE_NOT_FOUND|GPS_VEHICLE_ORG_MISMATCH/, () => tr('kpa.err.gps_vehicle', 'Авто не знайдено в автопарку вашої компанії.')],
    [/GPS_UNIT_NOT_FOUND/, () => tr('kpa.err.gps_unit', 'Юніт не знайдено. Оновіть список юнітів.')],
    [/clients_org_edrpou_uidx/, () => tr('kpa.err.edrpou_exists', 'Клієнт з таким ЄДРПОУ вже є.')],
    [/clients_org_ipn_uidx/, () => tr('kpa.err.ipn_exists', 'Клієнт з таким ІПН вже є.')],
    [/Invalid login credentials/i, () => tr('kpa.err.bad_login', 'Невірний email або пароль.')],
    [/Email not confirmed/i, () => tr('kpa.err.email_unconfirmed', 'Email ще не підтверджено — відкрийте лист від Trip Control.')],
    [/User is banned|banned/i, () => tr('kpa.err.banned', 'Акаунт заблоковано. Звʼяжіться з підтримкою Trip Control.')],
    [/Failed to fetch|NetworkError|Load failed/i, () => tr('kpa.err.network', 'Немає зʼєднання з сервером. Перевірте інтернет.')],
];

const BY_CODE = {
    '42501': () => tr('kpa.err.forbidden', 'Недостатньо прав для цієї дії.'),
    '23505': () => tr('kpa.err.duplicate', 'Такий запис уже існує.'),
    '23514': () => tr('kpa.err.format', 'Дані не пройшли перевірку формату.'),
    '23503': () => tr('kpa.err.missing_ref', 'Повʼязаний запис не знайдено.'),
    'PGRST301': () => tr('kpa.err.session', 'Сесія завершилась — увійдіть ще раз.'),
};

export function errorText(error) {
    if (!error) return '';
    const message = String(error.message || error.error_description || error);
    const odometer = odometerErrorText(error);
    if (odometer) return odometer;
    for (const [pattern, text] of BY_MESSAGE) if (pattern.test(message)) return text();
    if (error.code && BY_CODE[error.code]) return BY_CODE[error.code]();
    return tr('kpa.err.generic', 'Не вдалося виконати дію. Спробуйте ще раз.');
}

// Помилка «немає тарифу» — показуємо екран Контроль+ замість повідомлення.
export function isPlanError(error) {
    return Boolean(error && /CONTROL_PLUS_REQUIRED/.test(String(error.message || '')));
}
