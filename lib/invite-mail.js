// Лист-запрошення в команду. Відправляє лише сервер (api/team.js) через Resend.
// Посилання підписане й живе 7 днів; лист однаковий для нового й наявного акаунта.
// Мова листа — мова запрошувача (lang: uk | en | ru; мова без словника — як uk); словник — plain text (lib/i18n/en.js), HTML збирає код, усі параметри екрануються.

import { validEmail, validFrom } from './weekly-report.js';
import { escapeHtml, formatKyivDate, quoteFor, serverT } from './i18n-server.js';

function clean(value, max) {
    return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max || 120);
}

export const INVITE_MAIL_TIMEOUT_MS = 8000;

// Vercel env: RESEND_API_KEY і INVITE_FROM_EMAIL (або REPORT_FROM_EMAIL, як у тижневого звіту).
export function inviteMailProvider(env) {
    const source = env || (typeof process !== 'undefined' ? process.env : {});
    const apiKey = String(source.RESEND_API_KEY || '').trim();
    const from = String(source.INVITE_FROM_EMAIL || source.REPORT_FROM_EMAIL || '').trim();
    if (!apiKey || !validFrom(from)) return null;
    return { apiKey, from };
}

export function buildInviteEmail({ orgName, inviterEmail, url, expiresAt, lang = 'uk' } = {}) {
    const t = (key, def, params) => serverT(lang, key, def, params);
    const company = clean(orgName, 100) || t('srv.mail.invite.company_fallback', 'компанію');
    const inviter = clean(inviterEmail, 160);
    const until = formatKyivDate(lang, expiresAt);
    const link = String(url || '');
    const quote = (value) => quoteFor(lang, value);
    const subject = t('srv.mail.invite.subject', 'Запрошення в {company} — TRIP-CONTROL', { company });
    const who = inviter ? t('srv.mail.invite.who_named', '{inviter} запрошує вас', { inviter }) : t('srv.mail.invite.who_anonymous', 'Вас запрошують');
    const body = (value) => t('srv.mail.invite.body', 'приєднатися до компанії {company} у TRIP-CONTROL як логіст.', { company: value });
    const cta = t('srv.mail.invite.cta', 'Приєднатися');
    const validity = until ? t('srv.mail.invite.valid_until', 'Посилання дійсне до {date}.', { date: until }) : t('srv.mail.invite.valid_days', 'Посилання дійсне 7 днів.');
    const ignore = t('srv.mail.invite.ignore', 'Якщо ви не чекали цього листа, просто проігноруйте його.');
    const text = [
        who + ' ' + body(quote(company)),
        '',
        cta + ': ' + link,
        validity,
        '',
        ignore
    ].join('\n');
    // Виділення <b> і посилання додає код навколо екранованих значень; у словнику HTML немає.
    const MARK = '\u0001';
    const bodyHtml = escapeHtml(body(MARK)).replace(MARK, '<b>' + escapeHtml(quote(company)) + '</b>');
    const html = '<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#0D2A28;max-width:520px">' +
        '<p>' + escapeHtml(who) + ' ' + bodyHtml + '</p>' +
        '<p style="margin:24px 0"><a href="' + escapeHtml(link) + '" style="display:inline-block;padding:12px 22px;border-radius:8px;' +
        'background:#0D2A29;color:#F4EFE5;text-decoration:none;font-weight:600">' + escapeHtml(cta) + '</a></p>' +
        '<p style="color:#5A6B66;font-size:13px">' + escapeHtml(validity) +
        ' ' + escapeHtml(t('srv.mail.invite.button_fallback', 'Якщо кнопка не працює, відкрийте:')) + '<br><a href="' + escapeHtml(link) + '" style="color:#1A6B65;word-break:break-all">' + escapeHtml(link) + '</a></p>' +
        '<p style="color:#5A6B66;font-size:13px">' + escapeHtml(ignore) + '</p></div>';
    return { subject, text, html };
}

// i18n-uk-source:start внутрішні помилки пошти (error.code; користувач їх не бачить: відповідь API будує текст за кодом) і Telegram власнику платформи
export async function sendInviteEmail(to, message, options = {}) {
    const provider = inviteMailProvider(options.env);
    if (!provider || typeof options.fetch !== 'function') {
        const error = new Error('Пошта для запрошень не налаштована.');
        error.code = 'INVITE_MAIL_UNCONFIGURED';
        throw error;
    }
    const address = String(to || '').trim();
    if (!validEmail(address) || /[\r\n]/.test(address)) {
        const error = new Error('Некоректна адреса.');
        error.code = 'INVITE_MAIL_BAD_TO';
        throw error;
    }
    // Resend that hangs must not hold the invite request: after 8 s the owner gets the link.
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), options.timeoutMs || INVITE_MAIL_TIMEOUT_MS) : null;
    let response;
    try {
        response = await options.fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + provider.apiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({
                from: provider.from,
                to: [address],
                subject: clean(message.subject, 180),
                text: String(message.text || ''),
                html: String(message.html || '')
            }),
            signal: controller ? controller.signal : undefined
        });
    } catch {
        const error = new Error(controller && controller.signal.aborted ? 'Пошта не відповіла вчасно.' : 'Пошта недоступна.');
        error.code = controller && controller.signal.aborted ? 'INVITE_MAIL_TIMEOUT' : 'INVITE_MAIL_FAILED';
        throw error;
    } finally {
        if (timer) clearTimeout(timer);
    }
    if (!response.ok) {
        const error = new Error('Пошта не прийняла лист.');
        error.code = 'INVITE_MAIL_FAILED';
        error.status = response.status;
        throw error;
    }
    return true;
}

export function joinedMessage({ email, orgName }) {
    return [
        '👥 Логіст приєднався до компанії',
        'Email: ' + (clean(email, 160) || '—'),
        'Компанія: ' + (clean(orgName, 100) || '—')
    ].join('\n');
}
// i18n-uk-source:end
