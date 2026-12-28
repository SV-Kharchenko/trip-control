// Бренд «Агроконтроль» в en: єдиний дозволений кириличний токен; будь-яка інша кирилиця в en досі заборонена.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BRAND_UK, langRules } from '../scripts/i18n-server-check.mjs';

const violations = (code, text) => langRules(code).forbidden.filter(([re]) => re.test(text)).length;

test('en: «Агроконтроль» проходить перевірку кирилиці', () => {
    assert.equal(BRAND_UK, 'Агроконтроль');
    assert.equal(violations('en', 'Telematics (Агроконтроль)'), 0);
    assert.equal(violations('en', 'Агроконтроль (soon) — Агроконтроль API'), 0);
});

test('en: інша кирилиця досі падає, навіть поруч із брендом', () => {
    assert.ok(violations('en', 'Телематика') > 0);
    assert.ok(violations('en', 'Агроконтроль телематика') > 0);
    assert.ok(violations('en', 'Агроконтрол') > 0, 'неточний токен не дозволений');
    assert.ok(violations('en', 'агроконтроль') > 0, 'регістр має значення');
});
