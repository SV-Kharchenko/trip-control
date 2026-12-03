# Тести

- `npm install`, потім `npm test` у корені (і в `apps/kontrol-plus`): юніт-файли паралельно, браузерні — по одному (`scripts/run-tests.mjs`), кожен тест обмежено `--test-timeout=120000`.
- Браузерні тести потребують Chromium: `npx playwright install chromium` (завантаження не входить у `npm install`). Без `playwright-core` / Chromium вони пропускаються з рядком у stderr `SKIPPED browser tests: no playwright-core/Chromium`.
- Спільна фікстура `tests/helpers/browser.mjs`: один браузер і один сервер на файл, адреса `127.0.0.1`, вільний порт; усі зовнішні запити сторінок (шрифти, GTM, bank.gov.ua, мапи) відсікаються, `supabase-js` із CDN підміняється локальним `node_modules/@supabase/supabase-js/dist/umd/supabase.js`.
