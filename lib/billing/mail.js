// Лист-нагадування за 3 дні до кінця оплаченого періоду. Відправка — через Resend
// (deliverReport з lib/weekly-report.js: RESEND_API_KEY + REPORT_FROM_EMAIL, fail closed).
// Мова листа — мова одержувача (lang: uk | en); словник — plain text (lib/i18n/en.js), HTML збирає код, усі параметри екрануються.
import { deliverReport, mailProvider } from '../weekly-report.js';
import { escapeHtml, formatKyivDate, oneLineText, serverPlural, serverT } from '../i18n-server.js';
import { PLANS } from './plans.js';

export function reminderMailConfigured(env) {
    return !!mailProvider(env);
}

function companyName(orgName) {
    return String(orgName || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 100);
}

function plainMask(value) {
    return String(value || '').replace(/[^0-9*Xx•\s-]/g, '').trim().slice(0, 24);
}

// Сума в листах без групування розрядів («2500 грн» / «2500 UAH»): як було.
const amount = (lang, value) => value + (lang === 'en' ? ' UAH' : ' грн'); // i18n-keep: «грн» у листі uk вербатим
const quoted = (lang, value) => (lang === 'en' ? '“' + value + '”' : '«' + value + '»');
// « для «Компанія»» / « for “Company”» — частина речення, що дописується до фрази з ключа {company_part}
function companyPart(lang, company) {
    return company ? serverT(lang, 'srv.mail.common.for_company', ' для {company}', { company: quoted(lang, company) }) : '';
}

function linkButton(url, label) {
    return '<p style="margin:24px 0"><a href="' + escapeHtml(url) + '" style="display:inline-block;padding:12px 22px;border-radius:8px;' +
        'background:#0D2A29;color:#F4EFE5;text-decoration:none;font-weight:600">' + escapeHtml(label) + '</a></p>';
}

function legalLinks(lang, offerUrl, refundUrl) {
    return '<p style="color:#5A6B66;font-size:13px"><a href="' + escapeHtml(offerUrl) + '" style="color:#1A6B65">' + escapeHtml(serverT(lang, 'srv.mail.common.offer', 'Публічна оферта')) + '</a>' +
        (refundUrl ? ' · <a href="' + escapeHtml(refundUrl) + '" style="color:#1A6B65">' + escapeHtml(serverT(lang, 'srv.mail.common.refund', 'Оплата та повернення')) + '</a>' : '') + '</p></div>';
}

const WRAP = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#0D2A28;max-width:520px">';

// autoRenew: { chargeAt, uah, cardMask } — увімкнене автопродовження; тоді лист про майбутнє списання.
export function buildReminderEmail({ paidUntil, baseUrl, orgName, autoRenew, lang = 'uk' } = {}) {
    if (autoRenew) return buildAutoRenewReminderEmail({ baseUrl, orgName, autoRenew, lang });
    const t = (key, def, params) => serverT(lang, key, def, params);
    const date = formatKyivDate(lang, paidUntil);
    const payUrl = baseUrl + '/?billing=pay';
    const offerUrl = baseUrl + '/offer';
    const refundUrl = baseUrl + '/payment-refund';
    const subject = t('srv.mail.reminder.subject', 'Trip Control: доступ діє до {date}', { date });
    const company = oneLineText(orgName, 100);
    const lead = t('srv.mail.reminder.lead', 'Повний доступ до Trip Control{company_part} діє до {date}.', { company_part: companyPart(lang, company), date });
    const prices = t('srv.mail.reminder.prices', 'Продовжити можна на 1 місяць — {month} або на 1 рік — {year}.', { month: amount(lang, PLANS.month.uah), year: amount(lang, PLANS.year.uah) });
    const after = t('srv.mail.reminder.after', 'Після цієї дати компанія перейде в демо-режим; дані збережуться.');
    const cta = t('srv.mail.reminder.cta', 'Продовжити');
    const offer = t('srv.mail.common.offer', 'Публічна оферта');
    const refund = t('srv.mail.common.refund', 'Оплата та повернення');
    const text = [
        lead,
        prices,
        after,
        '',
        cta + ': ' + payUrl,
        '',
        offer + ': ' + offerUrl,
        refund + ': ' + refundUrl
    ].join('\n');
    const html = WRAP +
        '<p>' + escapeHtml(lead) + '</p>' +
        '<p>' + escapeHtml(prices) + '</p>' +
        '<p style="color:#5A6B66">' + escapeHtml(after) + '</p>' +
        '<p style="margin:24px 0"><a href="' + escapeHtml(payUrl) + '" style="display:inline-block;padding:12px 22px;border-radius:8px;' +
        'background:#0D2A29;color:#F4EFE5;text-decoration:none;font-weight:600">' + escapeHtml(cta) + '</a></p>' +
        '<p style="color:#5A6B66;font-size:13px"><a href="' + escapeHtml(offerUrl) + '" style="color:#1A6B65">' + escapeHtml(offer) + '</a> · ' +
        '<a href="' + escapeHtml(refundUrl) + '" style="color:#1A6B65">' + escapeHtml(refund) + '</a></p></div>';
    return { subject, text, html };
}

