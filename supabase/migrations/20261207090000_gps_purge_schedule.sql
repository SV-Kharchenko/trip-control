-- Apply manually after review. This file is not applied to any database by the agent.
--
-- Контроль+ GPS: щоденний розклад чистки старих точок. Функція public.gps_purge_old(p_days, p_batch)
-- існує з 20261024111415_gps_integrations.sql, але нічого її не викликало: на проді 1605 із 2087 точок старші за 14 днів.
--
-- Що робить gps_purge_old(14, 5000) (не змінюється цією міграцією):
--   * видаляє ЛИШЕ з public.gps_positions рядки з recorded_at < now() - 14 днів, пачками по 5000, поки пачка не неповна;
--   * на gps_positions ніхто не посилається зовнішнім ключем, інших таблиць вона не чіпає;
--   * виконується лише з JWT role = service_role (is_service_role() читає auth.jwt() ->> 'role'), інакше SERVICE_ROLE_REQUIRED.
--
-- pg_cron виконує команду від postgres і БЕЗ JWT, тож «SELECT public.gps_purge_old()» щоночі падав би з SERVICE_ROLE_REQUIRED.
-- Тому команда job спершу ставить claims у ЦІЙ ЖЕ транзакції (set_config(..., true) діє до її кінця, назовні не витікає),
-- а потім викликає gps_purge_old. Обидва оператори pg_cron виконує однією транзакцією.
--
-- Розклад: '30 1 * * *' = щодня о 01:30 UTC (pg_cron на Supabase працює в UTC) = 03:30 за Києвом взимку (EET, UTC+2).
-- Улітку (EEST, UTC+3) це 04:30 за Києвом; для чистки старих точок різниці немає.
--
-- Ідемпотентно: якщо job gps_purge_old_daily уже є, його знімають і створюють наново (одна копія, свіжий розклад і команда).
-- Перевірка після застосування: select jobname, schedule, active, command from cron.job where jobname = 'gps_purge_old_daily';
-- Журнал запусків: select status, return_message, start_time from cron.job_run_details
--                  where jobid = (select jobid from cron.job where jobname = 'gps_purge_old_daily') order by start_time desc limit 5;
--
-- РУЧНИЙ ВІДКАТ: select cron.unschedule('gps_purge_old_daily');

create extension if not exists pg_cron;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'gps_purge_old_daily') then
    perform cron.unschedule('gps_purge_old_daily');
  end if;

  perform cron.schedule(
    'gps_purge_old_daily',
    '30 1 * * *',
    $job$select set_config('request.jwt.claims', '{"role":"service_role"}', true); select public.gps_purge_old(14, 5000);$job$
  );
end
$$;
