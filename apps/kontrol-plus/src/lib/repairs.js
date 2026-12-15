// Ремонти і склад (етап 3a): чисті функції інтерфейсу — доступ за роллю, підсумки ремонту, перевірка форми,
// тексти помилок і статусів. Права однаково перевіряє база (kp_repairs_can_write і функції запису).
import { num } from './format.js';
import { odometerErrorText } from './errors.js';
import { ROLE_LABELS } from './gate.js';
import { tr, lazyMap, lazyPair } from './i18n.js';

// Одиниця виміру запчастини мовою інтерфейсу: у БД лежить те, що ввів користувач; поширені українські позначення перекладаються, решта — як є.
export function unitText(unit) {
    const u = String(unit ?? '');
    switch (u) {
        case 'шт': return tr('kpa.unit.pcs', 'шт'); // i18n-keep: значення одиниці з БД (порівняння)
        case 'л': return tr('kpa.unit.l', 'л'); // i18n-keep: значення одиниці з БД (порівняння)
        case 'кг': return tr('kpa.unit.kg', 'кг'); // i18n-keep: значення одиниці з БД (порівняння)
        case 'м': return tr('kpa.unit.m', 'м'); // i18n-keep: значення одиниці з БД (порівняння)
        case 'компл': return tr('kpa.unit.set', 'компл'); // i18n-keep: значення одиниці з БД (порівняння)
        default: return u;
    }
}

export const REPAIR_ROLE_LABELS = {
    get owner() { return ROLE_LABELS.owner; },
    get director() { return ROLE_LABELS.director; },
    get logist() { return ROLE_LABELS.logist; },
    get repair_manager() { return ROLE_LABELS.repair_manager; },
};

// rctx — kp_repairs_context(), kpctx — kp_context().
export function repairsAccess(rctx, kpctx) {
    const visible = Boolean(rctx && rctx.org_id);
    const role = visible ? rctx.role || null : null;
    return {
        visible,
        role,
        canWrite: visible && rctx.can_write === true,
        canManage: visible && rctx.can_manage_handlers === true,
        // «Скасувати сторно»: лише директор (owner) і відповідальний за ремонти (repair_manager) своєї організації — так само перевіряє repair_unstorno.
        canUnstorno: visible && rctx.can_write === true && (role === 'owner' || role === 'repair_manager'),
        // Відповідальний за ремонти без власного Контроль+: лише вкладка «Ремонти», без «Клієнтів», «Звіту», «GPS» і без екрана тарифу.
        repairsOnly: visible && !(kpctx && kpctx.control_plus === true),
    };
}

const round2 = (n) => Math.round(n * 100) / 100;

// Підсумок форми: запчастини за поточною середньою (як спише сервер), СТО, разом.
export function repairTotals(lines, partsById, serviceCost) {
    let parts = 0;
    for (const line of lines || []) {
        const part = partsById.get(line.part_id);
        const qty = num(line.qty);
        if (part && qty !== null && qty > 0) parts += round2(qty * Number(part.avg_cost || 0));
    }
    const service = Math.max(0, num(serviceCost) || 0);
    return { parts: round2(parts), service: round2(service), total: round2(parts + service) };
}