// «{дата} спишемо {сума} з картки {маска}, скасувати можна тут: {посилання}».
export function buildAutoRenewReminderEmail({ baseUrl, orgName, autoRenew, lang = 'uk' }) {
    const t = (key, def, params) => serverT(lang, key, def, params);
    const date = formatKyivDate(lang, autoRenew.chargeAt);
    const manageUrl = baseUrl + '/?billing=auto-renew';
    const offerUrl = baseUrl + '/offer';
    const refundUrl = baseUrl + '/payment-refund';
    const company = companyName(orgName);
    const mask = plainMask(autoRenew.cardMask);
    const subject = t('srv.mail.autorenew.subject', 'Trip Control: {date} автоматичне продовження', { date });
    const charge = t('srv.mail.autorenew.charge', '{date} спишемо {amount}{card}, скасувати можна тут:', {
        date, amount: amount(lang, autoRenew.uah), card: mask ? t('srv.mail.autorenew.card', ' з картки {mask}', { mask }) : ''
    });
    const lead = charge + ' ' + manageUrl;
    const about = t('srv.mail.autorenew.about', 'Це автопродовження доступу до Trip Control{company_part}. Якщо скасуєте, доступ діятиме до кінця оплаченого періоду.', { company_part: companyPart(lang, company) });
    const offer = t('srv.mail.common.offer', 'Публічна оферта');
    const refund = t('srv.mail.common.refund', 'Оплата та повернення');
    const text = [lead, about, '', offer + ': ' + offerUrl, refund + ': ' + refundUrl].join('\n');
    const html = WRAP +
        '<p>' + escapeHtml(charge) + '</p>' +
        linkButton(manageUrl, t('srv.mail.autorenew.cta', 'Керувати автопродовженням')) +
        '<p style="color:#5A6B66">' + escapeHtml(about) + '</p>' +
        legalLinks(lang, offerUrl, refundUrl);
    return { subject, text, html };
}

// Друге поспіль невдале автосписання: автопродовження вимкнено, оплатити вручну.
export function buildRenewalFailedEmail({ baseUrl, orgName, uah, paidUntil, lang = 'uk' }) {
    const t = (key, def, params) => serverT(lang, key, def, params);
    const payUrl = baseUrl + '/?billing=pay';
    const offerUrl = baseUrl + '/offer';
    const refundUrl = baseUrl + '/payment-refund';
    const company = companyName(orgName);
    const subject = t('srv.mail.renewal_failed.subject', 'Trip Control: автосписання не пройшло, оплатіть вручну');
    const lead = t('srv.mail.renewal_failed.lead', 'Автосписання не пройшло, оплатіть вручну.');
    const details = t('srv.mail.renewal_failed.details', 'Двічі не вдалося списати {amount} за продовження доступу до Trip Control{company_part}, тому автопродовження вимкнено.', { amount: amount(lang, uah), company_part: companyPart(lang, company) }) +
        (paidUntil ? ' ' + t('srv.mail.renewal_failed.valid_until', 'Доступ діє до {date}.', { date: formatKyivDate(lang, paidUntil) }) : '');
    const cta = t('srv.mail.renewal_failed.cta', 'Оплатити');
    const offer = t('srv.mail.common.offer', 'Публічна оферта');
    const refund = t('srv.mail.common.refund', 'Оплата та повернення');
    const text = [lead, details, '', cta + ': ' + payUrl, '', offer + ': ' + offerUrl, refund + ': ' + refundUrl].join('\n');
    const html = WRAP +
        '<p><strong>' + escapeHtml(lead) + '</strong></p>' +
        '<p>' + escapeHtml(details) + '</p>' +
        linkButton(payUrl, cta) +
        legalLinks(lang, offerUrl, refundUrl);
    return { subject, text, html };
}

