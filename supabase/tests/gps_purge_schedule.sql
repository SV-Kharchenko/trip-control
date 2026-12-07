-- Контроль+ GPS: розклад чистки старих точок (20261207090000_gps_purge_schedule.sql): job gps_purge_old_daily у pg_cron.
-- Run with pgTAP against a database that has all migrations and pg_cron: `supabase test db`. Everything is rolled back.
-- Locally (no Supabase stack) apps/kontrol-plus/db/check-db.mjs runs this file on PGlite with a pgTAP shim and a stub of the cron schema.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SET LOCAL search_path = public, extensions;

SELECT plan(6);

SELECT is((SELECT count(*)::integer FROM cron.job WHERE jobname = 'gps_purge_old_daily'), 1, 'job gps_purge_old_daily exists, exactly one');
SELECT is((SELECT schedule FROM cron.job WHERE jobname = 'gps_purge_old_daily'), '30 1 * * *', 'schedule: daily at 01:30 UTC (03:30 Kyiv in winter)');
SELECT is((SELECT active FROM cron.job WHERE jobname = 'gps_purge_old_daily'), true, 'job is active');
SELECT ok((SELECT command FROM cron.job WHERE jobname = 'gps_purge_old_daily') ~ 'public\.gps_purge_old\(14, 5000\)', 'command calls public.gps_purge_old(14, 5000)');
SELECT ok((SELECT command FROM cron.job WHERE jobname = 'gps_purge_old_daily') ~ 'set_config\(''request\.jwt\.claims'', ''\{"role":"service_role"\}'', true\)',
          'command sets the service_role claim (transaction-local) before the call: pg_cron has no JWT, gps_purge_old requires service_role');
SELECT is((SELECT count(*)::integer FROM cron.job WHERE command ~ 'gps_purge_old' AND jobname <> 'gps_purge_old_daily'), 0, 'no other job calls gps_purge_old');

SELECT * FROM finish();
ROLLBACK;
