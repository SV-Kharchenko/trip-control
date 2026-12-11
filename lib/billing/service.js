// Оплата тарифу організації: plata by mono і WayForPay. Одна функція api/billing/[route].js —
// динамічний маршрут Vercel: /api/billing/<route> → req.query.route, без rewrites; невідомий маршрут — 404.
//
// deps: { store, fetch, env, now }. Секрети не логуємо й не повертаємо в помилках.
import crypto from 'node:crypto';
import { LEGAL_VERSION, isAcceptedLegalVersion } from '../legal.js';
import { HttpError } from '../http-error.js';
import { localizeBody, localizeError, requestLang } from '../i18n-server.js';
import { userIsBlocked, USER_BLOCKED_ERROR } from '../account-block.js';
import { sendTelegram, telegramConfig } from '../signup-notify.js';
import { cronAuthorized } from '../weekly-report.js';
import { formatKyivDate, hasPaidAccess, kyivYmd, addDaysYmd, trialInfo } from './access.js';
import { buildReminderEmail, buildRenewalFailedEmail, buildTrialEmail, reminderMailConfigured, sendReminderEmail } from './mail.js';
import { MONO_CCY, CURRENCY, PROVIDER_LABEL, PROVIDERS, extendPaidUntil, planFor, publicPrices } from './plans.js';
import * as mono from './mono.js';
import * as wfp from './wayforpay.js';
import { requestOrigin } from '../request-origin.js';

export const RATE_LIMIT_PER_HOUR = 10;
export const STATUS_CHECK_MIN_AGE_MS = 10 * 60 * 1000;
export const STATUS_CHECK_MAX_AGE_MS = 48 * 60 * 60 * 1000;
// Друге поспіль невдале автосписання вимикає автопродовження (REMOVE у WayForPay).
export const RENEWAL_MAX_FAILS = 2;
// no_owner / org_missing: REMOVE лише якщо умова тримається щонайменше стільки з першого спостереження кроном.
export const STOP_CHECK_MIN_MS = 20 * 60 * 60 * 1000;
// Рахунок з автопродовженням вважаємо «відкритим» протягом orderLifetime WayForPay (3600 с, purchaseFields):
// далі сторінку оплати вже не завершити, і старий pending не блокує нове ввімкнення.
export const OPEN_AUTO_RENEW_INVOICE_MS = 3600 * 1000;
// Причини зупинки регулярки (regular_remove_reason) — для алертів і дій після підтвердження REMOVE.
export const REMOVE_REASON_LABEL = Object.freeze({
    // i18n-uk-source:start REMOVE_REASON_LABEL: причини для Telegram власнику платформи (внутрішній канал)
    renewal_failed: 'два невдалі автосписання поспіль',
    refund: 'повернення платежу',
    owner: 'скасовано власником',
    admin: 'скасовано адміністратором',
    org_blocked: 'компанію заблоковано',
    no_owner: 'у компанії немає активного власника',
    replaced: 'замінено новим автопродовженням',
    after_off: 'списання після вимкнення автопродовження',
    org_missing: 'компанії немає'
    // i18n-uk-source:end
});
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const OPEN = new Set(['created', 'pending']);

export { HttpError };

export function isUuid(value) {
    return UUID_RE.test(String(value || ''));
}

// Сире тіло: підпис mono рахується по байтах, тож req.body не чіпаємо.
// Ліміт тіла: вебхуки приходять без входу, а підпис перевіряється вже після читання — без обмеження можна було б забити пам'ять.
export const MAX_BODY_BYTES = 256 * 1024;
export async function readRawBody(req) {
    if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
    if (typeof req.rawBody === 'string') return Buffer.from(req.rawBody, 'utf8');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        const part = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += part.length;
        if (size > MAX_BODY_BYTES) throw new HttpError(413, 'BODY_TOO_LARGE', 'Запит завеликий.', { key: 'srv.err.billing.body_too_large' });
        chunks.push(part);
    }
    return Buffer.concat(chunks);
}

function parseJson(raw) {
    try {
        const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw || '');
        return text.trim() ? JSON.parse(text) : {};
    } catch (e) {
        return null;
    }
}

// Тіло WayForPay — JSON, але може прийти з Content-Type form-urlencoded: тоді сирий рядок
// усе одно JSON (іноді як єдиний ключ форми). Парсимо в обох випадках.
export function parseWayforpayBody(raw) {
    const text = (Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw || '')).trim();
    if (!text) return null;
    const direct = parseJson(text);
    if (direct && typeof direct === 'object') return direct;
    try {
        const params = new URLSearchParams(text);
        for (const [key, value] of params) {
            const fromKey = parseJson(key);
            if (fromKey && typeof fromKey === 'object' && !value) return fromKey;
            const fromValue = value ? parseJson(value) : null;
            if (fromValue && typeof fromValue === 'object') return fromValue;
        }
    } catch (e) { /* fall through */ }
    return null;
}

function header(req, name) {
    const headers = req.headers || {};
    const value = headers[name] != null ? headers[name] : headers[name.toLowerCase()];
    return Array.isArray(value) ? value[0] : value;
}