export async function sendReminderEmail(to, message, options) {
    return deliverReport(Object.assign({ to }, message), options);
}

// Тріал 7 днів: лист на 5-й (залишилось 3 дні) і 7-й (останній день) день. Контроль+ — замість оплати карткою «Замовити договір».
export function buildTrialEmail({ day, daysLeft, baseUrl, orgName, kp, lang = 'uk' } = {}) {
    const t = (key, def, params) => serverT(lang, key, def, params);
    const last = day === 7;
    const company = companyName(orgName);
    const subject = last
        ? t('srv.mail.trial.subject_last', 'Trip Control: сьогодні останній день тріалу')
        : serverPlural(lang, 'srv.mail.trial.subject_days', daysLeft, { one: 'Trip Control: залишилось {n} дні тріалу', few: 'Trip Control: залишилось {n} дні тріалу', many: 'Trip Control: залишилось {n} дні тріалу', other: 'Trip Control: залишилось {n} дні тріалу' });
    const lead = (last
        ? t('srv.mail.trial.lead_last', 'Сьогодні останній день безкоштовного тріалу{company_part}.', { company_part: companyPart(lang, company) })
        : serverPlural(lang, 'srv.mail.trial.lead_days', daysLeft, { one: 'До кінця безкоштовного тріалу залишилось {n} дні{company_part}.', few: 'До кінця безкоштовного тріалу залишилось {n} дні{company_part}.', many: 'До кінця безкоштовного тріалу залишилось {n} дні{company_part}.', other: 'До кінця безкоштовного тріалу залишилось {n} дні{company_part}.' }, { company_part: companyPart(lang, company) }));
    const after = t('srv.mail.trial.after', 'Після закінчення акаунт перейде в режим «лише читання»: дані й експорт CSV залишаться, нові розрахунки, заявки й документи створювати не можна.');
    const action = kp
        ? t('srv.mail.trial.order_contract', 'Замовити договір') + ': ' + baseUrl + '/kontrol-plus#demo'
        : t('srv.mail.trial.pay_prices', 'Оплатити можна на 1 місяць — {month} або на 1 рік — {year}:', { month: amount(lang, PLANS.month.uah), year: amount(lang, PLANS.year.uah) }) + ' ' + baseUrl + '/?billing=pay';
    const url = kp ? baseUrl + '/kontrol-plus#demo' : baseUrl + '/?billing=pay';
    const offerUrl = baseUrl + '/offer';
    const refundUrl = baseUrl + '/payment-refund';
    const offer = t('srv.mail.common.offer', 'Публічна оферта');
    const refund = t('srv.mail.common.refund', 'Оплата та повернення');
    // КП (договір): без цін, оплати карткою й посилання на сторінку оплати та повернення.
    const text = [lead, after, '', action, '', offer + ': ' + offerUrl].concat(kp ? [] : [refund + ': ' + refundUrl]).join(String.fromCharCode(10));
    const html = WRAP +
        '<p><strong>' + escapeHtml(lead) + '</strong></p>' +
        '<p style="color:#5A6B66">' + escapeHtml(after) + '</p>' +
        linkButton(url, kp ? t('srv.mail.trial.order_contract', 'Замовити договір') : t('srv.mail.trial.pay_cta', 'Оплатити')) +
        legalLinks(lang, offerUrl, kp ? null : refundUrl);
    return { subject, text, html };
}
