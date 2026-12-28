import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkKp } from '../../../scripts/i18n-check.mjs';
import { BRAND_UK } from '../../../scripts/i18n-server-check.mjs';
import { KP_INTERNAL_MARKER, KP_SCOPE, KP_SRC } from '../../../scripts/i18n-kp-scope.mjs';
import { createBrowserFixture } from '../../../tests/helpers/browser.mjs';
import { kpOpen } from './helpers/kp-app.mjs';
import { snapshot2c1 } from './helpers/kp-2c1-screens.mjs';
import { gpsProblemText, kindName } from '../src/lib/gps-catalog.js';
import { GPS_MESSAGES } from '../lib/gps/errors.js';
import { KINDS, KIND_LABELS } from '../lib/gps/kind.js';

const fixture = createBrowserFixture({ bundled: true });
before(() => fixture.warmUp());
after(() => fixture.close());

test('uk: типи юнітів і помилки Wialon — ті самі тексти, що на сервері', () => {
    for (const kind of KINDS) assert.equal(kindName(kind), KIND_LABELS[kind], kind);
    for (const [code, text] of Object.entries(GPS_MESSAGES)) assert.equal(gpsProblemText(code), text, code);
});

test('храповик: суперадмінка — у списку internal (тільки uk), маркер обовʼязковий, tr() заборонено', () => {
    assert.deepEqual(KP_SCOPE.internal, ['lib/sa-activity.js', 'lib/superadmin.js', 'views/superadmin/activity.js', 'views/superadmin/index.js']);
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kp-scope-'));
    try {
        const src = path.join(root, KP_SRC);
        fs.cpSync(fileURLToPath(new URL('../src', import.meta.url)), src, { recursive: true });
        assert.deepEqual(checkKp(root), []);
        const noMarker = path.join(src, 'lib/superadmin.js');
        fs.writeFileSync(noMarker, fs.readFileSync(noMarker, 'utf8').replace(KP_INTERNAL_MARKER, ''));
        fs.appendFileSync(path.join(src, 'lib/sa-activity.js'), "\nexport const x = () => tr('kpa.x', 'Тест');\n");
        const text = checkKp(root).join('\n');
        assert.match(text, /lib\/superadmin\.js: внутрішній інструмент без маркера/);
        assert.match(text, /lib\/sa-activity\.js: внутрішній інструмент не перекладається/);
    } finally {
        fs.rmSync(root, { recursive: true, force: true });
    }
});

// Дані користувача з фікстур і значення типів причепа, що зберігаються в БД, — не перекладаються.
const USER_DATA = /ФОП Шевченко Тарас Григорович|ТОВ «Агросвіт»|Київ → Одеса|Р-\d+|Логіст [АБВ]|<option value="(зерновоз|рефрижератор|тент|цистерна)">/g;
const CYR = /[А-Яа-яЇїІіЄєҐґ]/;

test('en: дашборд, автопарк, водії, GPS, статистика, звіт — англійською; CSV звіту — українською', async (t) => {
    const page = await kpOpen(fixture, { lang: 'en', timezone: 'Europe/Kyiv' });
    if (!page) { t.skip('no playwright-core / Chromium'); return; }
    try {
        const out = await snapshot2c1(page);
        for (const [name, lines] of Object.entries(out)) {
            // messages — значення чистих функцій, серед них навмисно українські (CSV, дані для експорту): перевіряються окремо.
            if (name === 'messages') continue;
            assert.deepEqual(lines.map((l) => l.replace(USER_DATA, '').split(BRAND_UK).join('')).filter((l) => CYR.test(l)), [], name);
        }
        const has = (name, ...words) => { for (const word of words) assert.ok(out[name].join('\n').includes(word), name + ': ' + word); };
        has('dash', 'Dashboard', 'Revenue by day', '396,000 ₴', 'Overdue payments');
        has('cars', 'Fleet', 'Plate number', 'Next maintenance');
        has('stats', '1,250 km', '51.2 UAH/km', 'Revenue and profit by month');
        has('report', 'Plan vs actual', 'Export CSV', '-31,131 ₴');
        has('gps', '62 km/h', 'Truck / tractor unit', 'on the map: 2 of 3');

        const csv = out.messages.find((l) => l.startsWith('csv: '));
        for (const word of ['Логісти;', 'Рейси з фактом: Відхилення', 'Разом;']) assert.ok(csv.includes(word), word + ' | ' + csv);
        assert.ok(csv.includes('-219,9'), 'десяткова кома в експорті лишається');
        assert.deepEqual(page.errors, []);
    } finally {
        await page.close();
    }
});
