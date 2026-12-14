// Фільтр статусів «Документів»: у кожної вкладки — лише ті статуси, що реально бувають у цього виду. На «Усі» — лише спільні для всіх
// видів (анульовано). Значення збігаються з p_status відповідних RPC (kp_doc_list, kp_ttn_list, kp_trip_sheet_list,
// kp_contract_list_all, kp_other_list).
const ALL = lazyPair('', () => tr('kpa.docs.all_statuses', 'Усі статуси'));
const CANCELLED = lazyPair('cancelled', () => tr('kpa.pay.cancelled', 'Анульовано'));
import { lazyPair, tr } from './i18n.js';

export const TAB_STATUS_OPTIONS = {
    all: [ALL, CANCELLED],
    ttn: [ALL, lazyPair('issued', () => tr('kpa.pay.issued', 'Виставлено')), CANCELLED],
    acts: [ALL, lazyPair('issued', () => tr('kpa.docs.st_active', 'Активні')), CANCELLED],
    invoices: [ALL, lazyPair('unpaid', () => tr('kpa.docs.st_unpaid', 'Неоплачені')), lazyPair('issued', () => tr('kpa.pay.issued', 'Виставлено')), lazyPair('partial', () => tr('kpa.pay.partial', 'Частково оплачено')), lazyPair('paid', () => tr('kpa.pay.paid', 'Оплачено')), lazyPair('overdue', () => tr('kpa.pay.overdue', 'Прострочено')), CANCELLED],
    trip_sheets: [ALL, lazyPair('issued', () => tr('kpa.ts.st_issued', 'Видано')), lazyPair('closed', () => tr('kpa.ts.st_closed', 'Закрито')), CANCELLED],
    contracts: [ALL, lazyPair('active', () => tr('kpa.contract.v_active', 'Діє')), lazyPair('expired', () => tr('kpa.contract.v_expired', 'Закінчився')), CANCELLED],
    other: [ALL, lazyPair('active', () => tr('kpa.contract.v_active', 'Діє')), lazyPair('expired', () => tr('kpa.contract.v_expired', 'Закінчився')), CANCELLED],
};

export function statusOptions(tab) {
    return TAB_STATUS_OPTIONS[tab || 'all'] || TAB_STATUS_OPTIONS.all;
}

export function statusAllowed(tab, value) {
    return statusOptions(tab).some(([v]) => v === (value || ''));
}

// Бейдж строку дії договору / документа з рядка kp_contract_list_all / kp_other_list.
export function validityBadge(row) {
    if (row.status === 'cancelled') return { key: 'cancelled', label: tr('kpa.pay.cancelled', 'Анульовано') };
    if (row.expired) return { key: 'overdue', label: tr('kpa.contract.v_expired', 'Закінчився') };
    if (row.expiring_soon) return { key: 'partial', label: tr('kpa.contract.v_soon', 'Закінчується за 30 днів') };
    return { key: 'issued', label: tr('kpa.contract.v_active', 'Діє') };
}
