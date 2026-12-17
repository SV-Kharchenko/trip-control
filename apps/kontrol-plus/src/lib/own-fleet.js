// Модуль «Власний парк» (етап 1): чиста логіка без DOM — доступ, статуси, дошка, лічильники, дозволені дії. Справжню перевірку прав
// роблять RLS і функції БД (*_own_fleet.sql); тут лише підказка інтерфейсу. Цей файл НЕ імпортується з основного бандла:
// його тягне лише lazy-чанк views/own-fleet/ і невеликий гейт у bridge.js (lib/own-fleet-gate.js).
import { kyivDate } from './format.js';
import { ROLE_LABELS } from './gate.js';
import { lazyMap, lazyPair, locale, tr, uiDecimal, usesComma } from './i18n.js';

export const STATUSES = ['new', 'accepted', 'assigned', 'in_progress', 'done', 'cancelled'];
// Підписи — геттери: мова інтерфейсу може змінитися після завантаження модуля. Коди (ключі) у БД і коді не змінюються.
export const STATUS_LABELS = lazyMap([
    lazyPair('new', () => tr('kpa.of.st_new', 'Нова')), lazyPair('accepted', () => tr('kpa.of.st_accepted', 'Прийнята')), lazyPair('assigned', () => tr('kpa.of.st_assigned', 'Призначена')),
    lazyPair('in_progress', () => tr('kpa.of.st_in_progress', 'У рейсі')), lazyPair('done', () => tr('kpa.of.st_done', 'Виконана')), lazyPair('cancelled', () => tr('kpa.of.st_cancelled', 'Скасована')),
]);
// Колонки дошки: «Виконана» — лише за сьогодні; скасовані на дошці не показуються (є у списку).
export const BOARD_COLUMNS = ['new', 'accepted', 'assigned', 'in_progress', 'done'];
export const PRIORITIES = ['normal', 'high', 'urgent'];
export const PRIORITY_LABELS = lazyMap([
    lazyPair('normal', () => tr('kpa.of.prio_normal', 'Звичайний')), lazyPair('high', () => tr('kpa.of.prio_high', 'Високий')), lazyPair('urgent', () => tr('kpa.of.prio_urgent', 'Терміново')),
]);
export const UNIT_KINDS = lazyMap([
    lazyPair('agro', () => tr('kpa.of.unit_agro', 'Агро')), lazyPair('elevator', () => tr('kpa.of.kind_elevator', 'Елеватор')), lazyPair('livestock', () => tr('kpa.of.unit_livestock', 'Тваринництво')),
    lazyPair('warehouse', () => tr('kpa.of.kind_warehouse', 'Склад')), lazyPair('other', () => tr('kpa.of.kind_other', 'Інше')),
]);
export const POINT_KINDS = lazyMap([
    lazyPair('field', () => tr('kpa.of.point_field', 'Поле')), lazyPair('elevator', () => tr('kpa.of.kind_elevator', 'Елеватор')), lazyPair('warehouse', () => tr('kpa.of.kind_warehouse', 'Склад')),
    lazyPair('farm', () => tr('kpa.of.point_farm', 'Ферма')), lazyPair('other', () => tr('kpa.of.kind_other', 'Інше')),
]);
export const OWN_FLEET_ROLE_LABELS = {
    get owner() { return ROLE_LABELS.owner; },
    get director() { return ROLE_LABELS.director; },
    get logist() { return ROLE_LABELS.logist; },
    get requester() { return ROLE_LABELS.requester; },
};

export { ownFleetAccess, ownFleetOnly } from './own-fleet-gate.js';

export const isFinal = (status) => status === 'done' || status === 'cancelled';

// Прострочена: бажаний час минув, а рейс ще не почався (статус < in_progress).
export function isOverdue(request, now = Date.now()) {
    return ['new', 'accepted', 'assigned'].includes(request.status) && Date.parse(request.wanted_at) < now;
}

// Лічильники шапки: нові, термінові (активні з пріоритетом «Терміново»), прострочені.
export function counters(rows, now = Date.now()) {
    const list = rows || [];
    return {
        new: list.filter((r) => r.status === 'new').length,
        urgent: list.filter((r) => r.priority === 'urgent' && !isFinal(r.status)).length,
        overdue: list.filter((r) => isOverdue(r, now)).length,
    };
}