export function providerAvailability(env) {
    const base = !!(String(env.SUPABASE_URL || '').trim() && String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
        && /^https:\/\//.test(String(env.PUBLIC_BASE_URL || '').trim()));
    return {
        mono: base && mono.monoConfigured(env),
        wayforpay: base && wfp.wayforpayConfigured(env)
    };
}

function baseUrl(env, req) {
    const configured = String(env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
    return req ? requestOrigin(req, configured) : configured;
}

// Алерт адміну: компанія, тариф, сума, провайдер, оплачено до. Без email, картки чи id платника —
// перелік зафіксований у політиці конфіденційності. Для повернення: нове «оплачено до» або
// «доступ завершено» (з ручним is_approved у компанії — «оплату скасовано, ручний доступ лишається»);
// часткове / незараховане / з невідомою сумою — з позначкою, що доступ не змінено.
// Автопродовження: 'renewal_failed' (невдале автосписання, спроба N), 'auto_renew_off' (вимкнено, причина);
// renewal — успішне автосписання; afterOff — автосписання прийшло, хоча автопродовження вже вимкнене.
export function paymentAlertText(kind, {
    orgName, plan, provider, amountMinor, paidUntil, partialMinor, notCredited, unknownAmount, manualAccess, now = Date.now(),
    renewal, afterOff, offReason, attempt, disabled, reason, removeFailed, removePending, removeConfirmed,
    orderReference, status, amount, currency
}) {
    const planDef = planFor(plan);
    const clean = (value, max) => String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
    // i18n-uk-source:start внутрішній канал власника платформи (Telegram): лишається українським (docs/i18n.md, «Сервер (PR 1c)»)
    const company = clean(orgName, 100) || '—';
    // Автосписання не зараховане: дані зі сповіщення, щоб знайти й виправити вручну.
    if (kind === 'renewal_unmatched') {
        return (renewal === false ? '❗ Оплату не зараховано: ' : '❗ Автосписання не зараховано: ') + [
            company,
            clean(reason, 120),
            'сума ' + (clean(amount, 20) || '—') + ' ' + (clean(currency, 5) || '—'),
            'статус ' + (clean(status, 30) || '—'),
            'orderReference ' + (clean(orderReference, 120) || '—'),
            'перевірте вручну'
        ].join(' · ');
    }
    const parts = [
        company,
        planDef ? planDef.label : String(plan || ''),
        // Сума цього платежу (автосписання — за ціною першого платежу); без неї — ціна тарифу.
        (amountMinor != null && Number.isFinite(Number(amountMinor)) ? Number(amountMinor) / 100 : (planDef ? planDef.uah : '')) + ' грн',
        PROVIDER_LABEL[provider] || String(provider || '')
    ];
    const removeNote = 'REMOVE не вдався — вимкніть регулярний платіж у кабінеті WayForPay';
    const pendingNote = 'WayForPay не підтвердив REMOVE — повторюємо щодня, автопродовження поки увімкнене';
    if (kind === 'renewal_failed') {
        parts.push('спроба ' + (attempt || 1));
        if (disabled) parts.push('автопродовження вимкнено');
        if (removePending) parts.push(pendingNote);
        if (removeFailed) parts.push(removeNote);
        return '⚠️ Автосписання не пройшло: ' + parts.join(' · ');
    }
    if (kind === 'old_regular_pending') {
        if (reason) parts.push(reason);
        parts.push('WayForPay не підтвердив REMOVE старої регулярки — повторюємо щодня');
        return '⏳ Стару регулярку не знято: ' + parts.join(' · ');
    }
    if (kind === 'auto_renew_pending') {
        if (reason) parts.push(reason);
        parts.push(pendingNote);
        return '⏳ Автопродовження не вимкнено: ' + parts.join(' · ');
    }
    if (kind === 'auto_renew_off') {
        if (reason) parts.push(reason);
        if (removeFailed) parts.push(removeNote);
        if (hasPaidAccess(paidUntil, now)) parts.push('оплачено до ' + formatKyivDate(paidUntil));
        return '🔁 Автопродовження вимкнено: ' + parts.join(' · ');
    }
    if (kind !== 'reversed') {
        if (renewal) parts.push('автосписання');
        if (afterOff) {
            parts.push((offReason || 'автопродовження вже вимкнене') + ' — ' + (removeConfirmed ? 'REMOVE підтверджено'
                : (removePending ? 'WayForPay не підтвердив REMOVE — повторюємо щодня' : removeNote)));
        }
        parts.push('оплачено до ' + (paidUntil ? formatKyivDate(paidUntil) : '—'));
        return '💳 Оплата: ' + parts.join(' · ');
    }
    if (unknownAmount) parts.push('суму повернення не вдалося визначити, доступ не змінено — перевірте вручну');
    else if (partialMinor) parts.push('повернення часткове (' + Math.round(partialMinor) / 100 + ' грн), доступ не змінено');
    else if (notCredited) parts.push('платіж не був зарахований, доступ не змінено');
    if (hasPaidAccess(paidUntil, now)) parts.push('оплачено до ' + formatKyivDate(paidUntil));
    else parts.push(manualAccess ? 'оплату скасовано, ручний доступ лишається' : 'доступ завершено');
    return '↩️ Повернення: ' + parts.join(' · ');
    // i18n-uk-source:end
}

// Сума повернення в копійках. mono: amount − finalAmount (якщо finalAmount є), інакше amount;
// WayForPay: лише refundAmount (amount у сповіщенні — сума платежу). NaN — суми немає.
export function refundMinor(provider, body, payment) {
    const num = (v) => (v == null || v === '' ? NaN : Number(v));
    if (provider === 'mono') {
        const final = num(body.finalAmount);
        return Number.isFinite(final) ? payment.amount_minor - final : num(body.amount);
    }
    const uah = num(body.refundAmount);
    return Number.isFinite(uah) ? Math.round(uah * 100) : NaN;
}

// mono: частковий рефанд приходить як success з finalAmount < amount. Повертає суму повернення або 0.
export function monoPartialRefundMinor(body, payment) {
    const final = body && body.finalAmount != null && body.finalAmount !== '' ? Number(body.finalAmount) : NaN;
    if (!Number.isFinite(final)) return 0;
    const minor = payment.amount_minor - final;
    return minor > 0 && minor < payment.amount_minor ? minor : 0;
}

// Часткове — лише коли сума відома й менша за суму платежу.
export function isPartialRefund(minor, payment) {
    return Number.isFinite(minor) && minor > 0 && minor < payment.amount_minor;
}

export function createBillingService(deps) {
    const store = deps.store;
    const env = deps.env || {};
    const fetchImpl = deps.fetch;
    const now = () => (typeof deps.now === 'function' ? deps.now() : Date.now());
    const monoKeys = deps.monoKeys || mono.createPubKeyCache(fetchImpl, env, { now });

    async function requireMember(req) {
        const auth = String(header(req, 'authorization') || '');
        if (!auth.startsWith('Bearer ')) throw new HttpError(401, 'AUTH_REQUIRED', 'Необхідна авторизація.', { key: 'srv.err.auth.required' }); // srv.err.auth.required
        const user = await store.getUser(auth.slice('Bearer '.length));
        if (!user) throw new HttpError(401, 'BAD_TOKEN', 'Недійсний токен.', { key: 'srv.err.auth.bad_token' }); // srv.err.auth.bad_token
        if (userIsBlocked(user, now())) throw new HttpError(403, USER_BLOCKED_ERROR.code, USER_BLOCKED_ERROR.error, { key: 'srv.err.auth.user_blocked' });
        const profile = await store.getProfile(user.id);
        if (!profile || !profile.org_id) throw new HttpError(403, 'NO_PROFILE', 'Профіль користувача не знайдено.', { key: 'srv.err.auth.no_profile' }); // srv.err.auth.no_profile
        if (profile.member_status !== 'active') throw new HttpError(403, 'MEMBER_DISABLED', 'Доступ до компанії відключено.', { key: 'srv.err.auth.member_disabled' }); // srv.err.auth.member_disabled
        if (!profile.organizations || profile.organizations.status === 'blocked') {
            throw new HttpError(403, 'ORG_BLOCKED', 'Доступ компанії заблоковано.', { key: 'srv.err.auth.org_blocked' }); // srv.err.auth.org_blocked
        }
        return { user, profile };
    }

    async function requireOwner(req) {
        const actor = await requireMember(req);
        if (actor.profile.org_role !== 'owner') throw new HttpError(403, 'OWNER_ONLY', 'Оплату здійснює власник компанії.', { key: 'srv.err.billing.owner_only' });
        if (actor.profile.organizations.status !== 'active') throw new HttpError(403, 'ORG_NOT_ACTIVE', 'Компанія неактивна.', { key: 'srv.err.billing.org_not_active' });
        return actor;
    }

    async function alert(kind, payment, paidUntil, extra = {}) {
        if (!telegramConfig(env) || typeof fetchImpl !== 'function') return;
        try {
            const orgName = payment.org_id ? await store.getOrgName(payment.org_id) : '';
            // Оплачений період скінчився: чи лишається ручний повний доступ у компанії.
            if (kind === 'reversed' && !hasPaidAccess(paidUntil, now()) && typeof store.orgHasManualAccess === 'function') {
                extra = Object.assign({ manualAccess: await store.orgHasManualAccess(payment.org_id) }, extra);
            }
            await sendTelegram(paymentAlertText(kind, Object.assign({
                orgName, plan: payment.plan, provider: payment.provider, amountMinor: payment.amount_minor, paidUntil, now: now()
            }, extra)), { fetch: fetchImpl, env, timeoutMs: 3000 });
        } catch (e) {
            console.warn('payment alert failed:', e && e.code);
        }
    }

    function eventRow(payment, { status, modified, signatureOk, source, payload }) {
        return {
            payment_id: payment.id,
            provider: payment.provider,
            status: status || null,
            provider_modified_at: modified || null,
            signature_ok: signatureOk == null ? null : !!signatureOk,
            source,
            payload: payload || {}
        };
    }

    async function recordEvent(payment, update) {
        try {
            await store.insertEvent(eventRow(payment, update));
        } catch (e) {
            console.warn('payment event insert failed:', e && e.code);
        }
    }

    // Подія, після якої шлемо алерт: alert_key унікальний, тож з паралельних однакових сповіщень алерт шле лише
    // той запит, чия вставка пройшла (true). Дубль (false) однаково лишається в історії — без ключа.
    // Помилка бази — true: краще зайвий алерт, ніж жодного.
    async function recordAlertEvent(row, alertKey) {
        if (typeof store.insertEventOnce !== 'function') {
            await store.insertEvent(row).catch(() => {});
            return true;
        }
        try {
            if (await store.insertEventOnce(Object.assign({}, row, { alert_key: alertKey.slice(0, 300) }))) return true;
            await store.insertEvent(row).catch((e) => console.warn('payment event insert failed:', e && e.code));
            return false;
        } catch (e) {
            console.warn('payment alert event insert failed:', e && e.code);
            return true;
        }
    }

    // ----------------------------------------------------------------------------
    // Автопродовження (WayForPay regular). Галочка й нові регулярки — лише з AUTO_RENEW_ENABLED=1;
    // автосписання, скасування й повернення обробляються завжди, щоб уже ввімкнене не лишилось без контролю.
    // ----------------------------------------------------------------------------

    function autoRenewEnabled() {
        return String(env.AUTO_RENEW_ENABLED || '') === '1';
    }

    function autoRenewAvailable() {
        return autoRenewEnabled() && providerAvailability(env).wayforpay && wfp.regularConfigured(env);
    }

    async function getAutoRenew(orgId) {
        if (typeof store.getAutoRenew !== 'function') return null;
        try {
            return await store.getAutoRenew(orgId);
        } catch (e) {
            console.warn('auto-renew read failed:', e && e.code);
            return null;
        }
    }

    // REMOVE у WayForPay. true — регулярки більше немає: 4100, «вже видалено» (4101 / 4106 / 4107)
    // або STATUS (з 4100) каже, що вона неактивна. Інакше false — WayForPay ще може списати.
    async function removeRegular(orderReference) {
        if (!orderReference || !wfp.regularConfigured(env) || typeof fetchImpl !== 'function') return false;
        try {
            const res = await wfp.regularRequest(fetchImpl, env, 'REMOVE', orderReference);
            const code = Number(res.reasonCode);
            if (code === wfp.REGULAR_OK || wfp.REGULAR_ALREADY_GONE.includes(code)) return true;
            const status = await wfp.regularRequest(fetchImpl, env, 'STATUS', orderReference);
            return Number(status.reasonCode) === wfp.REGULAR_OK && wfp.regularInactive(status.status);
        } catch (e) {
            console.warn('wayforpay regular remove failed:', e && e.code);
            return false;
        }
    }

    // Одержувачі групуються за мовою (user_metadata.lang; Контроль+ і невідомо → uk): один одержувач — один лист його мовою.
    async function groupByLang(emails, plan) {
        const groups = new Map();
        let langs = new Map();
        if (plan !== 'control_plus' && typeof store.emailLangs === 'function') {
            try { langs = await store.emailLangs(emails); } catch (e) { console.warn('billing mail: lang lookup failed', e && e.code); }
        }
        for (const email of emails) {
            const lang = langs.get(String(email).toLowerCase()) || 'uk';
            if (!groups.has(lang)) groups.set(lang, []);
            groups.get(lang).push(email);
        }
        return groups;
    }

    // message — готовий лист або функція (lang) => лист
    async function notifyOwners(orgId, message) {
        if (!reminderMailConfigured(env)) return 0;
        let delivered = 0;
        const org = typeof store.orgStatus === 'function' ? await Promise.resolve(store.orgStatus(orgId)).catch(() => null) : null;
        const groups = await groupByLang(await store.activeOwners(orgId), org && org.plan);
        for (const [lang, emails] of groups) {
            const letter = typeof message === 'function' ? message(lang) : message;
            for (const email of emails) {
                try {
                    await sendReminderEmail(email, letter, { env, fetch: fetchImpl });
                    delivered += 1;
                } catch (e) {
                    console.warn('auto-renew mail failed:', e && e.code);
                }
            }
        }
        return delivered;
    }

    // Тариф і сума регулярки — з її першого платежу: не last_plan (поруч міг бути разовий платіж за інший тариф)
    // і не поточні PLANS (оферта 4.15: ціна вже ввімкненого автопродовження не змінюється). { code, uah, minor } або null.
    async function regularPlan(sub) {
        let first = null;
        if (sub && sub.wfp_regular_order_ref) {
            try {
                first = await store.findPayment('wayforpay', 'provider_order_id', sub.wfp_regular_order_ref);
            } catch (e) {
                first = null;
            }
        }
        const plan = planFor(first ? first.plan : sub && sub.last_plan);
        if (!plan) return null;
        const minor = first && Number.isFinite(Number(first.amount_minor)) ? Number(first.amount_minor) : plan.minor;
        return { code: plan.code, uah: minor / 100, minor };
    }

    // «Платіж» для алерту про регулярку компанії: тариф і сума — з першого платежу регулярки.
    async function regularSubject(sub) {
        const plan = await regularPlan(sub);
        return { org_id: sub.org_id, plan: plan ? plan.code : sub.last_plan, provider: 'wayforpay', amount_minor: plan ? plan.minor : undefined };
    }

    // Підтверджене зняття регулярки: auto_renew=false, 'Removed'. Лист «оплатіть вручну» — лише тут,
    // тобто лише після підтвердження WayForPay.
    async function confirmStopped(orgId, sub, reason, cancelledAt) {
        const patch = { auto_renew: false, regular_status: 'Removed', regular_remove_reason: null, regular_stop_check: null, regular_stop_check_at: null };
        if (cancelledAt) patch.auto_renew_cancelled_at = cancelledAt;
        await store.updateAutoRenew(orgId, patch);
        if (reason === 'renewal_failed') {
            const plan = await regularPlan(sub);
            const failedOrgName = await store.getOrgName(orgId);
            await notifyOwners(orgId, (lang) => buildRenewalFailedEmail({
                baseUrl: baseUrl(env), orgName: failedOrgName,
                uah: plan ? plan.uah : '', paidUntil: sub.paid_until, lang
            }));
        }
    }

    // Зупинити поточну регулярку компанії. REMOVE підтверджено — confirmStopped; ні — regular_status='RemovePending'
    // з причиною, auto_renew лишається true (WayForPay ще може списати), крон повторює REMOVE.
    async function stopRegular(orgId, sub, reason, cancelledAt) {
        if (await removeRegular(sub.wfp_regular_order_ref)) {
            await confirmStopped(orgId, sub, reason, cancelledAt);
            return true;
        }
        await store.updateAutoRenew(orgId, { regular_status: 'RemovePending', regular_remove_reason: reason });
        return false;
    }

    // Регулярка, яка не є (або вже не буде) поточною в org_subscriptions: REMOVE; не підтверджено — рядок у
    // regular_removals, крон повторює REMOVE. { removed } — знято (рядок, якщо був, закрито); { tracked } — записано.
    async function removeOldRegular(orgId, orderRef, reason) {
        if (await removeRegular(orderRef)) {
            if (typeof store.deleteRegularRemoval === 'function') await store.deleteRegularRemoval(orderRef).catch(() => {});
            return { removed: true, tracked: false };
        }
        if (typeof store.addRegularRemoval !== 'function') return { removed: false, tracked: false };
        try {
            await store.addRegularRemoval({ org_id: orgId, order_ref: orderRef, reason });
            return { removed: false, tracked: true };
        } catch (e) {
            console.warn('regular removal insert failed:', e && e.code);
            return { removed: false, tracked: false };
        }
    }

    // Початковий orderReference регулярки, до якої належить платіж (сам перший платіж або автосписання).
    function regularRootOf(payment) {
        if (payment.provider !== 'wayforpay') return null;
        if (payment.kind === 'renewal') {
            const parsed = wfp.parseRegularOrderReference(payment.provider_order_id);
            return parsed ? parsed.parent : null;
        }
        return payment.auto_renew_requested_at ? payment.provider_order_id : null;
    }

    // Після зарахування: перший платіж з галочкою вмикає автопродовження; автосписання скидає fail_count.
    async function afterCredit(payment, update, paidUntil) {
        if (payment.provider !== 'wayforpay' || typeof store.updateAutoRenew !== 'function') return { afterOff: false };
        const cardMask = (update.payload && update.payload.maskedPan) || null;
        try {
            if (payment.kind === 'renewal') {
                const root = regularRootOf(payment);
                const sub = await getAutoRenew(payment.org_id);
                const current = !!(sub && sub.auto_renew && sub.wfp_regular_order_ref === root);
                const pending = current && sub.regular_status === 'RemovePending';
                // Заблокована компанія: списання зараховано (гроші взято), регулярку зупиняємо.
                // Помилка бази — вважаємо не заблокованою (зарахування й облік регулярки йдуть як зазвичай;
                // заблоковану компанію однаково зупинить крон).
                const org = current && !pending ? await store.orgStatus(payment.org_id).catch((e) => {
                    console.warn('auto-renew org status failed:', e && e.code);
                    return null;
                }) : null;
                if (org && org.status === 'blocked') {
                    const removed = await stopRegular(payment.org_id, sub, 'org_blocked');
                    return { afterOff: true, offReason: REMOVE_REASON_LABEL.org_blocked, removeConfirmed: removed, removePending: !removed };
                }
                // Поточна регулярка (або чекала REMOVE лише через невдалі списання — картка знову працює).
                if (current && (!pending || sub.regular_remove_reason === 'renewal_failed')) {
                    const patch = { fail_count: 0, next_charge_at: paidUntil, regular_status: 'Active', regular_remove_reason: null };
                    if (cardMask) patch.card_mask = cardMask;
                    await store.updateAutoRenew(payment.org_id, patch);
                    return { afterOff: false };
                }
                // Автопродовження вимкнене, регулярка не поточна або чекає REMOVE: гроші списані — зараховано,
                // але регулярку знімаємо одразу; результат — в алерт.
                if (current) {
                    // Поточна, але чекає REMOVE (скасування, повернення…): її вже відстежує RemovePending у підписці.
                    const removed = await removeRegular(root);
                    if (removed) {
                        const reason = sub.regular_remove_reason;
                        await confirmStopped(payment.org_id, sub, reason,
                            reason === 'owner' || reason === 'admin' ? new Date(now()).toISOString() : null);
                    }
                    return { afterOff: true, removeConfirmed: removed, removePending: !removed };
                }
                // Не поточна (вимкнена / замінена): не підтверджено — regular_removals, крон повторює.
                const old = await removeOldRegular(payment.org_id, root, 'after_off');
                return { afterOff: true, removeConfirmed: old.removed, removePending: old.tracked };
            }
            if (payment.auto_renew_requested_at) {
                const sub = await getAutoRenew(payment.org_id);
                // Нова регулярка замінює стару (зокрема ту, що чекала REMOVE). Якщо REMOVE старої не підтверджено —
                // вона не губиться: окремий рядок regular_removals, крон повторює REMOVE саме для неї.
                const old = sub && sub.wfp_regular_order_ref && sub.wfp_regular_order_ref !== payment.provider_order_id
                    && (sub.auto_renew || sub.regular_status === 'RemovePending') ? sub.wfp_regular_order_ref : null;
                if (old) {
                    const subject = await regularSubject(Object.assign({ org_id: payment.org_id }, sub));
                    const result = await removeOldRegular(payment.org_id, old,
                        sub.regular_status === 'RemovePending' && sub.regular_remove_reason ? sub.regular_remove_reason : 'replaced');
                    if (!result.removed) {
                        // Записано — крон повторює; навіть записати не вдалося — лише вручну.
                        await alert(result.tracked ? 'old_regular_pending' : 'auto_renew_off', subject, sub.paid_until,
                            { reason: REMOVE_REASON_LABEL.replaced, removeFailed: !result.tracked });
                    }
                }
                await store.updateAutoRenew(payment.org_id, {
                    auto_renew: true,
                    wfp_regular_order_ref: payment.provider_order_id,
                    card_mask: cardMask,
                    next_charge_at: paidUntil,
                    regular_status: 'Active',
                    fail_count: 0,
                    auto_renew_consent_at: payment.auto_renew_requested_at,
                    auto_renew_cancelled_at: null,
                    // Нова регулярка — без «хвостів» попередньої: ні відліку no_owner / org_missing, ні причини зняття.
                    regular_stop_check: null,
                    regular_stop_check_at: null,
                    regular_remove_reason: null
                });
            }
        } catch (e) {
            console.warn('auto-renew update failed:', e && e.code);
        }
        return { afterOff: false };
    }

    // Невдале автосписання: fail_count + 1, алерт; на другому поспіль — REMOVE. Вимкнення й лист власнику —
    // лише після підтвердження WayForPay (інакше RemovePending і повтор кроном).
    async function renewalFailed(payment) {
        try {
            const attempt = await store.recordRenewalFailure(payment.org_id);
            const sub = await getAutoRenew(payment.org_id);
            let disabled = false;
            let removePending = false;
            if (attempt >= RENEWAL_MAX_FAILS && sub && sub.auto_renew && sub.regular_status !== 'RemovePending'
                && sub.wfp_regular_order_ref === regularRootOf(payment)) {
                disabled = await stopRegular(payment.org_id, sub, 'renewal_failed');
                removePending = !disabled;
            }
            await alert('renewal_failed', payment, sub && sub.paid_until, { attempt, disabled, removePending });
        } catch (e) {
            console.warn('renewal failure handling failed:', e && e.code);
        }
    }

    // Повернення першого платежу регулярки або автосписання: REMOVE і вимкнення автопродовження.
    async function stopAutoRenewAfterRefund(payment) {
        const root = regularRootOf(payment);
        if (!root) return;
        try {
            const sub = await getAutoRenew(payment.org_id);
            const current = !!(sub && sub.auto_renew && sub.wfp_regular_order_ref === root);
            if (!current) {
                // Не поточна регулярка (стара чи вже вимкнена): REMOVE, у підписці нічого не змінюємо;
                // не підтверджено — regular_removals (крон повторює).
                const old = await removeOldRegular(payment.org_id, root, 'refund');
                if (!old.removed) {
                    await alert(old.tracked ? 'old_regular_pending' : 'auto_renew_off', payment, sub && sub.paid_until,
                        { reason: REMOVE_REASON_LABEL.refund, removeFailed: !old.tracked });
                }
                return;
            }
            const removed = await stopRegular(payment.org_id, sub, 'refund');
            await alert(removed ? 'auto_renew_off' : 'auto_renew_pending', payment, sub.paid_until, { reason: REMOVE_REASON_LABEL.refund });
        } catch (e) {
            console.warn('auto-renew stop after refund failed:', e && e.code);
        }
    }

    // Автосписання: окремий рядок payments (kind='renewal'), ідемпотентно за повним orderReference.
    // Повертає { payment } або { problem, parent } — тоді рядка немає і потрібна ручна перевірка.
    async function renewalPayment(orderReference) {
        const parsed = wfp.parseRegularOrderReference(orderReference);
        const existing = await store.findPayment('wayforpay', 'provider_order_id', orderReference);
        if (existing) return { payment: existing };
        const parent = await store.findPayment('wayforpay', 'provider_order_id', parsed.parent);
        if (!parent || parent.kind === 'renewal') return { problem: 'немає першого платежу регулярки' }; // i18n-keep: внутрішня причина для Telegram / логу власника
        const plan = planFor(parent.plan);
        if (!plan) return { problem: 'невідомий тариф першого платежу (' + String(parent.plan || '').slice(0, 20) + ')', parent }; // i18n-keep: внутрішня причина для Telegram / логу власника
        try {
            return { payment: await store.insertPayment({
                id: crypto.randomUUID(),
                org_id: parent.org_id,
                created_by: parent.created_by,
                provider: 'wayforpay',
                plan: plan.code,
                // Ціна — з першого платежу (оферта 4.15), не з поточних PLANS; період — parent.plan.
                amount_minor: parent.amount_minor,
                currency: parent.currency || CURRENCY,
                status: 'pending',
                provider_order_id: orderReference,
                kind: 'renewal',
                parent_payment_id: parent.id
            }) };
        } catch (e) {
            // Паралельний дубль сповіщення вже створив рядок.
            if (e && e.code === '23505') return { payment: await store.findPayment('wayforpay', 'provider_order_id', orderReference) };
            throw e;
        }
    }

    // Автосписання не зіставлене / не зараховане: подія з payload (для ручного виправлення) і один алерт адміну
    // на orderReference + статус (повтор того самого сповіщення алерт не дублює).
    async function renewalUnmatched(orderReference, body, problem, parent) {
        const status = body.transactionStatus != null ? String(body.transactionStatus) : null;
        const first = await recordAlertEvent({
            payment_id: null,
            order_reference: orderReference,
            provider: 'wayforpay',
            status,
            provider_modified_at: wfp.wayforpayModified(body),
            signature_ok: true,
            source: 'webhook',
            payload: Object.assign({ orderReference: orderReference.slice(0, 120) }, wfp.wayforpayEventPayload(body))
        }, 'renewal_unmatched:' + orderReference + ':' + (status || ''));
        if (!first) return;
        await alert('renewal_unmatched', { org_id: parent ? parent.org_id : null, plan: parent ? parent.plan : null, provider: 'wayforpay' }, null, {
            reason: problem, orderReference, status, amount: body.amount, currency: body.currency
        });
    }

    // Спільне для вебхуків і status-check: подія, звірка суми, статус з урахуванням порядку,
    // зарахування й алерт лише при фактичній зміні. Повертає { status, paid_until, credited }.
    async function applyUpdate(payment, update) {
        const status = update.mapped;
        const amountOk = update.amountOk !== false;
        // Повернення фіксуємо завжди (сума може бути частковою чи в іншому вигляді) — лише попередження.
        const refund = status === 'reversed' || status === 'refunded';
        // Автосписання з іншою сумою / валютою не зараховуємо — і кажемо адміну (раз на статус), подія з payload лишається.
        // Раніше так сповіщалось лише автосписання: перший платіж із розбіжною сумою тихо ігнорувався, а клієнт лишався без доступу.
        const renewalMismatch = !amountOk && !!status && !refund;
        const firstMismatch = renewalMismatch
            ? await recordAlertEvent(eventRow(payment, update), 'renewal_mismatch:' + payment.id + ':' + (update.status || ''))
            : false;
        if (!renewalMismatch) await recordEvent(payment, update);
        if (!amountOk) console.warn('payment amount/currency mismatch', payment.id, status || '');
        if (firstMismatch) {
            await alert('renewal_unmatched', payment, null, {
                renewal: payment.kind === 'renewal',
                reason: 'сума або валюта не збігаються (очікували ' + payment.amount_minor / 100 + ' ' + (payment.currency || CURRENCY) + ')', // i18n-keep: внутрішня причина для Telegram / логу власника
                orderReference: payment.provider_order_id, status: update.status,
                amount: update.payload && update.payload.amount, currency: update.payload && update.payload.currency
            });
        }
        if (!status || (!amountOk && !refund)) {
            return { status: payment.status, credited: false, ignored: true };
        }
        if (status === 'success') {
            const result = await store.applySuccess(payment.id, update.modified || null);
            if (result && result.credited) {
                const after = await afterCredit(payment, update, result.paid_until);
                await alert('success', payment, result.paid_until, {
                    renewal: payment.kind === 'renewal',
                    afterOff: after.afterOff,
                    removeConfirmed: after.removeConfirmed,
                    offReason: after.offReason,
                    removePending: after.removePending
                });
            }
            // mono: частковий рефанд зарахованого платежу (success, finalAmount < amount) — один алерт, підписка без змін.
            const partialMinor = update.monoPartialMinor || 0;
            if (partialMinor && result && (result.credited || result.already_credited)
                && await store.markPartialRefundAlerted(payment.id)) {
                await alert('reversed', payment, result.paid_until, { partialMinor });
            }
            return { status: result && (result.credited || result.already_credited) ? 'success' : payment.status, credited: !!(result && result.credited), paid_until: result && result.paid_until };
        }
        if (status === 'reversed') {
            // Повне повернення зарахованого платежу скорочує paid_until на його період (один раз, у SQL);
            // часткове, незараховане й з невідомою сумою — лише статус.
            let minor = update.refundMinor;
            let unknownAmount = false;
            if (payment.provider === 'wayforpay' && payment.credited_at && !Number.isFinite(minor)) {
                // Refunded / Voided без refundAmount: беремо суму з CHECK_STATUS; без неї період не ріжемо.
                if (update.source !== 'status_check') minor = await wfpRefundFromStatus(payment);
                unknownAmount = !Number.isFinite(minor);
            }
            const partial = unknownAmount || isPartialRefund(minor, payment);
            const result = await store.applyReversal(payment.id, update.modified || null, partial);
            if (result && result.changed) {
                let paidUntil = result.paid_until;
                if (paidUntil === undefined) {
                    const sub = await store.getSubscription(payment.org_id);
                    paidUntil = sub && sub.paid_until;
                }
                const credited = result.credited !== undefined ? !!result.credited : !!payment.credited_at;
                await alert('reversed', payment, paidUntil, {
                    unknownAmount: unknownAmount && credited,
                    partialMinor: partial && credited && !unknownAmount ? minor : 0,
                    notCredited: !credited
                });
                await stopAutoRenewAfterRefund(payment);
            }
            return { status: (result && result.status) || payment.status, credited: false };
        }
        const result = await store.applyStatus(payment.id, status, update.modified || null);
        // Невдале автосписання рахуємо один раз на списання (повтор того самого сповіщення нічого не змінює).
        if (payment.kind === 'renewal' && status === 'failure' && result && result.changed) await renewalFailed(payment);
        return { status: (result && result.status) || payment.status, credited: false };
    }

    function monoUpdate(body, payment, source, signatureOk) {
        return {
            mapped: mono.monoStatus(body.status),
            status: body.status != null ? String(body.status) : null,
            modified: body.modifiedDate ? new Date(body.modifiedDate).toISOString() : null,
            amountOk: Number(body.amount) === payment.amount_minor && Number(body.ccy) === MONO_CCY,
            refundMinor: refundMinor('mono', body, payment),
            monoPartialMinor: mono.monoStatus(body.status) === 'success' ? monoPartialRefundMinor(body, payment) : 0,
            payload: mono.monoEventPayload(body),
            source,
            signatureOk
        };
    }

    function wfpUpdate(body, payment, source, signatureOk) {
        const amount = Number(body.amount);
        return {
            mapped: wfp.wayforpayStatus(body.transactionStatus),
            status: body.transactionStatus != null ? String(body.transactionStatus) : null,
            modified: wfp.wayforpayModified(body),
            // Порівнюємо числом із сумою цього платежу (для автосписання — сума першого платежу): 250, 250.00 і "250.00" — одна сума.
            amountOk: body.amount !== '' && body.amount != null && Number.isFinite(amount)
                && Math.round(amount * 100) === payment.amount_minor
                && String(body.currency || '') === (payment.currency || CURRENCY),
            refundMinor: refundMinor('wayforpay', body, payment),
            payload: wfp.wayforpayEventPayload(body),
            source,
            signatureOk
        };
    }

    // Сума повернення WayForPay з CHECK_STATUS (підпис перевіряє wfp.checkStatus). NaN — не вдалося.
    async function wfpRefundFromStatus(payment) {
        if (!providerAvailability(env).wayforpay) return NaN;
        try {
            const body = await wfp.checkStatus(fetchImpl, env, payment.provider_order_id);
            if (String(body.orderReference || '') !== payment.provider_order_id) return NaN;
            return refundMinor('wayforpay', body, payment);
        } catch (e) {
            console.warn('wayforpay refund amount check failed', e && e.code);
            return NaN;
        }
    }

    async function checkWithProvider(payment) {
        const available = providerAvailability(env);
        if (payment.provider === 'mono') {
            if (!available.mono || !payment.provider_invoice_id) return null;
            const body = await mono.invoiceStatus(fetchImpl, env, payment.provider_invoice_id);
            if (String(body.invoiceId || payment.provider_invoice_id) !== payment.provider_invoice_id) return null;
            if (body.reference != null && String(body.reference) !== payment.id) return null;
            return applyUpdate(payment, monoUpdate(body, payment, 'status_check', null));
        }
        if (!available.wayforpay) return null;
        const body = await wfp.checkStatus(fetchImpl, env, payment.provider_order_id);
        if (String(body.orderReference || '') !== payment.provider_order_id) return null;
        return applyUpdate(payment, wfpUpdate(body, payment, 'status_check', true));
    }

    // ----------------------------------------------------------------------------
    // Routes
    // ----------------------------------------------------------------------------

    async function createInvoice(req) {
        if (String(env.PAYMENTS_ENABLED || '') !== '1') {
            throw new HttpError(503, 'PAYMENTS_DISABLED', 'Оплата тимчасово недоступна.', { key: 'srv.err.billing.payments_disabled' });
        }
        const raw = await readRawBody(req);
        const body = parseJson(raw);
        if (!body || typeof body !== 'object') throw new HttpError(400, 'BAD_JSON', 'Некоректний запит.', { key: 'srv.err.billing.bad_json' }); // srv.err.lead.bad_request
        const { user, profile } = await requireOwner(req);
        // Контроль+ — лише за договором і рахунком: рядок payments не створюємо.
        if (isContractOrg(profile)) {
            throw new HttpError(403, 'CONTRACT_ONLY', 'Контроль+ оплачується за договором і рахунком, без оплати карткою.', { key: 'srv.err.billing.contract_only' });
        }

        const plan = planFor(String(body.plan || ''));
        if (!plan) throw new HttpError(400, 'BAD_PLAN', 'Оберіть тариф: 1 місяць або 1 рік.', { key: 'srv.err.billing.bad_plan' });
        const provider = String(body.provider || '');
        if (!PROVIDERS.includes(provider)) throw new HttpError(400, 'BAD_PROVIDER', 'Оберіть спосіб оплати.', { key: 'srv.err.billing.bad_provider' });
        // На перехідний період приймаємо всі редакції зі списку (як record_signup_consent): вкладка, відкрита до деплою,
        // шле попередню чинну 2026-10-20 (2026-10-18 теж лишається прийнятною). У згоді записуємо саме ту редакцію, яку бачив клієнт.
        const legalVersion = String(body.legal_version || '');
        if (body.consent !== true || !isAcceptedLegalVersion(legalVersion)) {
            throw new HttpError(400, 'CONSENT_REQUIRED', 'Потрібна згода з Публічною офертою та Політикою конфіденційності.', { key: 'srv.err.billing.consent_required' });
        }
        if (!providerAvailability(env)[provider]) {
            throw new HttpError(503, 'PROVIDER_UNAVAILABLE', 'Цей спосіб оплати зараз недоступний.', { key: 'srv.err.billing.provider_unavailable' });
        }
        // Автопродовження — лише окрема галочка (auto_renew: true) і лише WayForPay. Сума й період — з плану.
        const wantsAutoRenew = body.auto_renew === true;
        if (wantsAutoRenew && (provider !== 'wayforpay' || !autoRenewAvailable())) {
            throw new HttpError(400, 'AUTO_RENEW_UNAVAILABLE', 'Автопродовження зараз недоступне. Зніміть галочку або спробуйте пізніше.', { key: 'srv.err.billing.auto_renew_unavailable' });
        }
        // Автопродовження описане лише в чинній редакції (оферта 4.9–4.16): стара вкладка — оновити сторінку.
        if (wantsAutoRenew && legalVersion !== LEGAL_VERSION) {
            throw new HttpError(400, 'CONSENT_REQUIRED', 'Умови оновилися. Оновіть сторінку, щоб погодитися з чинною редакцією оферти.', { key: 'srv.err.billing.consent_outdated' });
        }

        const orgId = profile.org_id;
        let regular = null;
        let autoRenewConsentAt = null;
        if (wantsAutoRenew) {
            const current = await getAutoRenew(orgId);
            // Регулярка, що чекає REMOVE (скасування / невдалі списання), не заважає ввімкнути нову: стара піде в regular_removals.
            if (current && current.auto_renew && current.regular_status !== 'RemovePending') {
                throw new HttpError(409, 'AUTO_RENEW_ACTIVE', 'Автопродовження вже увімкнено. Скасувати його можна в кабінеті.', { key: 'srv.err.billing.auto_renew_active' });
            }
            // Ще один незакритий рахунок з автопродовженням — дві регулярки на компанію. Спершу питаємо провайдера
            // (сторінку могли закрити або оплата вже завершилась), відмовляємо лише якщо рахунок справді відкритий.
            const openSince = new Date(now() - OPEN_AUTO_RENEW_INVOICE_MS).toISOString();
            for (const open of await store.openAutoRenewPayments(orgId, openSince)) {
                try {
                    await checkWithProvider(open);
                } catch (e) {
                    console.warn('open auto-renew invoice check failed:', e && (e.code || e.status));
                }
                const fresh = await store.getPayment(open.id);
                if (fresh && OPEN.has(fresh.status)) {
                    throw new HttpError(409, 'AUTO_RENEW_INVOICE_OPEN',
                        'У вас уже є незавершена оплата з автопродовженням. Завершіть її або спробуйте за годину; оплатити без автопродовження можна вже зараз.', { key: 'srv.err.billing.auto_renew_invoice_open' });
                }
            }
            // dateNext — нове «оплачено до» після цієї оплати.
            const sub = await store.getSubscription(orgId);
            regular = wfp.regularFields({ plan, dateNext: extendPaidUntil(sub && sub.paid_until, plan.code, now()).to.getTime() });
            autoRenewConsentAt = new Date(now()).toISOString();
        }
        const since = new Date(now() - 60 * 60 * 1000).toISOString();
        if (await store.countPaymentsSince(orgId, since) >= RATE_LIMIT_PER_HOUR) {
            throw new HttpError(429, 'RATE_LIMIT', 'Забагато спроб оплати за годину. Спробуйте пізніше.', { key: 'srv.err.billing.rate_limit' });
        }

        // Сума — лише з плану. Поля price/amount від клієнта ігноруємо.
        const id = crypto.randomUUID();
        const row = {
            id,
            org_id: orgId,
            created_by: user.id,
            provider,
            plan: plan.code,
            amount_minor: plan.minor,
            currency: CURRENCY,
            status: 'created',
            provider_order_id: provider === 'wayforpay' ? 'tc-' + id : id
        };
        // Позначка «з автопродовженням» — одразу при створенні: паралельний запит уже бачить відкритий рахунок.
        if (regular) row.auto_renew_requested_at = autoRenewConsentAt;
        const payment = await store.insertPayment(row);

        try {
            await store.insertConsent({
                user_id: user.id,
                org_id: orgId,
                kind: 'payment',
                offer_version: legalVersion,
                privacy_version: legalVersion,
                payment_id: payment.id
            });
            // Окрема згода на автопродовження (оферта 4.9–4.16) — до переходу на сторінку оплати.
            if (regular) {
                await store.insertConsent({
                    user_id: user.id,
                    org_id: orgId,
                    kind: 'auto_renew',
                    offer_version: legalVersion,
                    privacy_version: legalVersion,
                    payment_id: payment.id
                });
            }
        } catch (e) {
            await store.updatePayment(payment.id, { status: 'failure' }).catch(() => {});
            console.warn('payment consent insert failed:', e && e.code);
            throw new HttpError(500, 'CONSENT_NOT_SAVED', 'Не вдалося зберегти згоду. Спробуйте ще раз.', { key: 'srv.err.billing.consent_not_saved' });
        }

        const ownerEmail = String(profile.email || user.email || '').trim();
        try {
            if (provider === 'mono') {
                const invoice = await mono.createInvoice(fetchImpl, env, mono.invoiceBody({
                    payment, plan, ownerEmail, baseUrl: baseUrl(env), returnBase: baseUrl(env, req)
                }));
                await store.updatePayment(payment.id, { provider_invoice_id: invoice.invoiceId, status: 'pending' });
                return { payment_id: payment.id, url: invoice.url };
            }
            const fields = wfp.purchaseFields({ payment, plan, ownerEmail, baseUrl: baseUrl(env), returnBase: baseUrl(env, req), env, now: now(), regular });
            const created = await wfp.createPaymentUrl(fetchImpl, env, fields);
            if (!regular) {
                await store.updatePayment(payment.id, { status: 'pending' });
                return { payment_id: payment.id, url: created.url };
            }
            // Регулярка створюється лише через behavior=offline; у CREATE_INVOICE — звичайна разова оплата.
            const autoRenew = created.method === 'offline';
            await store.updatePayment(payment.id, autoRenew
                ? { status: 'pending' }
                : { status: 'pending', auto_renew_requested_at: null });
            return { payment_id: payment.id, url: created.url, auto_renew: autoRenew };
        } catch (e) {
            await store.updatePayment(payment.id, { status: 'failure' }).catch(() => {});
            console.warn('invoice create failed:', provider, e && (e.code || e.status));
            throw new HttpError(502, 'PROVIDER_FAILED', 'Не вдалося створити рахунок. Спробуйте ще раз або оберіть інший спосіб оплати.', { key: 'srv.err.billing.provider_failed' });
        }
    }

    async function monoWebhook(req) {
        const raw = await readRawBody(req);
        const ok = await monoKeys.verify(raw, header(req, 'x-sign'));
        if (!ok) throw new HttpError(401, 'BAD_SIGNATURE', 'Invalid signature');
        const body = parseJson(raw);
        if (!body || !body.invoiceId) return { ok: true };
        let payment = await store.findPayment('mono', 'provider_invoice_id', String(body.invoiceId));
        if (!payment && isUuid(body.reference)) {
            // invoiceId ще не записали (рахунок створено, але відповідь mono до нас не дійшла):
            // шукаємо за reference = id платежу без provider_invoice_id і дописуємо invoiceId.
            const byReference = await store.getPayment(String(body.reference));
            if (byReference && byReference.provider === 'mono' && !byReference.provider_invoice_id) {
                await store.updatePayment(byReference.id, { provider_invoice_id: String(body.invoiceId) });
                payment = Object.assign({}, byReference, { provider_invoice_id: String(body.invoiceId) });
            }
        }
        if (!payment || (body.reference != null && String(body.reference) !== payment.id)) {
            console.warn('mono webhook: unknown invoice');
            return { ok: true };
        }
        await applyUpdate(payment, monoUpdate(body, payment, 'webhook', true));
        return { ok: true };
    }

    async function wayforpayWebhook(req) {
        const raw = await readRawBody(req);
        const body = parseWayforpayBody(raw);
        if (!wfp.wayforpayConfigured(env) || !body || !wfp.verifyNotification(body, env)) {
            throw new HttpError(401, 'BAD_SIGNATURE', 'Invalid signature');
        }
        const orderReference = String(body.orderReference || '');
        // <початковий orderReference>_WFPREG-<цифри> — автосписання: свій рядок payments, зарахування тим самим кодом.
        // Помилка бази тут — 500 (як і для звичайного платежу): WayForPay повторить, рядок автосписання не загубиться.
        let payment = null;
        if (wfp.parseRegularOrderReference(orderReference)) {
            const found = await renewalPayment(orderReference);
            if (found.problem) await renewalUnmatched(orderReference, body, found.problem, found.parent);
            payment = found.payment || null;
        } else {
            payment = await store.findPayment('wayforpay', 'provider_order_id', orderReference);
        }
        if (payment) {
            try {
                await applyUpdate(payment, wfpUpdate(body, payment, 'webhook', true));
            } catch (e) {
                // Відповідь accept однаково потрібна; статус дотягне status-check / крон.
                console.warn('wayforpay webhook apply failed:', e && e.code);
            }
        } else {
            console.warn('wayforpay webhook: unknown order');
        }
        return wfp.acceptResponse(orderReference, now(), env.WAYFORPAY_SECRET_KEY);
    }

    async function status(req, query) {
        const { profile } = await requireOwner(req);
        const pid = String(query.pid || '');
        if (!isUuid(pid)) throw new HttpError(400, 'BAD_PID', 'Некоректний платіж.', { key: 'srv.err.billing.bad_pid' });
        let payment = await store.getPayment(pid);
        if (!payment || payment.org_id !== profile.org_id) throw new HttpError(404, 'NOT_FOUND', 'Платіж не знайдено.', { key: 'srv.err.billing.not_found' });
        if (OPEN.has(payment.status)) {
            try {
                await checkWithProvider(payment);
            } catch (e) {
                console.warn('status check failed:', payment.provider, e && (e.code || e.status));
            }
            payment = await store.getPayment(pid);
        }
        const sub = await store.getSubscription(profile.org_id);
        return { status: payment.status, paid_until: sub ? sub.paid_until : null };
    }

    const isContractOrg = (profile) => !!(profile.organizations && profile.organizations.plan === 'control_plus');

    async function orgContract(orgId) {
        return typeof store.getOrgContract === 'function' ? store.getOrgContract(orgId) : null;
    }

    // Тріал для банера й модалки: trial_ends_at, чи активний, скільки днів (з сьогоднішнім), чи «лише читання».
    function trialSummary(sub, manualAccess, at) {
        const trial = trialInfo(sub && sub.trial_ends_at, at);
        const paid = hasPaidAccess(sub && sub.paid_until, at);
        return {
            trial_ends_at: trial.has ? sub.trial_ends_at : null,
            trial_active: trial.active && !paid,
            trial_days_left: trial.active ? trial.daysLeft : 0,
            read_only: trial.expired && !paid && !manualAccess
        };
    }

    async function summary(req) {
        const { profile } = await requireMember(req);
        const sub = await store.getSubscription(profile.org_id);
        const owner = profile.org_role === 'owner';
        const available = providerAvailability(env);
        const contractOnly = isContractOrg(profile);
        const contract = contractOnly ? await orgContract(profile.org_id) : null;
        const manualAccess = contract === null ? !!profile.is_approved : contract;
        // Контроль+: оплати карткою немає — ні провайдерів, ні цін, ні пункту «Тариф і оплата».
        const enabled = !contractOnly && String(env.PAYMENTS_ENABLED || '') === '1';
        const paidUntil = sub ? sub.paid_until : null;
        const out = {
            paid_until: paidUntil,
            paid: hasPaidAccess(paidUntil, now()),
            ...trialSummary(sub, manualAccess, now()),
            manual_full_access: manualAccess,
            ...(contractOnly ? { contract_only: true } : {}),
            can_pay: !contractOnly && owner && profile.organizations.status === 'active',
            payments_enabled: enabled,
            providers: enabled ? PROVIDERS.filter((p) => available[p]) : [],
            prices: contractOnly ? [] : publicPrices(),
            legal_version: LEGAL_VERSION,
            payments: owner ? (await store.listPayments(profile.org_id, 20)).map((p) => ({
                id: p.id,
                provider: p.provider,
                plan: p.plan,
                amount_uah: p.amount_minor / 100,
                status: p.status,
                created_at: p.created_at,
                period_to: p.period_to || null,
                ...(p.kind === 'renewal' ? { kind: 'renewal' } : {})
            })) : []
        };
        // Галочка — лише з AUTO_RENEW_ENABLED=1; стан увімкненого автопродовження власник бачить завжди.
        if (autoRenewEnabled()) out.auto_renew_available = owner && enabled && profile.organizations.status === 'active' && autoRenewAvailable();
        const ar = owner ? await getAutoRenew(profile.org_id) : null;
        if (ar && ar.auto_renew) {
            const plan = await regularPlan(ar);
            out.auto_renew = {
                enabled: true,
                next_charge_at: ar.next_charge_at || paidUntil,
                card_mask: ar.card_mask || null,
                plan: plan ? plan.code : null,
                amount_uah: plan ? plan.uah : null,
                // Скасування чекає підтвердження WayForPay (RemovePending): списання ще можливе.
                removing: ar.regular_status === 'RemovePending'
            };
        }
        return out;
    }

    // Скасування власником: REMOVE у WayForPay, потім auto_renew=false. Доступ — до paid_until.
    async function cancelAutoRenew(req) {
        // Не requireOwner: власник неактивної компанії теж має змогу зупинити списання.
        const { profile } = await requireMember(req);
        if (profile.org_role !== 'owner') throw new HttpError(403, 'OWNER_ONLY', 'Автопродовженням керує власник компанії.', { key: 'srv.err.billing.auto_renew_owner_only' });
        const result = await stopAutoRenewForOrg(profile.org_id, 'owner');
        if (result.pending) {
            // Не знімаємо галочку в себе, поки WayForPay може списати: інакше скасування лише на екрані.
            throw new HttpError(502, 'AUTO_RENEW_CANCEL_FAILED',
                'WayForPay поки не підтвердив скасування. Ми повторюватимемо спробу щодня; можна також спробувати ще раз за кілька хвилин.', { key: 'srv.err.billing.auto_renew_cancel_failed' });
        }
        return { auto_renew: false, paid_until: result.paid_until };
    }

    // Зупинка автопродовження компанії: власник, адміністратор (скасування листом), блокування компанії.
    // { removed } — WayForPay підтвердив; { pending } — RemovePending, крон повторить; { none } — вимикати нічого.
    async function stopAutoRenewForOrg(orgId, reason) {
        const sub = await getAutoRenew(orgId);
        if (!sub || !sub.auto_renew) return { none: true, paid_until: sub ? sub.paid_until : null };
        const cancelledAt = reason === 'owner' || reason === 'admin' ? new Date(now()).toISOString() : null;
        const removed = await stopRegular(orgId, sub, reason, cancelledAt);
        await alert(removed ? 'auto_renew_off' : 'auto_renew_pending',
            await regularSubject(Object.assign({ org_id: orgId }, sub)), sub.paid_until,
            { reason: REMOVE_REASON_LABEL[reason] || reason });
        return removed ? { removed: true, paid_until: sub.paid_until } : { pending: true, paid_until: sub.paid_until };
    }

    // Один алерт за прогін крону: скільки запитів regularApi не вдалися і які компанії без посилання на регулярку.
    async function cronAutoRenewAlert(failed, missingOrgIds) {
        if (!telegramConfig(env) || typeof fetchImpl !== 'function') return;
        try {
            const parts = [];
            // i18n-uk-source:start внутрішній канал власника платформи (Telegram): лишається українським (docs/i18n.md, «Сервер (PR 1c)»)
            if (failed) parts.push('не вдалося перевірити (regularApi без 4100 або помилка бази): ' + failed);
            if (missingOrgIds.length) {
                const names = [];
                for (const orgId of missingOrgIds.slice(0, 10)) {
                    names.push(String(await store.getOrgName(orgId) || '—').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 60) || '—');
                }
                parts.push('без посилання на регулярку: ' + missingOrgIds.length + ' (' + names.join(', ') + (missingOrgIds.length > 10 ? ', …' : '') + ')');
            }
            parts.push('перевірте вручну');
            await sendTelegram('⚠️ Звірка автопродовження: ' + parts.join(' · '), { fetch: fetchImpl, env, timeoutMs: 3000 });
            // i18n-uk-source:end
        } catch (e) {
            console.warn('auto-renew cron alert failed:', e && e.code);
        }
    }

    async function cron(req) {
        if (!cronAuthorized(header(req, 'authorization'), env.CRON_SECRET)) {
            throw new HttpError(401, 'CRON_UNAUTHORIZED', 'Unauthorized');
        }
        const result = { reminders: { sent: 0, skipped: 0, failed: 0, mail: 'ok' }, reconciled: 0, reconcile_failed: 0 };

        // a) Нагадування: paid_until за Києвом припадає на сьогодні + 3 дні.
        const target = addDaysYmd(kyivYmd(now()), 3);
        const from = new Date(now() + 1 * 24 * 60 * 60 * 1000).toISOString();
        const to = new Date(now() + 5 * 24 * 60 * 60 * 1000).toISOString();
        const due = (await store.subscriptionsEndingBetween(from, to))
            .filter((s) => s.paid_until && kyivYmd(s.paid_until) === target)
            .filter((s) => !s.reminder_sent_for || Date.parse(s.reminder_sent_for) !== Date.parse(s.paid_until));
        if (due.length && !reminderMailConfigured(env)) {
            // Fail closed: без RESEND_API_KEY / REPORT_FROM_EMAIL нічого не шлемо й не позначаємо.
            console.warn('billing cron: reminder mail is not configured');
            result.reminders.mail = 'unconfigured';
            result.reminders.skipped = due.length;
        } else {
            for (const sub of due) {
                let org = null;
                try {
                    org = await store.orgStatus(sub.org_id);
                } catch (e) {
                    // Не знаємо стану компанії — не шлемо й не позначаємо; наступний прогін спробує знову.
                    console.warn('billing cron: org status failed', e && e.code);
                    result.reminders.failed += 1;
                    continue;
                }
                if (!org || org.status === 'blocked') { result.reminders.skipped += 1; continue; }
                const owners = await store.activeOwners(sub.org_id);
                // Увімкнене автопродовження — лист про майбутнє списання (дата, сума, маска, де скасувати).
                const ar = await getAutoRenew(sub.org_id);
                // Контроль+ без автопродовження: «оплатіть карткою» не шлемо — цієї оплати для них немає.
                if (org.plan === 'control_plus' && !(ar && ar.auto_renew)) { result.reminders.skipped += 1; continue; }
                const arPlan = ar && ar.auto_renew ? await regularPlan(ar) : null;
                let delivered = 0;
                for (const [lang, emails] of await groupByLang(owners, org.plan)) {
                    const message = buildReminderEmail({
                        paidUntil: sub.paid_until,
                        baseUrl: baseUrl(env),
                        orgName: org.name,
                        autoRenew: arPlan ? { chargeAt: ar.next_charge_at || sub.paid_until, uah: arPlan.uah, cardMask: ar.card_mask } : null,
                        lang
                    });
                    for (const email of emails) {
                        try {
                            await sendReminderEmail(email, message, { env, fetch: fetchImpl });
                            delivered += 1;
                        } catch (e) {
                            console.warn('billing cron: reminder failed', e && e.code);
                        }
                    }
                }
                if (delivered) {
                    await store.markReminderSent(sub.org_id, sub.paid_until);
                    result.reminders.sent += 1;
                } else {
                    result.reminders.failed += 1;
                }
            }
        }

        // b) Звірка: відкриті платежі віком від 10 хв до 48 год.
        const open = await store.openPaymentsBetween(
            new Date(now() - STATUS_CHECK_MAX_AGE_MS).toISOString(),
            new Date(now() - STATUS_CHECK_MIN_AGE_MS).toISOString()
        );
        for (const payment of open) {
            try {
                if (await checkWithProvider(payment)) result.reconciled += 1;
            } catch (e) {
                result.reconcile_failed += 1;
                console.warn('billing cron: status check failed', payment.provider, e && (e.code || e.status));
            }
        }

        // c) Звірка автопродовження: RemovePending — повторюємо REMOVE (вимикаємо лише після підтвердження);
        //    інакше STATUS — регулярка у WayForPay неактивна → вимикаємо в себе і пишемо адміну.
        //    STATUS вважаємо відповіддю лише з reasonCode 4100; next_charge_at і card_mask синхронізуємо з WayForPay.
        //    Помилки й рядки без посилання на регулярку — один алерт адміну за прогін.
        if (wfp.regularConfigured(env) && typeof store.autoRenewSubscriptions === 'function') {
            result.auto_renew = { checked: 0, disabled: 0, failed: 0, missing_ref: 0, deferred: 0 };
            const missing = [];
            for (const sub of await store.autoRenewSubscriptions()) {
                try {
                    if (!sub.wfp_regular_order_ref) {
                        result.auto_renew.missing_ref += 1;
                        missing.push(sub.org_id);
                        continue;
                    }
                    if (sub.regular_status === 'RemovePending') {
                        const reason = sub.regular_remove_reason || 'admin';
                        if (!(await removeRegular(sub.wfp_regular_order_ref))) {
                            result.auto_renew.failed += 1;
                            continue;
                        }
                        await confirmStopped(sub.org_id, sub, reason,
                            reason === 'owner' || reason === 'admin' ? new Date(now()).toISOString() : null);
                        result.auto_renew.disabled += 1;
                        await alert('auto_renew_off', await regularSubject(sub),
                            sub.paid_until, { reason: (REMOVE_REASON_LABEL[reason] || reason) + ' · REMOVE підтверджено' }); // i18n-keep: внутрішня причина для Telegram / логу власника
                        continue;
                    }
                    // Компанії немає, вона заблокована або в ній не лишилось активного власника (видалений акаунт):
                    // регулярку зупиняємо — не списуємо за доступ, яким ніхто не може скористатися / керувати.
                    // Помилка запиту (orgStatus кидає) — у catch нижче: рядок пропущено, failed + алерт, без REMOVE.
                    const org = await store.orgStatus(sub.org_id);
                    const stopReason = !org ? 'org_missing' : (org.status === 'blocked' ? 'org_blocked'
                        : ((await store.countActiveOwners(sub.org_id)) > 0 ? null : 'no_owner'));
                    // no_owner / org_missing — незворотний REMOVE лише якщо та сама умова тримається з першого
                    // спостереження щонайменше STOP_CHECK_MIN_MS (рахуємо час, а не запуски крону).
                    if (stopReason === 'no_owner' || stopReason === 'org_missing') {
                        const since = sub.regular_stop_check === stopReason ? Date.parse(sub.regular_stop_check_at || '') : NaN;
                        if (!Number.isFinite(since)) {
                            await store.updateAutoRenew(sub.org_id, {
                                regular_stop_check: stopReason,
                                regular_stop_check_at: new Date(now()).toISOString()
                            });
                            result.auto_renew.deferred += 1;
                            continue;
                        }
                        if (now() - since < STOP_CHECK_MIN_MS) {
                            result.auto_renew.deferred += 1;
                            continue;
                        }
                    }
                    if (!stopReason && (sub.regular_stop_check || sub.regular_stop_check_at)) {
                        await store.updateAutoRenew(sub.org_id, { regular_stop_check: null, regular_stop_check_at: null });
                    }
                    if (stopReason) {
                        const stopped = await stopAutoRenewForOrg(sub.org_id, stopReason);
                        if (stopped.removed) result.auto_renew.disabled += 1;
                        else result.auto_renew.failed += 1;
                        continue;
                    }
                    const remote = await wfp.regularRequest(fetchImpl, env, 'STATUS', sub.wfp_regular_order_ref);
                    if (Number(remote.reasonCode) !== wfp.REGULAR_OK || !remote.status) {
                        result.auto_renew.failed += 1;
                        continue;
                    }
                    result.auto_renew.checked += 1;
                    if (!wfp.regularInactive(remote.status)) {
                        const patch = {};
                        const next = wfp.parseRegularDate(remote.nextPaymentDate);
                        if (next && (!sub.next_charge_at || Date.parse(sub.next_charge_at) !== Date.parse(next))) patch.next_charge_at = next;
                        const card = remote.card != null ? String(remote.card).replace(/[^0-9*Xx•\s-]/g, '').trim().slice(0, 32) : '';
                        if (card && card !== sub.card_mask) patch.card_mask = card;
                        if (Object.keys(patch).length) await store.updateAutoRenew(sub.org_id, patch);
                        continue;
                    }
                    const regularStatus = String(remote.status);
                    await store.updateAutoRenew(sub.org_id, { auto_renew: false, regular_status: regularStatus });
                    result.auto_renew.disabled += 1;
                    await alert('auto_renew_off', await regularSubject(sub), sub.paid_until, {
                        reason: 'у WayForPay регулярний платіж неактивний (' + regularStatus + ')' // i18n-keep: внутрішня причина для Telegram / логу власника
                    });
                } catch (e) {
                    result.auto_renew.failed += 1;
                    console.warn('billing cron: regular status failed', e && e.code);
                }
            }
            if (result.auto_renew.failed || missing.length) await cronAutoRenewAlert(result.auto_renew.failed, missing);

            // d) Старі регулярки (regular_removals): повторюємо REMOVE кожної; рядок видаляємо лише після
            //    підтвердження (4100 / 4101 / 4106 / 4107 або неактивний STATUS). Поки щось лишилось — один алерт.
            if (typeof store.listRegularRemovals === 'function') {
                result.regular_removals = { removed: 0, left: 0 };
                const left = [];
                for (const row of await store.listRegularRemovals()) {
                    try {
                        if (await removeRegular(row.order_ref)) {
                            await store.deleteRegularRemoval(row.order_ref);
                            result.regular_removals.removed += 1;
                            continue;
                        }
                        await store.markRegularRemovalTried(row.id, (Number(row.tries) || 0) + 1);
                    } catch (e) {
                        console.warn('billing cron: regular removal failed', e && e.code);
                    }
                    left.push(row);
                }
                result.regular_removals.left = left.length;
                if (left.length) await cronRegularRemovalsAlert(left);
            }
        }
        // Тріал 7 днів: внутрішнє сповіщення і лист на 5-й (залишилось 3 дні) та 7-й (останній) день. Позначка в БД проти дублів.
        if (typeof store.trialSubscriptionsActive === 'function') {
            result.trial = { sent: 0, skipped: 0, failed: 0 };
            try {
                for (const sub of await store.trialSubscriptionsActive(new Date(now()).toISOString())) {
                    if (hasPaidAccess(sub.paid_until, now())) continue;
                    const info = trialInfo(sub.trial_ends_at, now());
                    const day = info.daysLeft <= 1 ? 7 : (info.daysLeft <= 3 ? 5 : 0);
                    if (!day || (day === 5 ? sub.trial_notified_d5 : sub.trial_notified_d7)) continue;
                    if (!reminderMailConfigured(env)) { result.trial.skipped += 1; result.trial.mail = 'unconfigured'; continue; }
                    const org = await store.orgStatus(sub.org_id);
                    if (!org || org.status === 'blocked') { result.trial.skipped += 1; continue; }
                    // Договір уже ввімкнено — «замовте договір» не шлемо.
                    if (org.plan === 'control_plus' && (await orgContract(sub.org_id)) === true) { result.trial.skipped += 1; continue; }
                    // КП-компанія — і та, що ще на plan = company, але реєструвалась із Контроль+: лист без цін і оплати карткою.
                    let kp = org.plan === 'control_plus';
                    if (!kp && typeof store.signedUpViaKp === 'function') {
                        try { kp = await store.signedUpViaKp(sub.org_id); } catch (e) { console.warn('billing cron: kp lookup failed', e && e.code); }
                    }
                    if (!(await store.markTrialNotified(sub.org_id, day, new Date(now()).toISOString()))) continue;
                    try {
                        await store.insertTrialNotification(sub.org_id, day === 5 ? 'trial_day5' : 'trial_day7', { days_left: info.daysLeft });
                    } catch (e) {
                        console.warn('billing cron: trial notification failed', e && e.code);
                    }
                    let delivered = 0;
                    const recipients = typeof store.trialRecipients === 'function' ? await store.trialRecipients(sub.org_id) : await store.activeOwners(sub.org_id);
                    for (const [lang, emails] of await groupByLang(recipients, org.plan)) {
                        const message = buildTrialEmail({ day, daysLeft: info.daysLeft, baseUrl: baseUrl(env), orgName: org.name, kp, lang });
                        for (const email of emails) {
                            try {
                                await sendReminderEmail(email, message, { env, fetch: fetchImpl });
                                delivered += 1;
                            } catch (e) {
                                console.warn('billing cron: trial mail failed', e && e.code);
                            }
                        }
                    }
                    if (delivered) result.trial.sent += 1;
                    else { result.trial.failed += 1; await store.unmarkTrialNotified(sub.org_id, day); }
                }
            } catch (e) {
                console.warn('billing cron: trial notices failed', e && e.code);
            }
        }
        // Заявки на демо (kp_leads) зберігаємо рік. Збій прибирання не ламає решту cron.
        if (typeof store.purgeOldKpLeads === 'function') {
            try {
                const purged = await store.purgeOldKpLeads();
                if (purged !== null) result.kp_leads_purged = purged;
            } catch (e) {
                console.warn('billing cron: kp leads purge failed', e && e.code);
            }
        }
        return result;
    }

    // Один алерт за прогін: старі регулярки, які WayForPay ще не підтвердив зняти (без orderReference у тексті).
    async function cronRegularRemovalsAlert(rows) {
        if (!telegramConfig(env) || typeof fetchImpl !== 'function') return;
        try {
            const names = [];
            for (const row of rows.slice(0, 10)) {
                // i18n-uk-source:start внутрішній канал власника платформи (Telegram): лишається українським (docs/i18n.md, «Сервер (PR 1c)»)
                const name = String(await store.getOrgName(row.org_id).catch(() => '') || '—')
                    .replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 60) || '—';
                names.push(name + ' (спроб: ' + ((Number(row.tries) || 0) + 1) + ')');
            }
            await sendTelegram('⚠️ Старі регулярки WayForPay не знято: ' + rows.length + ' · ' + names.join(', ') +
                (rows.length > 10 ? ', …' : '') + ' · REMOVE повторюємо щодня — перевірте в кабінеті WayForPay',
            { fetch: fetchImpl, env, timeoutMs: 3000 });
                // i18n-uk-source:end
        } catch (e) {
            console.warn('regular removals alert failed:', e && e.code);
        }
    }

    // Для адмінки (api/admin.js): скасування автопродовження за запитом листом і блокування компанії.
    const adminCancelAutoRenew = (orgId) => stopAutoRenewForOrg(orgId, 'admin');
    const orgBlocked = (orgId) => stopAutoRenewForOrg(orgId, 'org_blocked');

    return { createInvoice, monoWebhook, wayforpayWebhook, status, summary, cancelAutoRenew, cron, applyUpdate, adminCancelAutoRenew, orgBlocked };
}