// Помилки форми ремонту (клієнтська перевірка; сервер перевіряє ще раз, усе або нічого).
export function validateRepairForm(form, partsById, today) {
    const errors = [];
    if (!form.vehicle_id) errors.push({ field: 'vehicle', text: tr('kpa.repair.err_vehicle', 'Оберіть авто.') });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date || '') || form.date > today) errors.push({ field: 'date', text: tr('kpa.repair.err_date', 'Дата ремонту — не пізніше сьогодні.') });
    const odometer = form.odometer === '' || form.odometer === null || form.odometer === undefined ? null : Number(form.odometer);
    if (odometer !== null && (!Number.isInteger(odometer) || odometer < 0 || odometer > 10000000)) errors.push({ field: 'odometer', text: tr('kpa.repair.err_odometer', 'Одометр — ціле число км.') });
    const works = String(form.works || '').trim();
    if (!works) errors.push({ field: 'works', text: tr('kpa.repair.err_works', 'Опишіть роботи.') });
    else if (works.length > 2000) errors.push({ field: 'works', text: tr('kpa.repair.err_works_len', 'Опис робіт — до 2000 символів.') });
    if (String(form.provider || '').trim().length > 200) errors.push({ field: 'provider', text: tr('kpa.repair.err_provider', 'Назва СТО — до 200 символів.') });
    const service = form.service_cost === '' || form.service_cost === null || form.service_cost === undefined ? 0 : num(form.service_cost);
    if (service === null || service < 0) errors.push({ field: 'service_cost', text: tr('kpa.repair.err_service', 'Вартість СТО — число від 0.') });
    const need = new Map();
    (form.lines || []).forEach((line, i) => {
        if (!line.part_id && (line.qty === '' || line.qty === undefined)) return;
        const part = partsById.get(line.part_id);
        const qty = num(line.qty);
        if (!part) errors.push({ field: 'line-' + i, text: tr('kpa.repair.err_line_part', 'Рядок {n}: оберіть запчастину.', { n: i + 1 }) });
        else if (qty === null || qty <= 0) errors.push({ field: 'line-' + i, text: tr('kpa.repair.err_line_qty', 'Рядок {n}: кількість більше 0.', { n: i + 1 }) });
        else need.set(part.id, (need.get(part.id) || 0) + qty);
    });
    for (const [id, qty] of need) {
        const part = partsById.get(id);
        if (qty > Number(part.qty)) errors.push({ field: 'stock', text: tr('kpa.repair.err_stock', 'Не вистачає на складі: {name} (є {qty} {unit}).', { name: part.name, qty: Number(part.qty), unit: unitText(part.unit || '') }) });
    }
    if (!works && !need.size && !service) errors.push({ field: 'empty', text: tr('kpa.repair.err_empty', 'Ремонт порожній.') });
    return errors;
}

// Рядки запчастин для kp_repair_post / kp_repair_save_with_maintenance.
export function repairPartsPayload(lines) {
    return (lines || []).filter((l) => l.part_id && num(l.qty) > 0).map((l) => ({ part_id: l.part_id, qty: num(l.qty) }));
}