// Фільтри: date — РРРР-ММ-ДД (бажаний день за Києвом), unitId, priority. Порожнє значення — без обмеження.
export function filterRequests(rows, { date = '', unitId = '', priority = '' } = {}) {
    return (rows || []).filter((r) => (!unitId || r.unit_id === unitId) && (!priority || r.priority === priority)
        && (!date || kyivDate(new Date(r.wanted_at)) === date));
}

const byWanted = (a, b) => Date.parse(a.wanted_at) - Date.parse(b.wanted_at) || a.number - b.number;
const byPriority = (a, b) => PRIORITIES.indexOf(b.priority) - PRIORITIES.indexOf(a.priority) || byWanted(a, b);

// Колонки дошки: у кожній термінові вище; «Виконана» — лише закриті сьогодні (за Києвом).
export function boardGroups(rows, filters = {}, now = Date.now()) {
    const today = kyivDate(new Date(now));
    const out = Object.fromEntries(BOARD_COLUMNS.map((s) => [s, []]));
    for (const r of filterRequests(rows, filters)) {
        if (!(r.status in out)) continue;
        if (r.status === 'done' && !(r.done_at && kyivDate(new Date(r.done_at)) === today)) continue;
        out[r.status].push(r);
    }
    for (const s of BOARD_COLUMNS) out[s].sort(s === 'done' ? byWanted : byPriority);
    return out;
}

// Дії над заявкою для ролі — дзеркало правил fleet_request_transition / fleet_request_assign на сервері.
export function nextActions(request, role, userId) {
    if (!request || isFinal(request.status)) return [];
    if (role === 'requester') {
        return request.status === 'new' && request.created_by === userId ? [{ to: 'cancelled', label: tr('kpa.of.act_cancel_request', 'Скасувати заявку'), needsReason: true, danger: true }] : [];
    }
    if (!['owner', 'director', 'logist'].includes(role)) return [];
    const out = [];
    if (request.status === 'new') out.push({ to: 'accepted', label: tr('kpa.of.act_accept', 'Прийняти') });
    if (request.status === 'accepted') out.push({ to: 'assigned', label: tr('kpa.of.act_assign', 'Призначити авто й водія'), assign: true });
    if (request.status === 'assigned') {
        out.push({ to: 'in_progress', label: tr('kpa.of.act_start', 'Почати рейс') });
        out.push({ to: 'assigned', label: tr('kpa.of.act_reassign', 'Змінити призначення'), assign: true });
        out.push({ to: 'accepted', label: tr('kpa.of.act_unassign', 'Зняти призначення') });
    }
    if (request.status === 'in_progress') out.push({ to: 'done', label: tr('kpa.of.act_finish', 'Завершити') });
    out.push({ to: 'cancelled', label: tr('kpa.common.cancel', 'Скасувати'), needsReason: true, danger: true });
    return out;
}

// «Пшениця · 25 т» / «Wheat · 25 t»: вантаж і (за наявності) обсяг у тоннах.
export function cargoText(request) {
    return request.cargo + (request.qty_t ? ' · ' + tr('kpa.of.qty_t', '{n} т', { n: uiDecimal(request.qty_t) }) : '');
}

export function routeText(request, points = []) {
    const name = (id, text) => {
        const p = id ? points.find((x) => x.id === id) : null;
        return p ? p.name : text || '—';
    };
    return name(request.from_point_id, request.from_text) + ' → ' + name(request.to_point_id, request.to_text);
}