function send(res, status, payload) {
    if (typeof res.setHeader === 'function') res.setHeader('Cache-Control', 'no-store');
    return res.status(status).json(payload);
}

export function createBillingHandler(deps) {
    const service = createBillingService(deps);
    return async function handler(req, res) {
        // api/billing/[route].js: Vercel кладе сегмент шляху в req.query.route.
        const url = new URL(req.url || '/', 'http://local');
        const query = Object.fromEntries(url.searchParams);
        Object.assign(query, req.query || {});
        const route = String(query.route || '');
        const method = String(req.method || 'GET').toUpperCase();
        try {
            if (route === 'return') {
                if (method !== 'GET' && method !== 'POST') return send(res, 405, { error: 'Method Not Allowed' });
                const pid = isUuid(query.pid) ? query.pid : '';
                const location = '/?billing=return' + (pid ? '&pid=' + encodeURIComponent(pid) : '');
                if (typeof res.setHeader === 'function') res.setHeader('Cache-Control', 'no-store');
                if (typeof res.redirect === 'function') return res.redirect(303, location);
                res.statusCode = 303;
                res.setHeader('Location', location);
                return res.end();
            }
            if (route === 'create-invoice' && method === 'POST') return send(res, 200, await service.createInvoice(req));
            if (route === 'mono-webhook' && method === 'POST') return send(res, 200, await service.monoWebhook(req));
            if (route === 'wayforpay-webhook' && method === 'POST') return send(res, 200, await service.wayforpayWebhook(req));
            if (route === 'status' && method === 'GET') return send(res, 200, await service.status(req, query));
            if (route === 'summary' && method === 'GET') return send(res, 200, await service.summary(req));
            if (route === 'cancel-auto-renew' && method === 'POST') return send(res, 200, await service.cancelAutoRenew(req));
            if (route === 'cron' && (method === 'GET' || method === 'POST')) return send(res, 200, await service.cron(req));
            return send(res, 404, { error: 'Not Found' });
        } catch (e) {
            if (e instanceof HttpError) return send(res, e.status, { code: e.code, error: localizeError(requestLang(req), e) });
            console.error('billing', route, e && (e.code || e.name));
            return send(res, 500, localizeBody(requestLang(req), { error: 'Помилка сервера оплати.' })); // srv.err.billing.server_error
        }
    };
}
