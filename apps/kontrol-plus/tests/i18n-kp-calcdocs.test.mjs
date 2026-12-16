// Модалка «Документи заявки» (Контроль+): інтерфейс англійською, перемальовується при зміні мови, поки модалка відкрита; самі документи (номери, дати) — дані.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { closeDocs, docButtons, modalSnapshot, openCalcPage, openDocs } from './helpers/calc-docs.mjs';

const golden = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/calc-docs-uk-golden.json'), 'utf8'));
const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());
// Дані: міста маршруту й номери документів (ПЛ-77, А-15, Р-9 — позначення користувача), а не підписи інтерфейсу.
const DATA = /Умань|Ізмаїл|ПЛ-77|А-15|Р-9/g;
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const setLang = async (page, lang) => { await page.evaluate((l) => TcI18n.setLang(l, { explicit: true, noUrl: true }), lang); await page.waitForFunction((l) => document.documentElement.lang === l, lang); await page.waitForTimeout(400); };

test('Контроль+: модалка документів відкрита, мову змінено на en → англійський інтерфейс без кирилиці; назад на uk — рівно еталон', async (t) => {
    const page = await openCalcPage(fixture, null);
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        await openDocs(page, 'full');
        await setLang(page, 'en');
        const en = await modalSnapshot(page);
        assert.equal(CYR.test(en.replace(DATA, '')), false, en);
        assert.match(en, /Request documents: /);
        assert.match(en, /Waybill \(TTN\) No\. 000123 dated 2026-11-03 — Issued/);
        assert.match(en, /Trip sheet No\. .* — Issued/);
        assert.match(en, /Invoice No\. .* — Voided/);
        assert.match(en, />Close</);
        assert.match(en, />Cancel</);
        await setLang(page, 'uk');
        assert.equal(await modalSnapshot(page), golden.full.modal);
        await closeDocs(page);
    } finally { await page.close(); }
});

test('Контроль+: відкрито англійською — модалка, порожній стан, тост помилки й кнопки рядка історії англійською', async (t) => {
    const page = await openCalcPage(fixture, 'en');
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const buttons = await docButtons(page);
        assert.equal(CYR.test(buttons), false, buttons);
        const empty = await openDocs(page, 'empty');
        const modal = await modalSnapshot(page);
        assert.equal(CYR.test(modal.replace(DATA, '')), false, modal);
        assert.match(modal, /No documents yet\./);
        await closeDocs(page);
        const failed = await openDocs(page, 'failed');
        assert.deepEqual(failed.toasts, ['Could not load the request documents.']);
        assert.equal(empty.toasts.length, 0);
        await setLang(page, 'uk');
        const uk = await openDocs(page, 'empty');
        assert.equal(await modalSnapshot(page), golden.empty.modal);
        assert.deepEqual(uk.toasts, golden.empty.toasts);
        await closeDocs(page);
    } finally { await page.close(); }
});