const BY_CODE = [
    [/OWN_FLEET_FORBIDDEN|FLEET_REQUEST_FORBIDDEN/, () => tr('kpa.of.err_forbidden', 'Недостатньо прав для цієї дії.')],
    [/FLEET_REQUEST_NOT_FOUND/, () => tr('kpa.of.err_not_found', 'Заявку не знайдено. Оновіть дошку.')],
    [/FLEET_REQUEST_BAD_TRANSITION/, () => tr('kpa.of.err_bad_transition', 'Цей перехід статусу недоступний: заявка вже змінилась. Оновіть дошку.')],
    [/FLEET_REQUEST_REASON_REQUIRED/, () => tr('kpa.of.err_reason', 'Вкажіть причину скасування.')],
    [/FLEET_REQUEST_USE_ASSIGN/, () => tr('kpa.of.err_use_assign', 'Авто й водія призначайте кнопкою «Призначити».')],
    [/FLEET_REQUEST_BAD_ASSIGNMENT/, () => tr('kpa.of.err_bad_assignment', 'Оберіть авто та водія з вашого автопарку (причіп — за потреби).')],
    [/FLEET_REQUEST_TRAILER_ARCHIVED/, () => tr('kpa.of.err_trailer_archived', 'Причіп в архіві: оберіть активний причіп.')],
    [/FLEET_REQUEST_BAD_TRIP/, () => tr('kpa.of.err_bad_trip', 'Подорожній лист не знайдено або він належить іншій компанії.')],
    [/REQUESTER_WORKS_ELSEWHERE/, () => tr('kpa.of.err_works_elsewhere', 'Цей акаунт уже працює в іншій компанії. Запросіть замовника на іншу пошту.')],
    [/REQUESTER_IS_MEMBER/, () => tr('kpa.of.err_is_member', 'Ця людина вже учасник або менеджер компанії — замовником підрозділу бути не може.')],
    [/FLEET_REQUEST_BAD_POINT/, () => tr('kpa.of.err_bad_point', 'Ця точка недоступна для вашого підрозділу.')],
    [/FLEET_REQUEST_INVALID/, () => tr('kpa.of.err_invalid', 'Перевірте бажаний час і пріоритет.')],
    [/OWN_FLEET_UNIT_NOT_IN_ORG/, () => tr('kpa.of.err_unit_not_in_org', 'Підрозділ не знайдено або він в архіві.')],
    [/OWN_FLEET_RESPONSIBLE_NOT_MEMBER/, () => tr('kpa.of.err_responsible', 'Відповідальний має бути учасником компанії.')],
    [/REQUESTER_LIMIT/, () => tr('kpa.of.err_requester_limit', 'Досягнуто ліміт замовників підрозділів (30, разом із відкритими запрошеннями).')],
    [/REQUESTER_INVITE_NOT_FOUND/, () => tr('kpa.of.err_invite_not_found', 'Запрошення не знайдено або строк дії минув.')],
    [/REQUESTER_INVITE_USED/, () => tr('kpa.of.err_invite_used', 'Запрошення вже прийнято.')],
    [/INVITE_EMAIL_MISMATCH/, () => tr('kpa.of.err_email_mismatch', 'Запрошення надіслано на іншу пошту.')],
    [/org_units_name_uq/, () => tr('kpa.of.err_unit_name', 'Підрозділ з такою назвою вже є.')],
    [/violates check constraint/, () => tr('kpa.of.err_check', 'Перевірте заповнені поля.')],
];
export function ownFleetErrorText(error) {
    const text = String((error && (error.message || error.code)) || '');
    const hit = BY_CODE.find(([re]) => re.test(text));
    return hit ? hit[1]() : tr('kpa.err.generic', 'Не вдалося виконати дію. Спробуйте ще раз.');
}

// Час для людини за Києвом: uk — «04.11 14:30», en — «04/11 14:30».
export function fmtWhen(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    const uk = usesComma(); // дд.мм і 24-годинний формат: uk, ru
    const parts = new Intl.DateTimeFormat(locale(), { timeZone: 'Europe/Kyiv', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', ...(uk ? { hour12: false } : { hourCycle: 'h23' }) }).formatToParts(d);
    const g = (t) => (parts.find((p) => p.type === t) || {}).value || '';
    return g('day') + (uk ? '.' : '/') + g('month') + ' ' + g('hour') + ':' + g('minute');
}

// <input type="datetime-local"> ↔ ISO (локальний час браузера).
export function toLocalInput(iso) {
    const d = new Date(iso);
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
export function fromLocalInput(value) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
