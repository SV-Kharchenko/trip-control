// Тарифи організації. Сума рахується ТІЛЬКИ тут, з коду плану; ціну від клієнта не приймаємо.
// Кожна оплата — окремий рахунок; автопродовження (WayForPay regular) — лише за окремою згодою власника.

export const PLANS = Object.freeze({
    month: Object.freeze({ code: 'month', label: '1 місяць', uah: 250, minor: 25000, months: 1, basketCode: 'TC-MONTH', regularMode: 'monthly', every: 'кожен місяць' }), // i18n-keep: канон: назва тарифу в описі платежу провайдеру і в даних
    year: Object.freeze({ code: 'year', label: '1 рік', uah: 2500, minor: 250000, months: 12, basketCode: 'TC-YEAR', regularMode: 'yearly', every: 'кожен рік' }) // i18n-keep: канон: назва тарифу в описі платежу провайдеру і в даних
});

export const PROVIDERS = Object.freeze(['mono', 'wayforpay']);
export const PROVIDER_LABEL = Object.freeze({ mono: 'plata by mono', wayforpay: 'WayForPay' });
export const CURRENCY = 'UAH';
export const MONO_CCY = 980;

export function planFor(code) {
    return Object.prototype.hasOwnProperty.call(PLANS, code) ? PLANS[code] : null;
}

// Назва послуги в рахунку й чеку ПРРО.
export function productName(plan) {
    return 'Доступ до онлайн-сервісу Trip Control — тариф ' + plan.label; // i18n-keep: опис платежу в кабінеті провайдера: канон
}

export function paymentDestination(plan) {
    return 'Доступ до сервісу Trip Control, ' + plan.label; // i18n-keep: опис платежу в кабінеті провайдера: канон
}

// Сума для WayForPay — рядок, однаковий у запиті й у підписі.
export function wayforpayAmount(plan) {
    return String(plan.uah);
}

export function publicPrices() {
    return Object.values(PLANS).map((plan) => ({ plan: plan.code, label: plan.label, uah: plan.uah }));
}

// Те саме, що робить Postgres (timestamptz + interval '1 month' у UTC): кінець місяця «прилипає»
// до останнього дня (31.01 + 1 міс = 28/29.02). Для відображення й тестів; зараховує лише SQL.
export function addMonthsUtc(date, months) {
    const d = new Date(date);
    const day = d.getUTCDate();
    const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1,
        d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
    const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(day, lastDay));
    return target;
}

// Нове «оплачено до»: від max(зараз, поточне paid_until, кінець тріалу) + 1 місяць / 1 рік (залишок тріалу не згорає; те саме в apply_payment_success).
export function extendPaidUntil(paidUntil, planCode, now = Date.now(), trialEndsAt = null) {
    const plan = planFor(planCode);
    if (!plan) throw new Error('Unknown plan');
    const current = paidUntil ? Date.parse(paidUntil) : NaN;
    const trial = trialEndsAt ? Date.parse(trialEndsAt) : NaN;
    const base = Math.max(now, Number.isFinite(current) ? current : now, Number.isFinite(trial) ? trial : now);
    return { from: new Date(base), to: addMonthsUtc(base, plan.months) };
}
