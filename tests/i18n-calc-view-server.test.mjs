// Контракт сервера для PR 1d: /api/calculate ДОДАЄ в результат поле view (структуровані дані для клієнта); усі старі поля відповіді
// (detailedRows[].name, tripVolumeText, rtInfoText, rtWarning, podachaText, fuelSummaryText, adblueSummaryText, warnings[].label, суми) — байт-у-байт як у main.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-role-key';
const calc = await import('../api/calculate.js');
const { SCENARIOS, runScenario } = await import('./helpers/calc-view-scenarios.mjs');
const golden = JSON.parse(readFileSync(new URL('./fixtures/i18n-calc-view-uk-golden.json', import.meta.url), 'utf8'));

const ROW_KEYS = ['fuel', 'adblue', 'crew', 'maintenance', 'extras', 'fact_extra', 'overhead', 'amort', 'taxes'];

test('uk-golden з main: усі сценарії є, старі поля результату не змінились (результат без view збігається зі знімком)', async () => {
    const names = Object.keys(SCENARIOS);
    assert.ok(names.length >= 28, 'сценаріїв: ' + names.length);
    assert.deepEqual(Object.keys(golden).sort(), names.sort());
    for (const name of names) {
        const now = await runScenario(calc, SCENARIOS[name]);
        const { view, ...rest } = JSON.parse(JSON.stringify(now));
        assert.ok(view, name + ': є view');
        assert.deepEqual(rest, golden[name].result, name + ': старі поля без змін');
    }
});

test('view: рядки розбивки збігаються з detailedRows (порядок, значення), ключі й прапорці стабільні', async () => {
    for (const name of Object.keys(SCENARIOS)) {
        const r = JSON.parse(JSON.stringify(await runScenario(calc, SCENARIOS[name])));
        assert.equal(r.view.rows.length, r.detailedRows.length, name);
        r.view.rows.forEach((row, i) => {
            assert.ok(ROW_KEYS.includes(row.key), name + ': ключ ' + row.key);
            assert.equal(row.val, r.detailedRows[i].val, name + ' ' + row.key);
            assert.equal(typeof row.flags, 'object');
        });
        assert.deepEqual(r.view.warnings, r.warnings.map((w) => w.key), name + ': ключі попереджень');
        assert.equal(r.view.adblue.used === false, /не використовується/.test(r.adblueSummaryText), name);
    }
    const r = (n) => runScenario(calc, SCENARIOS[n]).then((x) => JSON.parse(JSON.stringify(x)));
    assert.deepEqual((await r('refrigerator')).view.rows[0], { key: 'fuel', flags: { ref: true }, val: (await r('refrigerator')).detailedRows[0].val });
    assert.deepEqual((await r('tanker_wash')).view.rows.find((x) => x.key === 'maintenance').flags, { wash: true });
    assert.deepEqual((await r('adblue_off')).view.rows.find((x) => x.key === 'adblue').flags, { disabled: true });
    assert.ok((await r('fact_extra')).view.rows.some((x) => x.key === 'fact_extra'));
    assert.ok((await r('extras')).view.rows.some((x) => x.key === 'extras'));
    assert.ok(!(await r('golden_0')).view.rows.some((x) => x.key === 'extras'));
});

test('view: обсяг, зворотний вантаж, подача, пальне — числа ті самі, що в серверних текстах', async () => {
    const r = async (n) => JSON.parse(JSON.stringify(await runScenario(calc, SCENARIOS[n])));
    const one = await r('one_off');
    assert.equal(one.view.volume.kind, 'one_off');
    assert.equal(one.tripVolumeText, `Об'єм разового рейсу: ${one.view.volume.volume.toFixed(1)} т (${one.view.volume.carsCount} авто по ${one.view.volume.normWeight} т)`);
    const exp = await r('golden_0');
    assert.equal(exp.view.volume.kind, 'export');
    assert.equal(exp.tripVolumeText, `Об'єм вивозу: ${exp.view.volume.tripsCount} ходок (${exp.view.volume.volume} т)`);
    const rt = await r('round_trip_warning');
    assert.equal(rt.view.rtInfo.kind, 'round_trip');
    assert.ok(rt.view.rtInfo.warning && rt.rtWarning);
    assert.equal(rt.view.volume.roundTrip.used, rt.view.rtInfo.used);
    assert.equal((await r('round_trip')).view.rtInfo.warning, undefined);
    assert.equal((await r('fact_extra')).view.rtInfo.kind, 'available_unused');
    assert.equal(exp.view.podacha, null);
    const pod = await r('podacha');
    assert.deepEqual([pod.view.podacha.cost, pod.view.podacha.km], [Number(/(\d+) грн \((\d+) км\)/.exec(pod.podachaText)[1]), Number(/(\d+) грн \((\d+) км\)/.exec(pod.podachaText)[2])]);
    assert.equal(pod.fuelSummaryText, `⛽ Пальне: заг. пробіг ${pod.view.fuel.km} км | Витрати: ${pod.view.fuel.cost} грн`);
});

test('view для кількох авто: підписи й тонни як є, розкладено / кругорейс / «Використано», км пального = значення, яке дає регулярка серверного тексту', async () => {
    const r = async (n) => JSON.parse(JSON.stringify(await runScenario(calc, SCENARIOS[n])));
    for (const name of Object.keys(SCENARIOS).filter((n) => n.startsWith('vehicles_'))) {
        const x = await r(name);
        assert.equal(x.view.volume.kind, 'vehicles', name);
        assert.equal(x.view.fuel.kind, 'vehicles', name);
        const m = /пробіг (\d+) км/.exec(x.fuelSummaryText);
        assert.equal(x.view.fuel.km, Number(m[1]), name + ': км з view = км з тексту');
        assert.equal(x.view.fuel.count, x.vehicleBreakdown.length, name);
        assert.deepEqual(x.view.volume.vehicles.map((v) => v.label), x.vehicleBreakdown.map((v) => (v.label === 'Авто' ? '' : v.label)), name);
    }
    const na = await r('vehicles_not_assigned');
    assert.ok(na.view.volume.contract, 'розкладено X з Y');
    assert.match(na.tripVolumeText, /розкладено 60 з 100 т/);
    assert.equal(na.view.volume.contract.contract, 100);
    const rt = await r('vehicles_round_trip_warning');
    assert.equal(rt.view.rtInfo.kind, 'vehicles_round_trip');
    assert.ok(rt.view.rtInfo.warning);
    assert.equal(rt.view.volume.roundTripTons, 84);
    assert.equal((await r('vehicles_round_trip')).view.rtInfo.warning, undefined);
    const v2 = await r('vehicles_2');
    assert.equal(Boolean(v2.view.rtInfo), v2.rtInfoText !== '', 'rtInfo є тоді й лише тоді, коли є старий текст');
    assert.equal(v2.view.rtInfo.kind, 'vehicles_plain');
    const html = await r('vehicles_html_label');
    assert.equal(html.view.volume.vehicles[0].label, '<b>AA1</b>', 'підпис авто — дані користувача, як є');
    assert.equal((await r('vehicles_empty_label')).view.volume.vehicles[0].label, '');
    assert.equal((await r('vehicles_one_off')).view.volume.kind, 'vehicles');
});

test('view адитивний: клієнт без view працює як раніше; ключі view не потрапляють у збережений snapshot і в approved-результати', () => {
    const team = readFileSync(new URL('../api/team.js', import.meta.url), 'utf8');
    assert.equal(/\bview\b/.test(team.slice(team.indexOf('APPROVED_RESULT_KEYS'), team.indexOf('APPROVED_RESULT_KEYS') + 600)), false);
});
