// ru-3a: російська стала повною мовою: ru у LANGS (assets/i18n/i18n.js), є всі чотири словники (common, site, app, kp), PARTIAL_LANGS порожній.
// Механізм PARTIAL_LANGS лишається для наступних мов (мова з теками словників, але ще не в LANGS). Тут перевіряємо: ru вимагається повністю, uk і en не послаблені.
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PARTIAL_LANGS, check, liveLangCodes } from '../scripts/i18n-check.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

function sandbox() {
    const root = mkdtempSync(join(tmpdir(), 'tc-ru-full-'));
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

test('ru-3a: ru у LANGS, PARTIAL_LANGS порожній, є всі словники ru — i18n:check без помилок', () => {
    assert.deepEqual(JSON.parse(JSON.stringify(PARTIAL_LANGS)), {}, 'частково готових мов немає');
    assert.deepEqual(liveLangCodes(ROOT), ['uk', 'en', 'ru']);
    for (const ns of ['common', 'site', 'kp', 'app']) assert.ok(existsSync(join(ROOT, 'assets/i18n/ru/' + ns + '.js')), 'ru/' + ns + '.js');
    assert.ok(existsSync(join(ROOT, 'lib/i18n/ru.js')), 'lib/i18n/ru.js');
    assert.deepEqual(check(ROOT).errors, []);
});

test('ru-3a: пропущений ключ у будь-якому ru-словнику (common, site, kp, app) — помилка', () => {
    const root = sandbox();
    try {
        for (const ns of ['common', 'site', 'kp', 'app']) {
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

test('ru-3a: uk і en не послаблені — відсутній ключ у en/site, en/kp або en/app є помилкою', () => {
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

test('ru-3a: українська літера в ru-словнику — помилка', () => {
    const root = sandbox();
    try {
        const file = join(root, 'assets/i18n/ru/common.js');
        const src = readFileSync(file, 'utf8');
        writeFileSync(file, src.replace('"Директор"', '"Директор і"'));
        assert.ok(check(root).errors.some((e) => e.includes('[ru]') && /і|укра/i.test(e)), 'літера і в ru');
    } finally { rmSync(root, { recursive: true, force: true }); }
});

test('ru-3a: запис ru у PARTIAL_LANGS при ru у LANGS — помилка (механізм не послаблює живу мову)', () => {
    const root = sandbox();
    try {
        const p = join(root, 'scripts/i18n-check.mjs');
        const src = readFileSync(p, 'utf8');
        assert.ok(/export const PARTIAL_LANGS = \{\};/.test(src));
        writeFileSync(p, src.replace('export const PARTIAL_LANGS = {};', "export const PARTIAL_LANGS = { ru: { pending: ['site'] } };"));
        return import(new URL('file:///' + p.replace(/\\/g, '/') + '?t=' + Date.now())).then((m) => {
            const errors = m.check(root).errors;
            assert.ok(errors.some((e) => e.includes('PARTIAL_LANGS')), 'ru у PARTIAL_LANGS при ru у LANGS — помилка');
        });
    } finally { /* тека прибирається нижче */ }
});
