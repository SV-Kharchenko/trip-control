-- Контроль+: повний пробний період (20261202090000_kp_full_trial.sql): доступ до всього під час тріалу, після нього — як раніше, тривалість — trial_days().
-- Run with pgTAP against a database that has all migrations: `supabase test db`. Everything is rolled back.
-- Locally (no Supabase stack) apps/kontrol-plus/db/check-db.mjs runs this file on PGlite with a pgTAP shim.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT plan(17);

SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);

CREATE FUNCTION pg_temp.signup(p_id text, p_email text) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES ('00000000-0000-0000-0000-000000000000', p_id::uuid, 'authenticated', 'authenticated', p_email, '', now(),
          '{"provider":"email","providers":["email"]}', '{"company_name":"Full trial fixture"}', now(), now());
  RETURN (SELECT org_id FROM public.profiles WHERE id = p_id::uuid);
END;
$$;

CREATE FUNCTION pg_temp.as_user(p_uid uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  v text;
BEGIN
  EXECUTE 'SET LOCAL ROLE authenticated';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  BEGIN
    EXECUTE p_sql INTO v;
  EXCEPTION WHEN others THEN
    v := SQLSTATE || ':' || SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  RETURN v;
END;
$$;

-- a: нова компанія з тріалом; b: нова компанія без тріалу (той самий ЄДРПОУ-claim не потрібен — прибираємо вручну); c: тріал + заблокована; d: control_plus без тріалу.
CREATE TEMP TABLE orgs AS SELECT
  pg_temp.signup('00000000-0000-0000-0000-0000000fe7a1', 'full.trial.a@example.com') AS a,
  pg_temp.signup('00000000-0000-0000-0000-0000000fe7a2', 'full.trial.b@example.com') AS b,
  pg_temp.signup('00000000-0000-0000-0000-0000000fe7a3', 'full.trial.c@example.com') AS c,
  pg_temp.signup('00000000-0000-0000-0000-0000000fe7a4', 'full.trial.d@example.com') AS d;
UPDATE public.org_subscriptions SET trial_ends_at = NULL WHERE org_id = (SELECT b FROM orgs);
UPDATE public.organizations SET status = 'blocked' WHERE id = (SELECT c FROM orgs);
SELECT public.set_org_plan((SELECT d FROM orgs), 'control_plus');
UPDATE public.org_subscriptions SET trial_ends_at = NULL WHERE org_id = (SELECT d FROM orgs);

-- Тривалість — одна константа.
SELECT is(public.trial_days(), 14, '1: trial_days() = 14 — єдине місце тривалості');
SELECT ok((SELECT trial_ends_at > now() + interval '13 days' AND trial_ends_at <= now() + interval '15 days'
           AND trial_ends_at = public.trial_end_for(now())
           FROM public.org_subscriptions WHERE org_id = (SELECT a FROM orgs)), '2: нова компанія автоматично отримує тріал на 14 днів (початок київської доби)');
SELECT is(public.trial_end_for('2026-12-02 10:00:00+00'::timestamptz), '2026-12-15 22:00:00+00'::timestamptz, '3: 02.12 + 14 днів = початок 16.12 за Києвом (день реєстрації — 1-й)');

-- Під час тріалу: повний доступ — і для меню (kp_context), і для сервера (kp_can_write / org_has_plan / current_org_is_control_plus).
SELECT is((SELECT plan FROM public.organizations WHERE id = (SELECT a FROM orgs)), 'company', '4: тариф лишається «Компанія» — договору немає');
SELECT ok(public.org_has_plan((SELECT a FROM orgs), 'control_plus'), '5: org_has_plan(control_plus) під час тріалу');
SELECT is(pg_temp.as_user('00000000-0000-0000-0000-0000000fe7a1', $q$SELECT control_plus::text || ':' || role FROM public.kp_context()$q$), 'true:owner', '6: kp_context: control_plus = true, роль owner (меню відкрито)');
SELECT is(pg_temp.as_user('00000000-0000-0000-0000-0000000fe7a1', $q$SELECT public.kp_can_write()::text$q$), 'true', '7: сервер: kp_can_write() = true — ті самі права, що й меню');
SELECT is(pg_temp.as_user('00000000-0000-0000-0000-0000000fe7a1', $q$SELECT public.current_org_is_control_plus()::text$q$), 'true', '8: current_org_is_control_plus() = true');
SELECT ok(NOT public.org_has_plan((SELECT a FROM orgs), 'company_xx'), '9: інші значення plan тріал не відкриває');

-- Тріал минув: поведінка як раніше.
UPDATE public.org_subscriptions SET trial_ends_at = now() - interval '1 hour' WHERE org_id = (SELECT a FROM orgs);
SELECT ok(NOT public.org_has_plan((SELECT a FROM orgs), 'control_plus'), '10: після тріалу org_has_plan(control_plus) = false');
SELECT is(pg_temp.as_user('00000000-0000-0000-0000-0000000fe7a1', $q$SELECT control_plus::text FROM public.kp_context()$q$), 'false', '11: після тріалу меню Контроль+ знову закрите (paywall)');
SELECT is(pg_temp.as_user('00000000-0000-0000-0000-0000000fe7a1', $q$SELECT public.kp_can_write()::text$q$), 'false', '12: після тріалу сервер відмовляє так само');

-- Без тріалу, заблокована, договір.
SELECT ok(NOT public.org_has_plan((SELECT b FROM orgs), 'control_plus'), '13: компанія без тріалу (наявна) — без змін');
SELECT ok(NOT public.org_has_plan((SELECT c FROM orgs), 'control_plus'), '14: заблокована компанія не отримує доступ навіть під час тріалу');
SELECT ok(public.org_has_plan((SELECT d FROM orgs), 'control_plus'), '15: plan = control_plus без тріалу — як і було');

-- Клієнт не може ні змінити тривалість, ні подовжити тріал.
SELECT is(left(pg_temp.as_user('00000000-0000-0000-0000-0000000fe7a1', $q$SELECT public.trial_days()::text$q$), 5), '42501', '16: trial_days() клієнтам недоступна');
SELECT ok(coalesce(pg_temp.as_user('00000000-0000-0000-0000-0000000fe7a1', $q$UPDATE public.org_subscriptions SET trial_ends_at = now() + interval '365 days' WHERE org_id = public.current_org_id() RETURNING 'ok'$q$), 'none') <> 'ok', '17: клієнт не може подовжити тріал самостійно');

SELECT * FROM finish();
ROLLBACK;
