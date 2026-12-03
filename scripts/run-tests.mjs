// Запуск тестів однією командою: юніт-файли паралельно, браузерні (playwright-core + Chrome) — по одному, після юнітів.
// Браузерний файл — той, що імпортує playwright-core або tests/helpers/browser.mjs (спільна фікстура; з apps/kontrol-plus — через ../../../tests/helpers/browser.mjs). Паралельні Chrome і сервери конкурують за CPU і давали випадкові таймаути page.goto.
// Кожен тест і кожен файл обмежені --test-timeout (2 хв): жоден тест не висить довше, ніж на кілька хвилин.
// Використання: node scripts/run-tests.mjs [каталог з *.test.mjs, за замовчуванням tests]  (з кореня: tests; з apps/kontrol-plus: tests)
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const dir = resolve(process.argv[2] || 'tests');
const files = readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).sort().map((f) => join(dir, f));
const TEST_TIMEOUT = '--test-timeout=120000';
const isBrowser = (file) => /playwright-core|helpers[\/]browser\.mjs/.test(readFileSync(file, 'utf8'));
const browser = files.filter(isBrowser);
const unit = files.filter((f) => !browser.includes(f));

function run(label, args) {
    console.log('\n# ' + label);
    return spawnSync(process.execPath, ['--test', TEST_TIMEOUT, ...args], { stdio: 'inherit' }).status ?? 1;
}

const unitStatus = unit.length ? run('unit: ' + unit.length + ' files, parallel', unit) : 0;
const browserStatus = browser.length ? run('browser: ' + browser.length + ' files, sequential', ['--test-concurrency=1', ...browser]) : 0;
process.exit(unitStatus || browserStatus ? 1 : 0);
