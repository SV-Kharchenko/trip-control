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
        else if (name.endsWith('.js')) out.push(rel);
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
const BASELINE = { untranslated: 0, ignoredRegionLines: 194, keepLines: 41 }; // фактичні значення на кінець 1c: лише спадають
     ignoredRegionLines: 100000, keepLines: 100000 };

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