const REPAIR_ERRORS = [
    [/REPAIRS_FORBIDDEN/, () => tr('kpa.repair.e_forbidden', 'Немає права вносити ремонти. Попросіть директора призначити вас відповідальним.')],
    [/REPAIR_VOID_EXPIRED/, () => tr('kpa.repair.e_void_expired', 'Минуло 24 години — сторнувати може лише директор або менеджер.')],
    [/REPAIR_ALREADY_VOID/, () => tr('kpa.repair.e_already_void', 'Ремонт уже сторновано.')],
    [/REPAIR_NOT_VOID/, () => tr('kpa.repair.e_not_void', 'Ремонт не сторновано: скасовувати нічого. Оновіть сторінку.')],
    [/RECEIPT_ALREADY_USED/, () => tr('kpa.repair.e_receipt_used', 'Запчастини з цього приходу вже використано — сторно неможливе. Зробіть коригування.')],
    [/RECEIPT_ALREADY_REVERSED/, () => tr('kpa.repair.e_receipt_reversed', 'Прихід уже сторновано.')],
    [/PART_ARTICLE_EXISTS/, () => tr('kpa.repair.e_article_exists', 'Запчастина з таким артикулом уже є.')],
    [/PARTS_LIMIT/, () => tr('kpa.repair.e_parts_limit', 'Досягнуто ліміту 5000 запчастин.')],
    [/PART_NOT_FOUND/, () => tr('kpa.repair.e_part_not_found', 'Запчастину не знайдено. Оновіть сторінку.')],
    [/REPAIR_VEHICLE_NOT_FOUND/, () => tr('kpa.err.gps_vehicle', 'Авто не знайдено в автопарку вашої компанії.')],
    [/REPAIR_WORKS/, () => tr('kpa.repair.e_works', 'Опишіть роботи (до 2000 символів).')],
    [/REPAIR_BAD_PARTS/, () => tr('kpa.repair.e_bad_parts', 'Перевірте рядки запчастин.')],
    [/BAD_DATE/, () => tr('kpa.doc.e_bad_date', 'Перевірте дату.')],
    [/IMPORT_HAS_ERRORS/, () => tr('kpa.repair.e_import_errors', 'У файлі є помилкові рядки — нічого не імпортовано.')],
    [/IMPORT_TOO_LARGE/, () => tr('kpa.repair.e_import_large', 'Понад 2000 рядків. Розбийте файл на частини.')],
    [/REPAIR_MANAGER_LIMIT/, () => tr('kpa.repair.e_manager_limit', 'Уже 2 відповідальних за ремонти (разом із чинними запрошеннями).')],
    [/REPAIR_HANDLER_NOT_LOGIST/, () => tr('kpa.repair.e_not_logist', 'Призначити можна лише активного логіста компанії.')],
    [/REPAIR_HANDLER_EXISTS/, () => tr('kpa.repair.e_handler_exists', 'Цю людину вже призначено.')],
    [/ADJUST_REASON/, () => tr('kpa.repair.e_adjust_reason', 'Вкажіть причину коригування.')],
    // ТО і вартість на км (етап 3b).
    [/MAINT_TYPE_EXISTS/, () => tr('kpa.maint.e_type_exists', 'Тип ТО з такою назвою вже є.')],
    [/MAINT_TYPE_ARCHIVED/, () => tr('kpa.maint.e_type_archived', 'Цей тип ТО в архіві. Оновіть сторінку.')],
    [/MAINT_TYPE_NOT_FOUND/, () => tr('kpa.maint.e_type_not_found', 'Тип ТО не знайдено. Оновіть сторінку.')],
    [/MAINT_TYPE_NAME/, () => tr('kpa.maint.e_type_name', 'Назва типу ТО — від 1 до 80 символів.')],
    [/MAINT_TYPE_INTERVAL/, () => tr('kpa.maint.e_type_interval', 'Вкажіть інтервал: км від 1 до 1 000 000 і/або місяці від 1 до 120.')],
    [/MAINT_TYPES_LIMIT/, () => tr('kpa.maint.e_types_limit', 'Досягнуто ліміту 100 типів ТО.')],
    [/MAINT_BAD_TYPES/, () => tr('kpa.maint.e_bad_types', 'Забагато типів ТО в одному ремонті.')],
    [/ODOMETER_BAD_VALUES/, () => tr('kpa.maint.e_odometer_values', 'Показник одометра — ціле число від 0 до 10 000 000 км.')],
    [/ODOMETER_LIMIT/, () => tr('kpa.maint.e_odometer_limit', 'Забагато показників одометра для цього авто.')],
    [/REPAIR_NOT_FOUND/, () => tr('kpa.repair.e_not_found', 'Ремонт не знайдено. Оновіть сторінку.')],
    [/PERIOD_TOO_LONG/, () => tr('kpa.cost.e_period_long', 'Період завеликий — менше 3 років.')],
    [/BAD_PERIOD/, () => tr('kpa.contract.period_check', 'Перевірте період: «з» не пізніше «по».')],
    [/CONTROL_PLUS_REQUIRED/, () => tr('kpa.repair.e_plan', 'Розділ доступний у тарифі Контроль+.')],
    [/Failed to fetch|NetworkError|Load failed/i, () => tr('kpa.err.network', 'Немає зʼєднання з сервером. Перевірте інтернет.')],
];

export function repairErrorText(error) {
    if (!error) return '';
    const message = String(error.message || error.error || error);
    const odometer = odometerErrorText(error);
    if (odometer) return odometer;
    if (/STOCK_INSUFFICIENT/.test(message)) {
        return error.details ? tr('kpa.repair.err_stock_detail', 'Не вистачає на складі: {details}. Нічого не списано.', { details: String(error.details).slice(0, 200) })
            : tr('kpa.repair.err_stock_none', 'Не вистачає на складі. Нічого не списано.');
    }
    for (const [pattern, text] of REPAIR_ERRORS) if (pattern.test(message)) return text();
    if (error.code === '42501') return tr('kpa.err.forbidden', 'Недостатньо прав для цієї дії.');
    return tr('kpa.err.generic', 'Не вдалося виконати дію. Спробуйте ще раз.');
}

