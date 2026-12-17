// Обгортка для сумісності: npm run i18n:build-en = scripts/i18n-build-static.mjs --lang en. Уся логіка — в i18n-build-static.mjs.
//   node scripts/i18n-build-en.mjs           — перегенерувати en/*.html
//   node scripts/i18n-build-en.mjs --check   — exit 1, якщо закомічені файли відстали від джерел
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildAll as buildAllLangs, PAGES, staleFiles as staleFilesLangs } from './i18n-build-static.mjs';

export { PAGES };
export const buildAll = (root) => buildAllLangs(root, ['en']);
export const staleFiles = (root) => staleFilesLangs(root, ['en']);

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    const here = dirname(fileURLToPath(import.meta.url));
    const args = [resolve(here, 'i18n-build-static.mjs'), '--lang', 'en', ...process.argv.slice(2).filter((a) => a === '--check')];
    process.exit(spawnSync(process.execPath, args, { stdio: 'inherit' }).status ?? 1);
}
