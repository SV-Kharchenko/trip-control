-- Контроль+ за договором (20261201090000_kp_contract_access.sql): доступ компанії, «лише читання», суперадмін, захист колонки.
-- Run with pgTAP against a database that has all migrations: `supabase test db`. Everything is rolled back.
-- Locally (no Supabase stack) apps/kontrol-plus/db/check-db.mjs runs this file on PGlite with a pgTAP shim.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT plan(24);

SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);

CREATE FUNCTION pg_temp.kpc_as(p_uid text, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
  v text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    EXECUTE p_sql INTO v;
  EXCEPTION WHEN OTHERS THEN
    v := SQLSTATE || ' ' || SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  RETURN v;
END
$f$;

-- c1 суперадмін; c2 директор компанії A (Контроль+); c3 директор компанії B («Сайт», ручний доступ).
INSERT INTO public.organizations (id, name) VALUES
  ('e1c00000-0000-0000-0000-00000000000a', 'KPC Контроль'), ('e1c00000-0000-0000-0000-00000000000b', 'KPC Сайт');
INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
SELECT '00000000-0000-0000-0000-000000000000', ('00000000-0000-0000-0000-00000e5f00' || k)::uuid, 'authenticated', 'authenticated',
       'kpc-' || k || '@example.com', '', now(), '{"provider":"email","providers":["email"]}', jsonb_build_object('company_name', 'KPC ' || k), now(), now()
FROM unnest(ARRAY['c1', 'c2', 'c3']) AS k;
UPDATE public.profiles SET org_id = 'e1c00000-0000-0000-0000-00000000000a', org_role = 'owner', member_status = 'active', is_approved = true
WHERE id = '00000000-0000-0000-0000-00000e5f00c2';
UPDATE public.profiles SET org_id = 'e1c00000-0000-0000-0000-00000000000b', org_role = 'owner', member_status = 'active', is_approved = true
WHERE id = '00000000-0000-0000-0000-00000e5f00c3';
INSERT INTO public.platform_admins (user_id) VALUES ('00000000-0000-0000-0000-00000e5f00c1');
SELECT public.set_org_plan('e1c00000-0000-0000-0000-00000000000a', 'control_plus');
INSERT INTO public.org_subscriptions (org_id, trial_ends_at) VALUES
  ('e1c00000-0000-0000-0000-00000000000a', now() - interval '1 day'), ('e1c00000-0000-0000-0000-00000000000b', now() - interval '1 day')
ON CONFLICT (org_id) DO UPDATE SET trial_ends_at = excluded.trial_ends_at;

SELECT is((SELECT kp_contract_access FROM public.organizations WHERE id = 'e1c00000-0000-0000-0000-00000000000a'), false, '1: нова компанія — без договору');
SELECT is(public.org_readonly('e1c00000-0000-0000-0000-00000000000a'), true, '2: control_plus без договору після тріалу — лише читання, is_approved не рятує');
SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c2', 'SELECT public.current_is_approved()::text'), 'false', '3: current_is_approved = false');
SELECT is(public.org_readonly('e1c00000-0000-0000-0000-00000000000b'), false, '4: «Сайт» з is_approved — як раніше');
SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c3', 'SELECT public.current_is_approved()::text'), 'true', '5: «Сайт»: current_is_approved за профілем');

SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c2', $q$SELECT public.sa_set_org_contract('e1c00000-0000-0000-0000-00000000000a', true)::text$q$),
  '42501 SUPERADMIN_REQUIRED', '6: директор не вмикає договір сам');
SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c2', $q$UPDATE public.organizations SET kp_contract_access = true WHERE id = 'e1c00000-0000-0000-0000-00000000000a' RETURNING 'ok'$q$),
  '42501 CONTRACT_SUPERADMIN_ONLY', '7: прямий UPDATE колонки власником заборонено');
SELECT is(has_function_privilege('anon', 'public.sa_set_org_contract(uuid, boolean)', 'EXECUTE'), false, '8: anon без EXECUTE');
SELECT is(has_function_privilege('authenticated', 'public.org_manual_access(uuid)', 'EXECUTE'), false, '9: org_manual_access клієнтам закрита');

SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c1', $q$SELECT public.sa_set_org_contract('e1c00000-0000-0000-0000-00000000000a', true) ->> 'kp_contract_access'$q$),
  'true', '10: суперадмін вмикає договір');
SELECT is(public.org_readonly('e1c00000-0000-0000-0000-00000000000a'), false, '11: схвалена компанія не в «лише читання»');
SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c2', 'SELECT public.current_is_approved()::text'), 'true', '12: current_is_approved = true');
SELECT is((public.trial_maps_take_at('e1c00000-0000-0000-0000-00000000000a', NULL, now(), false) ->> 'unlimited'), 'true', '13: маршрути Google без ліміту');
SELECT is((SELECT concat_ws('|', admin_id, target_type, before ->> 'kp_contract_access', after ->> 'kp_contract_access') FROM public.platform_audit_log WHERE action = 'org.contract.set' AND target_id = 'e1c00000-0000-0000-0000-00000000000a'),
  '00000000-0000-0000-0000-00000e5f00c1|organization|false|true', '14: запис у журналі');
SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c1', $q$SELECT concat_ws('|', public.sa_get_org('e1c00000-0000-0000-0000-00000000000a') ->> 'kp_contract_access', (SELECT kp_contract_access::text FROM public.sa_search_orgs('KPC Контроль') LIMIT 1))$q$),
  'true|true', '15: sa_get_org і sa_search_orgs повертають стан договору');

SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c1', $q$SELECT public.sa_set_org_contract('e1c00000-0000-0000-0000-00000000000a', false) ->> 'kp_contract_access'$q$),
  'false', '16: суперадмін вимикає договір');
SELECT is(public.org_readonly('e1c00000-0000-0000-0000-00000000000a'), true, '17: після вимкнення з минулим тріалом — лише читання');
UPDATE public.org_subscriptions SET trial_ends_at = now() + interval '2 days' WHERE org_id = 'e1c00000-0000-0000-0000-00000000000a';
SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c2', 'SELECT concat_ws($$|$$, public.current_is_approved(), public.current_org_readonly())'), 't|f', '18: тріал ще триває — лишається тріал');

-- Стара компанія без тріалу: увімкнули й вимкнули договір → «лише читання».
DELETE FROM public.org_subscriptions WHERE org_id = 'e1c00000-0000-0000-0000-00000000000a';
SELECT pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c1', $q$SELECT public.sa_set_org_contract('e1c00000-0000-0000-0000-00000000000a', true)::text$q$);
SELECT pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c1', $q$SELECT public.sa_set_org_contract('e1c00000-0000-0000-0000-00000000000a', false)::text$q$);
SELECT is(public.org_readonly('e1c00000-0000-0000-0000-00000000000a'), true, '19: компанія без trial_ends_at після вимкнення — лише читання');
UPDATE public.org_subscriptions SET paid_until = now() + interval '10 days' WHERE org_id = 'e1c00000-0000-0000-0000-00000000000a';
SELECT is(public.org_readonly('e1c00000-0000-0000-0000-00000000000a'), false, '20: чинний paid_until зберігає доступ');

SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c1', $q$SELECT public.sa_set_org_contract('e1c00000-0000-0000-0000-00000000000b', true)::text$q$),
  'P0001 SA_NOT_CONTROL_PLUS', '21: договір лише для Контроль+');
SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c1', $q$SELECT public.sa_set_org_contract('e1c00000-0000-0000-0000-00000000000a', NULL)::text$q$),
  'P0001 SA_INVALID', '22: NULL → SA_INVALID');
SELECT is(pg_temp.kpc_as('00000000-0000-0000-0000-00000e5f00c1', $q$SELECT public.sa_set_org_contract(gen_random_uuid(), true)::text$q$),
  'P0002 SA_ORG_NOT_FOUND', '23: невідома компанія');
SELECT is((SELECT count(*)::integer FROM public.platform_audit_log WHERE action = 'org.contract.set' AND target_id = 'e1c00000-0000-0000-0000-00000000000a'), 4, '24: чотири зміни — чотири записи');

SELECT * FROM finish();
ROLLBACK;
