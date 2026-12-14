import { h } from '../ui.js';
import { isAndroidApp } from '../lib/android-app.js';
import { locale, tr } from '../lib/i18n.js';

// Без тарифу Контроль+ — лише пояснення і посилання на сайт. Оплати в застосунку немає.
// Android TWA (політика Google Play: цифрова оплата лише через Play Billing): повідомлення без кнопки «купити», без посилання на сайт / оплату й без цін.
export function renderPaywall({ context, siteUrl, android = isAndroidApp() }) {
    return h('section', { class: 'page narrow paywall' + (android ? ' paywall-android' : '') },
        h('div', { class: 'card' },
            h('h1', null, android ? tr('kpa.paywall.title_android', 'Цей розділ зараз недоступний') : tr('kpa.paywall.title', 'Цей розділ доступний у тарифі Контроль+')),
            h('p', null, android
                ? tr('kpa.paywall.text_android', 'Дані збережені. Щоб користуватися цим розділом, залиште заявку на підключення — ми звʼяжемося з вами.')
                : context && context.org_name
                    ? tr('kpa.paywall.text_org', 'Організація «{org}» зараз без тарифу Контроль+.', { org: context.org_name })
                    : tr('kpa.paywall.text_no_org', 'Ваш акаунт ще не привʼязано до організації з тарифом Контроль+.')),
            h('ul', { class: 'ticks' },
                h('li', null, tr('kpa.paywall.tick_clients', 'Клієнти з реквізитами ТОВ / ФОП')),
                h('li', null, tr('kpa.paywall.tick_history', 'Історія рейсів і ставок по кожному клієнту')),
                h('li', null, tr('kpa.paywall.tick_report', 'Звіт план/факт по логістах, авто, клієнтах і напрямках')),
                h('li', null, tr('kpa.paywall.tick_manager', 'Доступ менеджера лише на перегляд'))),
            android
                ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => window.openLeadForm && window.openLeadForm() }, tr('kpa.paywall.lead', 'Залишити заявку'))
                : h('a', { class: 'btn btn-primary', href: siteUrl + (locale().startsWith('uk') ? '/' : '/en/'), target: '_blank', rel: 'noopener' }, tr('kpa.paywall.more', 'Дізнатися більше на trip-control.com'))));
}
