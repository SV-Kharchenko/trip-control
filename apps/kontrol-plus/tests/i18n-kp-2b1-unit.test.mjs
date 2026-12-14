// Фаза 2b-1 без браузера: формати uk / en, множина, відповіді підписання договору.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const fmt = await import('../src/lib/format.js');
const { trn } = await import('../src/lib/i18n.js');
const { signErrorText, contractLabelUk } = await import('../src/lib/contracts.js');

// en: замінник TcI18n зі справжнім словником en/kp.js (locale en-GB, як у рантаймі); uk — без TcI18n.
let dict = {};
vm.runInNewContext(readFileSync(new URL('../../../assets/i18n/en/kp.js', import.meta.url), 'utf8'), { TcI18n: { register: (lang, ns, entries) => { dict = entries; } } });
const fill = (text, params) => text.replace(/\{(\w+)\}/g, (all, name) => (params && params[name] !== undefined ? String(params[name]) : all));
const english = {
    t: (key, uk, params) => fill(dict[key] ?? uk, params),
    plural: (key, n, forms, params) => fill(dict[key][new Intl.PluralRules('en-GB').select(n)], { ...params, n }),
    locale: () => 'en-GB',
};

async function withEnglish(fn) {
    globalThis.TcI18n = english;
    try { await fn(); } finally { delete globalThis.TcI18n; }
}

test('format.js: uk — як раніше; en — Intl en-GB, валюта лишається ₴; документи (fmtDate) завжди uk', async () => {
    const uk = () => [fmt.fmtMoney(1234567), fmt.fmtMoneyCents(1234.5), fmt.fmtNumber(1234.56), fmt.fmtPct(5.5), fmt.fmtUiDate('2026-11-03'), fmt.fmtDate('2026-11-03')].map((v) => v.replace(/\s/g, ' ')); // Intl uk ставить нерозривні пробіли
    const base = uk();
    assert.deepEqual(base, ['1 234 567 ₴', '1 234,50 ₴', '1 234,6', '+5,5%', '03.11.2026', '03.11.2026']);
    await withEnglish(() => {
        assert.deepEqual(uk(), ['1,234,567 ₴', '1,234.50 ₴', '1,234.6', '+5.5%', '03/11/2026', '03.11.2026']);
        assert.equal(fmt.STATUS_LABELS.accepted, 'Accepted');
        assert.equal(contractLabelUk({ number: '7', contract_date: '2026-01-15' }), 'Договір № 7 від 15.01.2026');
    });
    assert.equal(fmt.STATUS_LABELS.accepted, 'Прийнято');
});

test('множина: uk — форми з коду, en — зі словника', async () => {
    const forms = { one: '{n} дн.', few: '{n} дн.', many: '{n} дн.', other: '{n} дн.' };
    assert.equal(trn('kpa.client.days', 1, forms), '1 дн.');
    await withEnglish(() => {
        assert.equal(trn('kpa.client.days', 1, forms), '1 day');
        assert.equal(trn('kpa.client.days', 5, forms), '5 days');
    });
});

test('підписання договору: uk — текст сервера, en — за кодом відповіді', async () => {
    const out = { code: 'CONTRACT_LOCKED', error: 'Договір уже підписано.' };
    assert.equal(signErrorText(out, 'x'), 'Договір уже підписано.');
    await withEnglish(() => {
        assert.equal(signErrorText(out, 'x'), 'The contract is already signed.');
        assert.equal(signErrorText({ code: 'SOMETHING_NEW', error: 'щось' }, 'The action failed.'), 'The action failed.');
        assert.equal(signErrorText({ network: true, error: 'No connection' }, 'x'), 'No connection');
    });
});
