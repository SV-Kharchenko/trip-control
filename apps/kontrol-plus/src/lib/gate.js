// Гейт вкладок Контроль+ за відповіддю kp_context(). Лише підказка інтерфейсу: справжня перевірка — RLS і функції БД
// (CONTROL_PLUS_REQUIRED для org без plan = 'control_plus').
import { tr } from './i18n.js';

// Підписи ролей мовою інтерфейсу (коди ролей у БД і коді не міняються): owner — Директор / Director, director — Менеджер / Manager,
// logist — Логіст / Dispatcher, repair_manager — Відповідальний за ремонти / Repairs manager, requester — Замовник підрозділу / Department requester.
export const ROLE_LABELS = {
    get owner() { return tr('roles.owner', 'Директор'); },
    get logist() { return tr('roles.logist', 'Логіст'); },
    get director() { return tr('roles.director', 'Менеджер'); },
    get repair_manager() { return tr('roles.repair_manager', 'Відповідальний за ремонти'); },
    get requester() { return tr('roles.requester', 'Замовник підрозділу'); },
};

export function crmAccess(context) {
    if (!context) return 'paywall';
    return context.control_plus === true ? 'open' : 'paywall';
}

// Вкладка «GPS»: видно всім ролям організації на control_plus; керує owner; метадані підключення бачать owner
// і director (як RLS gps_integrations); юніти й мапінг (перегляд) — усі.
export function gpsAccess(context) {
    const plan = Boolean(context && context.control_plus === true);
    const role = plan ? context.role : null;
    return {
        visible: plan,
        canManage: role === 'owner',
        seesIntegration: role === 'owner' || role === 'director',
    };
}

export function crmPermissions(context) {
    const role = context && context.control_plus === true ? context.role : null;
    return {
        canWrite: role === 'owner' || role === 'logist',
        canDelete: role === 'owner',
    };
}

// Виправлення типу юніта GPS і ручні групи: «Директор» (owner) і «Менеджер» (director), як RLS gps_groups / gps_set_kind.
export function gpsCanEditKinds(context) {
    const role = context && context.control_plus === true ? context.role : null;
    return role === 'owner' || role === 'director';
}