export const INVITE_STATUS_LABELS = lazyMap([
    lazyPair('sent', () => tr('kpa.contract.st_sent', 'надіслано')),
    lazyPair('expired', () => tr('kpa.handlers.st_expired', 'прострочено')),
    lazyPair('declined', () => tr('kpa.handlers.st_declined', 'відхилено')),
    lazyPair('revoked', () => tr('kpa.handlers.st_revoked', 'скасовано')),
    lazyPair('accepted', () => tr('kpa.handlers.st_accepted', 'прийнято')),
]);

export function seatsText(seats) {
    if (!seats) return '';
    return tr('kpa.handlers.seats', 'Відповідальних за ремонти: {used} з {limit}', { used: seats.used, limit: seats.limit })
        + (seats.pending ? tr('kpa.handlers.seats_pending', ' (з них очікують: {n})', { n: seats.pending }) : '');
}

export function importStatusLabel(status) {
    return status === 'new_part' ? tr('kpa.repair.status_new_part', 'Нова запчастина') : status === 'receipt_existing' ? tr('kpa.repair.status_receipt', 'Прихід до наявної') : tr('kpa.repair.status_error', 'Помилка');
}

// Одиниця для БД: зберігаються лише українські коди (шт, л, кг, м, компл) незалежно від мови інтерфейсу; англійські позначення з екрана повертаємо назад.
export function unitCode(value) {
    const u = String(value ?? '').trim();
    switch (u.toLowerCase()) {
        case 'pcs': case 'pc': return 'шт'; // i18n-keep: український код одиниці для БД
        case 'l': return 'л'; // i18n-keep: український код одиниці для БД
        case 'kg': return 'кг'; // i18n-keep: український код одиниці для БД
        case 'm': return 'м'; // i18n-keep: український код одиниці для БД
        case 'set': return 'компл'; // i18n-keep: український код одиниці для БД
        default: return u;
    }
}

// Текст помилки рядка з kp_parts_import: сервер пише українською «Колонка: правило»; назви колонок лишаються як у файлі, правило перекладається.
const RULE_MAX = /^до (\d+) символів$/; // i18n-keep: текст правила сервера (порівняння)
export function importErrorText(text) {
    const s = String(text);
    const colon = s.indexOf(': ');
    if (colon > 0) {
        const col = s.slice(0, colon);
        const rule = s.slice(colon + 2);
        const max = RULE_MAX.exec(rule);
        const rules = {
            '1–200 символів': () => tr('kpa.import.rule_len', '1–200 символів'), // i18n-keep: текст правила сервера (ключ відповідності)
            'число більше 0': () => tr('kpa.import.rule_qty', 'число більше 0'), // i18n-keep: текст правила сервера (ключ відповідності)
            'число від 0': () => tr('kpa.import.rule_price', 'число від 0'), // i18n-keep: текст правила сервера (ключ відповідності)
            'ДД.ММ.РРРР або РРРР-ММ-ДД': () => tr('kpa.import.rule_date', 'ДД.ММ.РРРР або РРРР-ММ-ДД'), // i18n-keep: текст правила сервера (ключ відповідності)
        };
        const known = max ? () => tr('kpa.import.rule_max', 'до {n} символів', { n: max[1] }) : rules[rule];
        if (known) return tr('kpa.import.col_rule', '{col}: {rule}', { col, rule: known() });
    }
    if (s === 'Артикул повторюється у файлі') return tr('kpa.import.dup_article', '{col} повторюється у файлі', { col: 'Артикул' }); // i18n-keep: текст сервера й назва колонки файлу
    if (s === 'Назва без артикула повторюється у файлі') return tr('kpa.import.dup_name', '{name} без {article} повторюється у файлі', { name: 'Назва', article: 'артикула' }); // i18n-keep: текст сервера й назви колонок файлу
    if (s === 'Забагато запчастин (понад 5000)') return tr('kpa.import.too_many', 'Забагато запчастин (понад 5000)'); // i18n-keep: текст сервера (порівняння)
    return s;
}

export function stockValue(part) {
    return round2(Number(part.qty || 0) * Number(part.avg_cost || 0));
}
