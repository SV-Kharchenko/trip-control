// Пробний період Контроль+: поки org_subscriptions.trial_ends_at у майбутньому, компанія має повний доступ, як на тарифі control_plus.
// Дзеркало SQL: public.org_has_plan(org, 'control_plus') (міграція *_kp_full_trial.sql) — і меню, і RLS, і ці серверні перевірки відповідають однаково.
export function trialActive(trialEndsAt, now = Date.now()) {
    const end = Date.parse(trialEndsAt || '');
    return Number.isFinite(end) && end > now;
}

// Ефективний тариф: 'control_plus' за договором (organizations.plan) або під час тріалу; інакше — те, що в organizations.plan.
export function effectivePlan(plan, trialEndsAt, now = Date.now()) {
    return plan === 'control_plus' || trialActive(trialEndsAt, now) ? 'control_plus' : plan;
}

// trial_ends_at компаній (service_role читає org_subscriptions без RLS). Помилка читання — «тріалу немає» (як до міграції).
export async function loadTrialEnds(supabase, orgIds) {
    const ids = [...new Set((orgIds || []).filter(Boolean))];
    const map = new Map();
    if (!ids.length) return map;
    try {
        const { data, error } = await supabase.from('org_subscriptions').select('org_id, trial_ends_at').in('org_id', ids);
        if (!error) for (const row of data || []) map.set(row.org_id, row.trial_ends_at || null);
    } catch { /* без тріалу */ }
    return map;
}
