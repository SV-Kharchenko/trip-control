// ru-2: російська — «частково готова» мова для npm run i18n:check, доки в неї немає ru/site.js і рядка в LANGS (ru-3).
// Повнота common / kp / app обов'язкова вже зараз; для uk і en перевірка не послаблена; після ru-3 (ru у LANGS) ru стає повністю обов'язковою.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PARTIAL_LANGS, check, liveLangCodes } from '../scripts/i18n-check.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function sandbox() {
    const root = mkdtempSync(join(tmpdir(), 'tc-ru-partial-'));
    for (const rel of ['assets', 'lib', 'landing', 'apps/kontrol-plus/src', 'scripts']) cpSync(join(ROOT, rel), join(root, rel), { recursive: true });
    for (const f of ['index.html', '404.html', 'offline.html', 'package.json']) if (existsSync(join(ROOT, f))) cpSync(join(ROOT, f), join(root, f));
    return root;
}
// Прибирає з файла словника рядок(и) ключа.
const dropKey = (root, file, key) => {
    const p = join(root, file);
    const before = readFileSync(p, 'utf8');
    const after = before.split('\n').filter((l) => !l.trimStart().startsWith(JSON.stringify(key) + ':')).join('\n');
    assert.notEqual(after, before, key + ' є у ' + file);
    writeFileSync(p, after);
};
const firstKey = (file) => /^\s*"([^"]+)":/m.exec(readFileSync(join(ROOT, file), 'utf8'))[1];

test('ru частково готова: PARTIAL_LANGS = { ru: { pending: [site] } }, ru у LANGS ще немає, ru/site.js ще немає — i18n:check без помилок', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(PARTIAL_LANGS)), { ru: { pending: ['site'] } });
    assert.deepEqual(liveLangCodes(ROOT), ['uk', 'en']);
    for (const ns of ['common', 'kp', 'app']) assert.ok(existsSync(join(ROOT, 'assets/i18n/ru/' + ns + '.js')), 'ru/' + ns + '.js');
    assert.equal(existsSync(join(ROOT, 'assets/i18n/ru/site.js')), false, 'ru/site.js — у ru-3');
    assert.deepEqual(check(ROOT).errors, []);
});

test('ru частково готова: пропущений ключ у ru/common, ru/kp або ru/app — помилка (повнота обов’язкова вже зараз)', () => {
    const root = sandbox();
    try {
        for (const ns of ['common', 'kp', 'app']) {
            const file = 'assets/i18n/ru/' + ns + '.js';
            const key = firstKey(file);
            const copy = readFileSync(join(root, file), 'utf8');
            dropKey(root, file, key);
            const errors = check(root).errors;
            assert.ok(errors.some((e) => e.includes('[ru]') && e.includes(key)), ns + ': ' + key + ' → ' + errors.slice(0, 2).join(' | '));
            writeFileSync(join(root, file), copy);
        }
        assert.deepEqual(check(root).errors, []);
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('ru частково готова: uk і en не послаблені — відсутній ключ у en/site, en/kp або en/app є помилкою', () => {
    const root = sandbox();
    try {
        for (const ns of ['site', 'kp', 'app']) {
            const file = 'assets/i18n/en/' + ns + '.js';
            const key = firstKey(file);
            const copy = readFileSync(join(root, file), 'utf8');
            dropKey(root, file, key);
            const errors = check(root).errors;
            assert.ok(errors.some((e) => e.includes('[en]') && e.includes(key)), ns + ': ' + key);
            writeFileSync(join(root, file), copy);
        }
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('ru частково готова: українська літера в ru-словнику — як і раніше помилка', () => {
    const root = sandbox();
    try {
        // Українська літера в ru-словнику — як і раніше помилка.
        const file = join(root, 'assets/i18n/ru/common.js');
        const src = readFileSync(file, 'utf8');
        writeFileSync(file, src.replace('"Директор"', '"Директор і"'));
        assert.ok(check(root).errors.some((e) => e.includes('[ru]') && /і|укра/i.test(e)), 'літера і в ru');
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('TODO ru-3: коли ru потрапляє в LANGS, запис у PARTIAL_LANGS — помилка, а відсутній ru/site.js — помилки «немає перекладу» (ru стає повністю обов’язковою)', () => {
    const root = sandbox();
    try {
        const p = join(root, 'assets/i18n/i18n.js');
        const src = readFileSync(p, 'utf8');
        const row = "{ code: 'en', native: 'English', short: 'EN', intl: 'en-GB', og: 'en_US' }";
        assert.ok(src.includes(row));
        writeFileSync(p, src.replace(row, row + ",\n        { code: 'ru', native: 'Русский', short: 'RU', intl: 'ru-RU', og: 'ru_RU' }"));
        const errors = check(root).errors;
        assert.ok(errors.some((e) => e.includes('PARTIAL_LANGS')), 'запис ru у PARTIAL_LANGS після ru-3 треба прибрати');
        assert.ok(errors.some((e) => e.includes('[ru]') && /site\./.test(e)), 'без ru/site.js — немає перекладу site.*');
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('у scripts/i18n-check.mjs лишено TODO(ru-3) про прибирання ru з PARTIAL_LANGS', () => {
    assert.match(readFileSync(join(ROOT, 'scripts/i18n-check.mjs'), 'utf8'), /TODO\(ru-3\)/);
});
