// Статичний аналіз класу помилок «вузол створено JS один раз, перекладений текст поставлено напряму, а при зміні мови його ніхто не перемальовує».
// Код спершу проходить esbuild.transform (коментарі зникають, формат однаковий, вирази однорядкові), потім «сліпиться»: вміст рядків і шаблонів замінюється пробілами
// (код у ${…} лишається), тож імена у коментарях і рядках не вважаються викликами.
import { fileURLToPath } from 'node:url';
import { importPackage } from './browser.mjs';

// esbuild встановлений у apps/kontrol-plus (devDependencies); корінь його не має.
const esbuild = await importPackage('esbuild', [fileURLToPath(new URL('../../apps/kontrol-plus', import.meta.url))]);
export const available = !!esbuild;

export function normalize(code) {
    return esbuild.transformSync(code, { loader: 'js', legalComments: 'none', charset: 'utf8', target: 'esnext' }).code;
}
// Заміна вмісту рядків і шаблонів пробілами зі збереженням довжини; код усередині ${…} лишається.
export function blank(code) {
    const out = code.split('');
    let i = 0;
    const n = code.length;
    const stack = []; // дужки ${ ... } у шаблонах
    function str(q) {
        i++;
        while (i < n && code[i] !== q) { if (code[i] === '\\') { out[i] = ' '; i++; } if (code[i] !== '\n') out[i] = ' '; i++; }
        i++;
    }
    function tpl() {
        i++;
        while (i < n && code[i] !== '`') {
            if (code[i] === '\\') { out[i] = ' '; i++; out[i] = ' '; i++; continue; }
            if (code[i] === '$' && code[i + 1] === '{') { i += 2; code2(1); continue; }
            if (code[i] !== '\n') out[i] = ' ';
            i++;
        }
        i++;
    }
    // літерал регулярного виразу: «/» після оператора, відкритої дужки або ключового слова (інакше це ділення)
    function regexAhead(at) {
        let j = at - 1;
        while (j >= 0 && /\s/.test(code[j])) j--;
        if (j < 0) return true;
        if (/[(,=:[!&|?{};+\-*%<>~^]/.test(code[j])) return true;
        return /(?:return|typeof|case|in|of|else|do)$/.test(code.slice(Math.max(0, j - 6), j + 1));
    }
    function regex() {
        i++;
        let cls = false;
        while (i < n && (cls || code[i] !== '/')) {
            if (code[i] === '\\') { out[i] = ' '; i++; } else if (code[i] === '[') cls = true; else if (code[i] === ']') cls = false;
            if (code[i] !== '\n') out[i] = ' ';
            i++;
        }
        i++;
    }
    // коментарі (esbuild лишає /* @__PURE__ */ і на кшталт) — теж у пробіли
    function comment() {
        const end = code[i + 1] === '/' ? code.indexOf('\n', i) : code.indexOf('*/', i + 2) + 2;
        const stop = end < i ? n : end;
        for (; i < stop; i++) if (code[i] !== '\n') out[i] = ' ';
    }
    function code2(depth) {
        while (i < n && depth > 0) {
            const c = code[i];
            if (c === '/' && (code[i + 1] === '/' || code[i + 1] === '*')) { comment(); continue; }
            if (c === '/' && regexAhead(i)) { regex(); continue; }
            if (c === "'" || c === '"') { str(c); continue; }
            if (c === '`') { tpl(); continue; }
            if (c === '{') depth++;
            else if (c === '}') { depth--; if (depth === 0) { i++; return; } }
            i++;
        }
    }
    while (i < n) {
        const c = code[i];
        if (c === '/' && (code[i + 1] === '/' || code[i + 1] === '*')) comment();
        else if (c === '/' && regexAhead(i)) regex();
        else if (c === "'" || c === '"') str(c);
        else if (c === '`') tpl();
        else i++;
    }
    return out.join('');
}

const TRANSLATE = /\b(?:TcI18n\.(?:t|tHtml|plural)|appLabel|appDaysWord|demoHintT|tr|trn)\s*\(/;
const SINK_PROP = /\.(?:textContent|innerText|innerHTML|placeholder|title|alt)\s*\+?=(?!=)/g;
const SINK_ATTR = /\.setAttribute\(\s*(['"])(?:aria-label|title|placeholder|alt|data-text)\1\s*,/g;

// Кінець виразу, що починається в позиції from: перший «;» або незакрита «)», «}», «]» на нульовій глибині.
function statementEnd(code, from) {
    let depth = 0;
    for (let i = from; i < code.length; i++) {
        const c = code[i];
        if (c === '(' || c === '{' || c === '[') depth++;
        else if (c === ')' || c === '}' || c === ']') { if (depth === 0) return i; depth--; }
        else if (c === ';' && depth === 0) return i;
        else if (c === '\n' && depth === 0 && /[)\]}'"`\w]\s*$/.test(code.slice(from, i)) && !/^\s*[+?:.|&,]/.test(code.slice(i + 1, i + 8))) return i;
    }
    return code.length;
}

// Розбиття на «функції» верхнього рівня (або рівня indent усередині IIFE). Повертає [{ name, from, to }] у координатах code.
export function splitFunctions(code, indent = 0) {
    const pad = ' '.repeat(indent);
    const re = new RegExp('^' + pad + '(?:export\\s+)?(?:async\\s+)?function\\s*\\*?\\s*([\\w$]+)\\s*\\(|^' + pad + '(?:export\\s+)?(?:const|let|var)\\s+([\\w$]+)\\s*=\\s*(?:async\\s*)?(?:\\([^)]*\\)|[\\w$]+)\\s*=>', 'gm');
    const out = [];
    let m;
    while ((m = re.exec(code))) {
        if (out.length) out[out.length - 1].to = m.index;
        out.push({ name: m[1] || m[2], from: m.index, to: code.length });
    }
    return out;
}

// Присвоєння перекладеного тексту вузлу в тілі функції: прямо, через змінну (const x = tr(...); el.textContent = x), у змінну на іншому рядку.
// helpers — імена функцій, що повертають перекладений текст.
export function findSinks(body, helpers = new Set()) {
    const blanked = blank(body);
    const translating = (expr) => TRANSLATE.test(expr) || [...helpers].some((h) => new RegExp('(?<![.\\w$])' + h + '\\s*\\(').test(expr));
    // змінні, у які записано переклад
    const tainted = new Set();
    for (const m of blanked.matchAll(/(?:\b(?:const|let|var)\s+)?([\w$]+)\s*=(?!=)\s*/g)) {
        const end = statementEnd(blanked, m.index + m[0].length);
        if (translating(blanked.slice(m.index + m[0].length, end)) && !/^(?:textContent|innerText|innerHTML|placeholder|title|alt)$/.test(m[1])) tainted.add(m[1]);
    }
    const usesTaint = (expr) => [...tainted].some((v) => new RegExp('(?<![.\\w$])' + v + '(?![\\w$])').test(expr));
    const hits = [];
    const lineOf = (pos) => body.slice(0, pos).split('\n').length;
    for (const re of [SINK_PROP, SINK_ATTR]) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(blanked))) {
            const end = statementEnd(blanked, m.index + m[0].length);
            const expr = blanked.slice(m.index + m[0].length, end);
            if (translating(expr) || usesTaint(expr)) hits.push({ line: lineOf(m.index), text: body.slice(m.index, Math.min(end, m.index + 110)).replace(/\s+/g, ' ') });
        }
    }
    return hits;
}

// Діапазони аргументів викликів callee( … ) у blanked-коді (парні дужки).
export function callRanges(blanked, callee) {
    const out = [];
    const re = new RegExp('(?<![\\w$])' + callee.replace(/\./g, '\\.') + '\\s*\\(', 'g');
    let m;
    while ((m = re.exec(blanked))) {
        let depth = 1;
        let i = m.index + m[0].length;
        const from = i;
        for (; i < blanked.length && depth > 0; i++) { if (blanked[i] === '(') depth++; else if (blanked[i] === ')') depth--; }
        out.push([from, i - 1]);
    }
    return out;
}
// Імена, на які посилається код (виклик, колбек, значення в таблиці), поза рядками й коментарями.
export function references(blanked, names) {
    const used = new Set();
    for (const m of blanked.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)(?![\w$])/g)) if (names.has(m[1])) used.add(m[1]);
    return used;
}
