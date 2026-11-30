-- Apply manually after review. This file is not applied to any database by the agent.
-- Контроль+ за договором: доступ компанії вмикає й вимикає суперадмін вручну, без оплати карткою.
-- * organizations.kp_contract_access — стан договору. Діє ЛИШЕ для plan = 'control_plus': там він замінює profiles.is_approved
--   (інакше вимкнення договору нічого не вимикало б). Компанії plan = 'company' — без змін (is_approved / оплата / тріал).
-- * Backfill (лише при першому додаванні колонки, повторний прогін вимкнене не вмикає): control_plus із будь-яким is_approved → true.
-- * org_manual_access(p_org) — спільне правило для org_readonly і ліміту маршрутів Google.
-- * sa_set_org_contract(p_org, p_enabled) — лише суперадмін, із записом у platform_audit_log (org.contract.set). Вимкнення: тріал,
--   що ще триває, лишається; компанії без trial_ends_at (старі) ставиться «тріал скінчився», тож без чинної оплати — «лише читання».
-- * Зміну колонки клієнтськими ролями заборонено тригером (політика organizations_update_owner інакше пустила б власника).
-- Ідемпотентно (CREATE OR REPLACE / DROP IF EXISTS), усі UPDATE із явним WHERE.
--
-- РУЧНИЙ ВІДКАТ: повернути org_readonly і current_is_approved з 20261117090000_trial_7d.sql, trial_maps_take_at з
-- 20261124100000_trial_maps_cap.sql, sa_search_orgs / sa_get_org з 20261129090000_sa_org_plan.sql (sa_search_orgs — після DROP);
-- DROP TRIGGER trg_kp_guard_contract ON public.organizations; DROP FUNCTION sa_set_org_contract(uuid, boolean),
-- kp_guard_contract_access(), org_manual_access(uuid); ALTER TABLE public.organizations DROP COLUMN kp_contract_access.

BEGIN;

-- 1. Колонка і одноразовий backfill.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns AS c
                 WHERE c.table_schema = 'public' AND c.table_name = 'organizations' AND c.column_name = 'kp_contract_access') THEN
    ALTER TABLE public.organizations ADD COLUMN kp_contract_access boolean NOT NULL DEFAULT false;
    UPDATE public.organizations AS o SET kp_contract_access = true
    WHERE o.plan = 'control_plus'
      AND EXISTS (SELECT 1 FROM public.profiles AS p WHERE p.org_id = o.id AND p.is_approved);
  END IF;
END $$;

-- 2. Клієнтські ролі колонку не змінюють; виняток — виклик із sa_set_org_contract.
CREATE OR REPLACE FUNCTION public.kp_guard_contract_access()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_client boolean := public.kp_is_client_role();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_client THEN
      NEW.kp_contract_access := false;
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.kp_contract_access IS DISTINCT FROM OLD.kp_contract_access AND v_client
     AND NOT (coalesce(current_setting('kp.sa_contract_org', true), '') = NEW.id::text AND public.is_platform_superadmin()) THEN
    RAISE EXCEPTION 'CONTRACT_SUPERADMIN_ONLY' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.kp_guard_contract_access() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS trg_kp_guard_contract ON public.organizations;
CREATE TRIGGER trg_kp_guard_contract
  BEFORE INSERT OR UPDATE ON public.organizations
  FOR EACH ROW EXECUTE FUNCTION public.kp_guard_contract_access();

