// Храповик серверних текстів (PR 1c): рядки з кирилицею в api/** і lib/** (без коментарів), яких не покрито ключем srv.*
// (поруч у рядку є { key: 'srv.…' } / serverT / serverPlural / t('srv.…')) і які не позначені маркерами:
//   // i18n-uk-source:start <причина> … // i18n-uk-source:end   (регіон: внутрішній канал власника, Контроль+, Park-Control, канон у даних…)
//   // i18n-keep: <причина>                                      (одиничний рядок; у кінці рядка або окремим рядком над ним)
// BASELINE неперекладених = 0; ignoredRegionLines і keepLines можуть лише спадати.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CYR = /[А-Яа-яІіЇїЄєҐґ]/;
const TRANSLATED = /srv\.(?:err|mail|field)\.|serverT\(|serverPlural\(/;

function files(dir) {
    const out = [];
    for (const name of readdirSync(join(ROOT, dir))) {
        const rel = dir + '/' + name;
        if (statSync(join(ROOT, rel)).isDirectory()) out.push(...files(rel));
        else if (name.endsWith('.js') && rel !== 'lib/i18n/ru.js') out.push(rel); // ru.js — словник перекладу (як en.js, лише з кирилицею), а не український текст без ключа
    }
    return out;
}

// Код рядка без коментарів (// … поза лапками, /* … */ у межах рядка; багаторядкові /* */ — станом).
function stripComments(line, st) {
    let out = '', q = null;
    for (let i = 0; i < line.length; i++) {
        const c = line[i], n = line[i + 1];
        if (st.block) { if (c === '*' && n === '/') { st.block = false; i++; } continue; }
        if (q) { out += c; if (c === '\\') { out += line[i + 1] || ''; i++; } else if (c === q) q = null; continue; }
        if (c === '/' && n === '/') break;
        if (c === '/' && n === '*') { st.block = true; i++; continue; }
        if (c === "'" || c === '"' || c === '`') { q = c; out += c; continue; }
        out += c;
    }
    return out;
}

export function analyzeServer() {
    const res = { untranslated: [], ignoredRegionLines: 0, keepLines: 0, errors: [], perFile: {} };
    for (const file of [...files('api'), ...files('lib')]) {
        const st = { block: false };
        let region = null, keepNext = false;
        readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n').split('\n').forEach((line, idx) => {
            const no = idx + 1;
            const start = /i18n-uk-source:start(?:\s+(.*))?$/.exec(line);
            if (start) {
                if (region) res.errors.push(file + ':' + no + ': вкладений start');
                else if (!start[1] || start[1].trim().length < 8) res.errors.push(file + ':' + no + ': start без причини');
                else region = no;
                return;
            }
            if (/i18n-uk-source:end/.test(line)) { if (!region) res.errors.push(file + ':' + no + ': end без start'); region = null; return; }
            const keep = /i18n-keep:(?:\s*(.*))?$/.exec(line);
            if (keep && (!keep[1] || keep[1].trim().length < 4)) res.errors.push(file + ':' + no + ': i18n-keep без причини');
            if (keep && /^\s*\/\//.test(line)) { keepNext = true; return; }
            const keepHere = !!keep || keepNext;
            keepNext = false;
            const code = stripComments(line, st);
            // Рядок покрито, якщо в коді є ключ / serverT, або в кінці рядка тег «// srv.<ключ>» (зворотний пошук за UK_BODIES)
            if (!CYR.test(code) || TRANSLATED.test(code) || /\/\/ srv\.(?:err|mail|field)\.[\w.]+\s*$/.test(line)) return;
            if (region) { res.ignoredRegionLines++; res.perFile[file] = (res.perFile[file] || 0) + 1; return; }
            if (keepHere) { res.keepLines++; return; }
            res.untranslated.push(file + ':' + no + ': ' + line.trim().slice(0, 140));
        });
        if (region) res.errors.push(file + ': start з рядка ' + region + ' не закритий');
    }
    return res;
}
const R = analyzeServer();

// Орієнтир за регіонами ≈ 200–230 рядків (Telegram, адмін, Park-Control, kp-lead-mail, текст результату calculate, домени).
const BASELINE = { untranslated: 0, ignoredRegionLines: 194, keepLines: 43 }; // фактичні значення на кінець 1c: лише спадають

test('сервер: маркери парні, не вкладені, з причиною', () => {
    assert.deepEqual(R.errors, []);
});

test('сервер: українського тексту без ключа srv.* і без маркера немає', () => {
    assert.ok(R.untranslated.length <= BASELINE.untranslated, R.untranslated.length + ' рядків:\n' + R.untranslated.slice(0, 40).join('\n'));
});

test('сервер: марковані рядки (регіони, keep) не зростають', () => {
    assert.ok(R.ignoredRegionLines <= BASELINE.ignoredRegionLines, 'регіони: ' + R.ignoredRegionLines);
    assert.ok(R.keepLines <= BASELINE.keepLines, 'keep: ' + R.keepLines);
});

test('діагностика: поточні рівні', () => {
    console.log('# server-coverage', JSON.stringify({ untranslated: R.untranslated.length, ignoredRegionLines: R.ignoredRegionLines, keepLines: R.keepLines }));
    if (process.env.COV_DUMP) {
        for (const l of R.untranslated) console.log('# bad ' + l);
        for (const [f, n] of Object.entries(R.perFile)) console.log('# region ' + f + ' ' + n);
    }
});

// Тег «// srv.<ключ>» у кінці рядка не декоративний: ключ має бути відомим механізму локалізації, а рядок — містити відповідний український текст.
// Ключ з UK_BODIES → у рядку його точний текст; srv.field.* → мітка з UK_FIELDS; інші (параметричні й HttpError-ключі) → є в en-словнику, і рядок має кирилицю.
test('сервер: кожен тег «// srv.<ключ>» має ключ у UK_BODIES / UK_FIELDS / en-словнику і відповідний український текст у рядку', async () => {
    const { UK_BODIES, UK_FIELDS } = await import('../lib/i18n/uk-bodies.js');
    const { default: EN } = await import('../lib/i18n/en.js');
    const problems = [];
    let tags = 0;
    for (const file of [...files('api'), ...files('lib')]) {
        readFileSync(join(ROOT, file), 'utf8').replace(/\r\n/g, '\n').split('\n').forEach((line, idx) => {
            const m = /\/\/ (srv\.(?:err|mail|field)\.[\w.]+)\s*$/.exec(line);
            if (!m) return;
            tags += 1;
            const key = m[1], where = file + ':' + (idx + 1) + ' ' + key;
            const code = line.slice(0, m.index);
            if (UK_BODIES[key]) { if (!code.includes(UK_BODIES[key])) problems.push(where + ': у рядку немає тексту «' + UK_BODIES[key] + '»'); return; }
            if (key.startsWith('srv.field.')) {
                const label = UK_FIELDS[key.slice('srv.field.'.length)];
                if (!label) problems.push(where + ': немає в UK_FIELDS');
                else if (!code.includes(label)) problems.push(where + ': у рядку немає мітки «' + label + '»');
                return;
            }
            // Параметричні відповіді (PARAMETRIC / fields) або рядок, що сам несе ключ в HttpError ({ key: '…' }); решта мусить бути в UK_BODIES
            const PARAM = ['srv.err.poi.too_many_points', 'srv.err.calc.demo_limit', 'srv.err.calc.fill_in', 'srv.err.calc.fact_check'];
            const carriesKey = code.includes("key: '" + key + "'");
            if (!(key in EN)) problems.push(where + ': ключа немає в en-словнику');
            else if (!PARAM.includes(key) && !carriesKey) problems.push(where + ': ключ не в UK_BODIES і не параметричний: відповідь не локалізується за текстом');
            else if (!CYR.test(code)) problems.push(where + ': у рядку немає українського тексту');
        });
    }
    assert.ok(tags > 50, 'знайдено тегів: ' + tags);
    assert.deepEqual(problems, []);
});
