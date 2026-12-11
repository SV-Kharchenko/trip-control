import { h } from '../ui.js';
import { isAndroidApp } from '../lib/android-app.js';

// Без тарифу Контроль+ — лише пояснення і посилання на сайт. Оплати в застосунку немає.
// Android TWA (політика Google Play: цифрова оплата лише через Play Billing): повідомлення без кнопки «купити», без посилання на сайт / оплату й без цін.
export function renderPaywall({ context, siteUrl, android = isAndroidApp() }) {
    return h('section', { class: 'page narrow paywall' + (android ? ' paywall-android' : '') },
        h('div', { class: 'card' },
            h('h1', null, android ? 'Цей розділ зараз недоступний' : 'Цей розділ доступний у тарифі Контроль+'),
            h('p', null, android
                ? 'Дані збережені. Щоб користуватися цим розділом, залиште заявку на підключення — ми звʼяжемося з вами.'
                : context && context.org_name
                    ? `Організація «${context.org_name}» зараз без тарифу Контроль+.`
                    : 'Ваш акаунт ще не привʼязано до організації з тарифом Контроль+.'),
            h('ul', { class: 'ticks' },
                h('li', null, 'Клієнти з реквізитами ТОВ / ФОП'),
                h('li', null, 'Історія рейсів і ставок по кожному клієнту'),
                h('li', null, 'Звіт план/факт по логістах, авто, клієнтах і напрямках'),
                h('li', null, 'Доступ менеджера лише на перегляд')),
            android
                ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => window.openLeadForm && window.openLeadForm() }, 'Залишити заявку')
                : h('a', { class: 'btn btn-primary', href: siteUrl + '/', target: '_blank', rel: 'noopener' }, 'Дізнатися більше на trip-control.com')));
}
