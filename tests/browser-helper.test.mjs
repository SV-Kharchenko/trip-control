// Хелпер браузерних тестів: importPackage резолвить пакет спершу від каталогу пакета, що викликає, потім від кореня репо.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { importPackage } from './helpers/browser.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'tc-import-'));
after(() => rmSync(tmp, { recursive: true, force: true }));

function fakePackage(dir, name, marker) {
    const pkg = join(dir, 'node_modules', name);
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name, version: '1.0.0', main: 'index.js' }));
    writeFileSync(join(pkg, 'index.js'), 'module.exports = { marker: ' + JSON.stringify(marker) + ' };');
}

test('importPackage: пакет, встановлений лише в каталозі пакета, що викликає (як apps/kontrol-plus), знаходиться', async () => {
    const app = join(tmp, 'app');
    mkdirSync(app, { recursive: true });
    fakePackage(app, 'tc-only-in-app', 'app');
    const mod = await importPackage('tc-only-in-app', [app]);
    assert.equal(mod.marker, 'app');
    assert.equal(await importPackage('tc-only-in-app', []), null, 'від кореня репо його не видно');
});

test('importPackage: пакет з каталогу виклику має пріоритет, а за його відсутності береться з кореня репо', async () => {
    const rootCopy = join(ROOT, 'node_modules', 'playwright-core');
    const fromRoot = await importPackage('playwright-core', [join(tmp, 'empty')]);
    assert.ok(fromRoot && fromRoot.chromium, 'корінь (' + rootCopy + ') — запасний варіант');
    const app = join(tmp, 'app2');
    mkdirSync(app, { recursive: true });
    fakePackage(app, 'playwright-core', 'local');
    assert.equal((await importPackage('playwright-core', [app])).marker, 'local', 'спершу пакет, що викликає');
});

test('importPackage: playwright-core і esbuild резолвляться з кореня й з apps/kontrol-plus', async () => {
    for (const dir of [ROOT, join(ROOT, 'apps', 'kontrol-plus')]) {
        const pw = await importPackage('playwright-core', [dir]);
        assert.ok(pw && pw.chromium, 'playwright-core від ' + dir);
    }
    const esbuild = await importPackage('esbuild', [join(ROOT, 'apps', 'kontrol-plus')]);
    assert.equal(typeof esbuild.build, 'function', 'esbuild від apps/kontrol-plus');
});

test('importPackage: неіснуючий пакет → null (тест пропуститься, а не впаде)', async () => {
    assert.equal(await importPackage('tc-no-such-package-xyz', [tmp]), null);
});
