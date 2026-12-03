-- Apply manually after review. This file is not applied to any database by the agent.
-- Контроль+: повний пробний період для нових компаній (усі розділи й функції, без договору) — 14 днів.
--
-- ЯК БУЛО: доступ до Контроль+ (меню, RLS, функції) вирішує public.org_has_plan(org, 'control_plus') — тобто organizations.plan
-- (його ставить лише service_role / суперадмін) і не 'blocked'. Нова компанія — plan = 'company' → в Контроль+ лише «Цей розділ доступний
-- у тарифі». Окремий тріал уже є (20261117090000_trial_7d.sql): org_subscriptions.trial_ends_at (+7 днів за Києвом, по одному на email /
-- ЄДРПОУ), але він відкривав лише «Сайт» (current_is_approved), не Контроль+.
--
-- ЩО РОБИТЬ ЦЯ МІГРАЦІЯ (нової колонки немає — дата кінця лишається в org_subscriptions.trial_ends_at):
--  * public.trial_days() — ЄДИНА константа тривалості тріалу (14); trial_end_for() бере її. Змінити тривалість = змінити одну функцію.
--    Діє лише для компаній, що реєструються ПІСЛЯ міграції; чинні trial_ends_at (старі +7 днів) не чіпаються.
--  * org_has_plan(org, 'control_plus') = true також, поки йде тріал (org_trial_active) і компанія не заблокована. Це єдина точка перевірки:
--    kp_org_id() / kp_context().control_plus (меню й екрани), current_org_is_control_plus(), kp_can_write() та всі RLS / функції
--    Контроль+ (документи, автопарк, водії, ремонти, GPS, реєстр заявок, власний парк) дають однакову відповідь — розбіжності фронт ↔ сервер немає.
--    Після закінчення тріалу org_trial_active = false → поведінка як зараз (тариф «Компанія»: «Цей розділ доступний у тарифі»; org_readonly).
--  * Існуючі компанії БЕЗ trial_ends_at, plan = 'company' — без змін. Дані цією міграцією не змінюються (жодного UPDATE).
-- Ідемпотентно (CREATE OR REPLACE). Жодних змін Supabase Auth.
--
-- РУЧНИЙ ВІДКАТ: повернути org_has_plan з 20261022090000_kontrol_plus_access.sql і trial_end_for з 20261117090000_trial_7d.sql (interval '7 days');
-- DROP FUNCTION public.trial_days().

BEGIN;

-- 1. Єдина тривалість тріалу.
CREATE OR REPLACE FUNCTION public.trial_days()
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT 14;
$$;
REVOKE ALL ON FUNCTION public.trial_days() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trial_days() TO service_role;

-- Кінець тріалу: початок київської доби (дата реєстрації + trial_days()) = кінець останнього дня; день реєстрації — 1-й.
CREATE OR REPLACE FUNCTION public.trial_end_for(p_at timestamptz)
RETURNS timestamptz
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT (date_trunc('day', p_at AT TIME ZONE 'Europe/Kyiv') + make_interval(days => public.trial_days())) AT TIME ZONE 'Europe/Kyiv';
$$;

-- 2. Контроль+ під час тріалу: повний доступ. Заблокована організація плану не має (як було).
CREATE OR REPLACE FUNCTION public.org_has_plan(p_org uuid, p_plan text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.organizations AS o
    WHERE o.id = p_org
      AND o.status <> 'blocked'
      AND (o.plan = p_plan
           OR (p_plan = 'control_plus' AND coalesce(public.org_trial_active(p_org), false)))
  );
$$;

REVOKE ALL ON FUNCTION public.org_has_plan(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.org_has_plan(uuid, text) TO service_role;

COMMIT;