-- 3. Ручний доступ компанії. Дзеркало в lib/billing/access.js.
CREATE OR REPLACE FUNCTION public.org_manual_access(p_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((
    SELECT CASE WHEN o.plan = 'control_plus' THEN o.kp_contract_access
                ELSE EXISTS (SELECT 1 FROM public.profiles AS p WHERE p.org_id = o.id AND p.is_approved) END
    FROM public.organizations AS o WHERE o.id = p_org
  ), false);
$$;
REVOKE ALL ON FUNCTION public.org_manual_access(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.org_manual_access(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.org_readonly(p_org uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
           SELECT 1 FROM public.org_subscriptions AS s
           WHERE s.org_id = p_org AND s.trial_ends_at IS NOT NULL AND s.trial_ends_at <= now()
             AND (s.paid_until IS NULL OR s.paid_until <= now())
         )
     AND NOT public.org_manual_access(p_org);
$$;
REVOKE ALL ON FUNCTION public.org_readonly(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.org_readonly(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.current_is_approved()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce((
    SELECT CASE WHEN coalesce(o.plan = 'control_plus', false) THEN o.kp_contract_access ELSE p.is_approved END
           OR coalesce(public.org_has_paid_access(public.current_org_id()), false)
           OR coalesce(public.org_trial_active(public.current_org_id()), false)
    FROM public.profiles AS p
    LEFT JOIN public.organizations AS o ON o.id = public.current_org_id()
    WHERE p.id = auth.uid()
    LIMIT 1
  ), false);
$$;
REVOKE ALL ON FUNCTION public.current_is_approved() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_is_approved() TO authenticated, service_role;

-- 4. Ліміт маршрутів Google (20261124100000): те саме правило ручного доступу, решта без змін.
CREATE OR REPLACE FUNCTION public.trial_maps_take_at(p_org uuid, p_key text, p_at timestamptz, p_take boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit integer := public.trial_maps_limit();
  v_day date := public.trial_maps_kyiv_day(p_at);
  v_key text := md5(coalesce(nullif(p_key, ''), gen_random_uuid()::text));
  v_used integer;
  v_cached boolean;
BEGIN
  IF p_org IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'unlimited', false, 'used', 0, 'left', 0, 'limit', v_limit, 'cached', false, 'reason', 'no_access');
  END IF;
  -- Повний доступ: ручний доступ компанії (org_manual_access: договір Контроль+ або is_approved на «Сайті») чи чинна оплата.
  IF public.org_manual_access(p_org)
     OR coalesce(public.org_has_paid_access(p_org), false) THEN
    RETURN jsonb_build_object('allowed', true, 'unlimited', true, 'used', 0, 'left', NULL, 'limit', NULL, 'cached', false, 'reason', '');
  END IF;
  IF NOT coalesce(public.org_trial_active(p_org), false) THEN
    RETURN jsonb_build_object('allowed', false, 'unlimited', false, 'used', 0, 'left', 0, 'limit', v_limit, 'cached', false, 'reason', 'no_access');
  END IF;
  -- Один запит за раз на компанію, щоб ліміт не обійшли паралельними викликами.
  PERFORM pg_advisory_xact_lock(hashtextextended('trial_maps:' || p_org::text, 0));
  SELECT count(*) INTO v_used FROM public.trial_maps_routes WHERE org_id = p_org AND day = v_day;
  SELECT EXISTS (SELECT 1 FROM public.trial_maps_routes WHERE org_id = p_org AND day = v_day AND route_key = v_key) INTO v_cached;
  IF NOT p_take OR v_cached THEN
    RETURN jsonb_build_object('allowed', v_cached OR v_used < v_limit, 'unlimited', false, 'used', v_used, 'left', greatest(v_limit - v_used, 0),
                              'limit', v_limit, 'cached', v_cached, 'reason', CASE WHEN v_cached OR v_used < v_limit THEN '' ELSE 'limit' END);
  END IF;
  IF v_used >= v_limit THEN
    RETURN jsonb_build_object('allowed', false, 'unlimited', false, 'used', v_used, 'left', 0, 'limit', v_limit, 'cached', false, 'reason', 'limit');
  END IF;
  INSERT INTO public.trial_maps_routes (org_id, day, route_key, created_at) VALUES (p_org, v_day, v_key, p_at);
  RETURN jsonb_build_object('allowed', true, 'unlimited', false, 'used', v_used + 1, 'left', v_limit - v_used - 1, 'limit', v_limit, 'cached', false, 'reason', '');
END;
$$;
REVOKE ALL ON FUNCTION public.trial_maps_take_at(uuid, text, timestamptz, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.trial_maps_take_at(uuid, text, timestamptz, boolean) TO service_role;

-- 5. Увімкнення / вимкнення договору.
CREATE OR REPLACE FUNCTION public.sa_set_org_contract(p_org uuid, p_enabled boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old boolean;
  v_plan text;
BEGIN
  IF NOT public.is_platform_superadmin() THEN
    RAISE EXCEPTION 'SUPERADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;
  IF p_enabled IS NULL THEN
    RAISE EXCEPTION 'SA_INVALID' USING ERRCODE = 'P0001';
  END IF;
  SELECT o.kp_contract_access, o.plan INTO v_old, v_plan FROM public.organizations AS o WHERE o.id = p_org FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SA_ORG_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  IF p_enabled AND v_plan IS DISTINCT FROM 'control_plus' THEN
    RAISE EXCEPTION 'SA_NOT_CONTROL_PLUS' USING ERRCODE = 'P0001';
  END IF;
  IF v_old IS DISTINCT FROM p_enabled THEN
    PERFORM set_config('kp.sa_contract_org', p_org::text, true);
    UPDATE public.organizations SET kp_contract_access = p_enabled WHERE id = p_org;
    PERFORM set_config('kp.sa_contract_org', '', true);
    IF NOT p_enabled AND v_plan = 'control_plus' THEN
      INSERT INTO public.org_subscriptions AS s (org_id, trial_ends_at) VALUES (p_org, now())
      ON CONFLICT (org_id) DO UPDATE SET trial_ends_at = excluded.trial_ends_at, updated_at = now()
      WHERE s.trial_ends_at IS NULL;
    END IF;
    PERFORM public.sa_audit('org.contract.set', 'organization', p_org::text,
      jsonb_build_object('kp_contract_access', v_old), jsonb_build_object('kp_contract_access', p_enabled));
  END IF;
  RETURN jsonb_build_object('org_id', p_org, 'kp_contract_access', p_enabled);
END;
$$;
REVOKE ALL ON FUNCTION public.sa_set_org_contract(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sa_set_org_contract(uuid, boolean) TO authenticated;

-- 6. Список і картка компанії додатково повертають kp_contract_access (змінюється RETURNS TABLE → DROP + CREATE).
DROP FUNCTION IF EXISTS public.sa_search_orgs(text, integer, integer);
CREATE FUNCTION public.sa_search_orgs(p_q text DEFAULT '', p_limit integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS TABLE (id uuid, name text, edrpou text, legal_form text, members integer, created_at timestamptz, features jsonb, plan text, kp_contract_access boolean, total bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_q text := lower(btrim(coalesce(p_q, '')));
  v_digits text := regexp_replace(coalesce(p_q, ''), '\D', '', 'g');
BEGIN
  IF NOT public.is_platform_superadmin() THEN
    RAISE EXCEPTION 'SUPERADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH base AS (
    SELECT o.id, o.name, coalesce(nullif(r.edrpou, ''), nullif(c.edrpou, '')) AS edrpou, coalesce(nullif(r.legal_form, ''), nullif(c.ownership, '')) AS legal_form,
           (SELECT count(*)::integer FROM public.profiles AS p WHERE p.org_id = o.id AND p.member_status = 'active') AS members,
           o.created_at, o.features, o.plan, o.kp_contract_access
    FROM public.organizations AS o
    LEFT JOIN public.kp_org_requisites AS r ON r.org_id = o.id
    LEFT JOIN public.org_company_profiles AS c ON c.org_id = o.id
  ), hit AS (
    SELECT b.* FROM base AS b
    WHERE v_q = '' OR position(v_q IN lower(coalesce(b.name, ''))) > 0 OR (length(v_digits) >= 3 AND position(v_digits IN coalesce(b.edrpou, '')) > 0)
  )
  SELECT h.id, h.name, h.edrpou, h.legal_form, h.members, h.created_at, h.features, h.plan, h.kp_contract_access, count(*) OVER ()
  FROM hit AS h
  ORDER BY lower(coalesce(h.name, '')), h.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 200)) OFFSET greatest(0, coalesce(p_offset, 0));
END;
$$;

REVOKE ALL ON FUNCTION public.sa_search_orgs(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sa_search_orgs(text, integer, integer) TO authenticated;

-- 4. Компанія з тарифом (сигнатура та сама → CREATE OR REPLACE).
CREATE OR REPLACE FUNCTION public.sa_get_org(p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org public.organizations%ROWTYPE;
  v_modules jsonb;
BEGIN
  IF NOT public.is_platform_superadmin() THEN
    RAISE EXCEPTION 'SUPERADMIN_REQUIRED' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_org FROM public.organizations AS o WHERE o.id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'SA_ORG_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('key', s.key, 'global_enabled', s.enabled, 'org_enabled', coalesce(v_org.features ->> s.key = 'true', false)) ORDER BY s.key), '[]'::jsonb)
  INTO v_modules FROM public.app_settings AS s;
  RETURN jsonb_build_object(
    'id', v_org.id, 'name', v_org.name, 'created_at', v_org.created_at, 'features', v_org.features, 'plan', v_org.plan, 'kp_contract_access', v_org.kp_contract_access, 'modules', v_modules,
    'edrpou', (SELECT coalesce(nullif(r.edrpou, ''), nullif(c.edrpou, '')) FROM (SELECT 1) AS x
               LEFT JOIN public.kp_org_requisites AS r ON r.org_id = v_org.id LEFT JOIN public.org_company_profiles AS c ON c.org_id = v_org.id),
    'legal_form', (SELECT coalesce(nullif(r.legal_form, ''), nullif(c.ownership, '')) FROM (SELECT 1) AS x
                   LEFT JOIN public.kp_org_requisites AS r ON r.org_id = v_org.id LEFT JOIN public.org_company_profiles AS c ON c.org_id = v_org.id),
    'members', (SELECT count(*) FROM public.profiles AS p WHERE p.org_id = v_org.id AND p.member_status = 'active')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sa_get_org(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sa_get_org(uuid) TO authenticated;

COMMIT;
