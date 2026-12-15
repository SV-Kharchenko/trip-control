// Локалізація Контроль+ (apps/kontrol-plus/src): у якій фазі перекладається кожен модуль. Використовує scripts/i18n-check.mjs.
// Кожен .js у src має бути рівно в одному списку (новий модуль без запису — помилка перевірки).
//   2a    — переклад обовʼязковий: жодного українського рядка поза tr(…) і // i18n-keep;
//   legal — юридичні документи (PDF / Excel / сума прописом): завжди українською, маркер i18n-keep на початку файла, tr(…) заборонено;
//   2c    — ще не перекладені (переносити до 2a у своєму PR);
//   internal — внутрішні інструменти власника: лише українською, маркер i18n-keep на початку файла, tr(…) заборонено.
export const KP_SRC = 'apps/kontrol-plus/src';
export const KP_LEGAL_MARKER = '// i18n-keep: юридичний документ, тільки uk';
export const KP_INTERNAL_MARKER = '// i18n-keep: внутрішній інструмент власника, тільки uk';

export const KP_SCOPE = {
    // інфраструктура, оболонка, вхід / онбординг, пейвол, загальні помилки й тости
    '2a': [
        'bridge.js', 'kp-calc.js', 'kp-mobile.js', 'kp-windows.js', 'nav-icons.js', 'shell-icons.js', 'shell-menu.js', 'shell.js', 'site-bridge.js', 'ui-scale.js', 'ui.js',
        'lib/android-app.js', 'lib/errors.js', 'lib/features.js', 'lib/flag-check.js', 'lib/gate.js', 'lib/gps-client.js', 'lib/i18n.js', 'lib/mobile-core.js',
        'lib/own-fleet-gate.js', 'lib/own-fleet-invite.js', 'lib/route.js', 'lib/ui-scale.js', 'lib/windows-core.js',
        'views/agro-stub.js', 'views/paywall.js',
        // фаза 2b-1: клієнти, договори, реквізити, автопарк-шаблон, вікно заявки, спільні форми й формати
        'lib/contracts.js', 'lib/csv.js', 'lib/field-hint.js', 'lib/form-hints.js', 'lib/format.js', 'lib/kep-widget.js', 'lib/plates.js', 'lib/registry.js', 'lib/validate.js', 'lib/xlsx.js', 'views/client-card.js', 'views/client-form.js', 'views/clients.js', 'views/company.js', 'views/contracts.js', 'views/docs-contracts.js', 'views/docs-link-client.js', 'views/docs-requisites.js', 'views/registry.js', 'views/request-window.js',
        // фаза 2b-2: ТТН, подорожні листи, рахунки, акти, «Інші документи», лист із документами
        'lib/docs-pdf-client.js', 'lib/docs-requests.js', 'lib/docs-tabs.js', 'lib/docs.js', 'lib/other-docs.js', 'lib/trip-sheet-refuels.js', 'lib/trip-sheet-stages.js', 'lib/trip-sheet.js', 'lib/ttn-hints.js', 'lib/ttn.js', 'views/doc-email.js', 'views/docs-card.js', 'views/docs-debts.js', 'views/docs-form.js', 'views/docs-other.js', 'views/docs-request-picker.js', 'views/docs-totals.js', 'views/docs-ts-card.js', 'views/docs-ts-form.js', 'views/docs-ts-refuels.js', 'views/docs-ts-stages.js', 'views/docs-ttn-card.js', 'views/docs-ttn-form.js', 'views/docs.js',
        // фаза 2c-1: дашборд, автопарк, водії, GPS і карта, статистика, звіти
        'lib/dashboard.js', 'lib/fleet.js', 'lib/gps-catalog.js', 'lib/report.js', 'lib/site-fleet.js', 'lib/stats.js', 'views/dashboard.js', 'views/drivers.js', 'views/fleet.js', 'views/gps.js', 'views/gps-map.js', 'views/report.js', 'views/stats.js',
        // фаза 2c-2: ремонти, ТО, склад запчастин, вартість ремонтів, імпорт залишків, відповідальні
        'lib/maintenance.js', 'lib/repairs.js', 'views/repairs-cost.js', 'views/repairs-form.js', 'views/repairs-handlers.js', 'views/repairs-import.js', 'views/repairs-maintenance.js', 'views/repairs-stock.js', 'views/repairs.js',
    ],
    legal: [
        'lib/amount-words.js', 'lib/count-words.js', 'lib/pdf-docs-text.js', 'lib/pdf-docs.js', 'lib/pdf-trip-sheet.js', 'lib/pdf-ttn.js', 'lib/ttn-text.js', 'lib/xlsx-docs.js',
    ],
    // власний парк, телематика (2c-3)
    '2c': [
        'lib/own-fleet.js',
        'lib/telematics/adapter.js',
        'lib/telematics/agrocontrol-api.js',
        'lib/telematics/agrocontrol-mock.js',
        'lib/telematics/import.js',
        'lib/telematics/parse.js',
        'lib/telematics/summary.js',
        'lib/telematics/xlsx-read.js',
        'views/own-fleet/board.js',
        'views/own-fleet/data.js',
        'views/own-fleet/index.js',
        'views/own-fleet/request-card.js',
        'views/own-fleet/requesters.js',
        'views/own-fleet/telematics-import.js',
        'views/own-fleet/telematics.js',
        'views/own-fleet/units.js',
    ],
    // внутрішні інструменти власника платформи (суперадмінка): лише українською, не перекладаються
    internal: [
        'lib/sa-activity.js',
        'lib/superadmin.js',
        'views/superadmin/activity.js',
        'views/superadmin/index.js',
    ],
};
