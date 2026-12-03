# Тести

- `npm install`, потім `npm test` у корені (і в `apps/kontrol-plus`): юніт-файли паралельно, браузерні — по одному (`scripts/run-tests.mjs`), кожен тест обмежено `--test-timeout=120000`.
- Браузерні тести потребують Chromium: `npx playwright install chromium` (завантаження не входить у `npm install`). Без `playwright-core` / Chromium вони пропускаються з рядком у stderr `SKIPPED browser tests: no playwright-core/Chromium`.
- Спільна фікстура `tests/helpers/browser.mjs`: один браузер і один сервер на файл, адреса `127.0.0.1`, вільний порт; усі зовнішні запити сторінок (шрифти, GTM, bank.gov.ua, мапи) відсікаються, `supabase-js` із CDN підміняється локальним `node_modules/@supabase/supabase-js/dist/umd/supabase.js`.
- Браузерні файли `apps/kontrol-plus` запускаються з власним Chromium Playwright (`bundled: true`, не системний Chrome): без `npx playwright install chromium` вони пропускаються з повідомленням у stderr.
- `playwright-core` і `esbuild` резолвляться спершу від каталогу пакета, що запускає тести (`process.cwd()` / `resolveDir`), потім від кореня репо, тож `npm install` лише в `apps/kontrol-plus` теж достатньо для його браузерних файлів.
