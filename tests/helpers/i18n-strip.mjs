// Розмітка й код публічного сайту та застосунку несуть data-i18n* і виклики TcI18n.t('ключ', 'український текст', …).
// Старі тести перевіряють українське джерело як воно було: вони читають файл через stripI18n() (лише атрибути розмітки)
// або stripAllI18n() (атрибути + повернення TcI18n.t(...) до українського літерала). Переклади перевіряють tests/i18n-*.test.mjs.
// <span data-i18n="k" data-i18n-w>текст</span> — обгортка тексту перед вкладеним елементом (label з полем): старим тестам повертаємо голий текст.
export function stripI18n(html) {
    return String(html).replace(/<span data-i18n="[^"]*" data-i18n-w>([^<]*)<\/span>/g, '$1').replace(/ data-i18n(?:-html|-attr)?="[^"]*"/g, '');
}
// Маркери храповика (рядки // i18n-uk-source:start|end, <!-- … -->, кінцеві // i18n-keep: …) існують лише для tests/i18n-coverage.test.mjs; старі тести бачать код без них.
export function stripMarkers(src) {
    return String(src).replace(/^[ \t]*(?:\/\/|<!--) i18n-(?:uk-source:(?:start|end)|keep:)[^\n]*\n/gm, '').replace(/ \/\/ i18n-keep: [^\n]*/g, '');
}

// Розбір аргументів виклику: повертає { args: [рядки], end } для тексту, що починається одразу після «(».
function parseArgs(src, i) {
    const args = [];
    let depth = 0, start = i, q = null;
    for (; i < src.length; i++) {
        const c = src[i];
        if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
        if (c === "'" || c === '"' || c === '`') { q = c; continue; }
        if (c === '(' || c === '{' || c === '[') depth++;
        else if (c === ')' || c === '}' || c === ']') {
            if (depth === 0) { args.push(src.slice(start, i).trim()); return { args, end: i + 1 }; }
            depth--;
        } else if (c === ',' && depth === 0) { args.push(src.slice(start, i).trim()); start = i + 1; }
    }
    return null;
}
function paramsOf(objText, strip) {
    const out = {};
    const body = objText.trim().replace(/^\{|\}$/g, '');
    let depth = 0, q = null, start = 0;
    const parts = [];
    for (let i = 0; i <= body.length; i++) {
        const c = body[i];
        if (i < body.length) {
            if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
            if (c === "'" || c === '"' || c === '`') { q = c; continue; }
            if (c === '(' || c === '{' || c === '[') depth++;
            else if (c === ')' || c === '}' || c === ']') depth--;
        }
        if (i === body.length || (c === ',' && depth === 0)) { parts.push(body.slice(start, i)); start = i + 1; }
    }
    for (const p of parts) { const k = p.indexOf(':'); if (k > 0) out[p.slice(0, k).trim()] = strip(p.slice(k + 1).trim()); }
    return out;
}
export function stripCode(src) {
    // bind / bindAttr (вузли, створені JS) у початковому коді були присвоєннями: el.textContent = 'укр' / el.setAttribute('атрибут', 'укр'); ref(key, def) = t(key, def)
    src = src.replace(/TcI18n\.bind\(\s*([\w.]+)\s*,\s*'[^']*'\s*,\s*('(?:[^'\\]|\\.)*')\)/g, '$1.textContent = $2')
        .replace(/TcI18n\.bindAttr\(\s*([\w.]+)\s*,\s*('[^']*')\s*,\s*'[^']*'\s*,\s*('(?:[^'\\]|\\.)*')\)/g, '$1.setAttribute($2, $3)')
        .replace(/^\s*TcI18n\.apply\(\w+\);\n/gm, '');
    const marker = /TcI18n\.(t|href|ref)\(/g;
    let out = '', last = 0, m;
    while ((m = marker.exec(src))) {
        if (m.index < last) continue;
        const parsed = parseArgs(src, m.index + m[0].length);
        if (!parsed) continue;
        const [a0, a1, a2] = parsed.args;
        let literal, params = null;
        if (m[1] === 'href') literal = a0;
        else {
            const d = /^'((?:[^'\\]|\\.)*)'$/.exec(a1 || '');
            if (!d) continue; // динамічний дефолт лишаємо як є
            literal = a1;
            if (a2) params = paramsOf(a2, stripCode);
        }
        let before = out + src.slice(last, m.index);
        let after = src.slice(parsed.end);
        const body = literal.slice(1, -1);
        let text = body, quote = "'";
        if (params) {
            text = body.replace(/\{(\w+)\}/g, (all, n) => (n in params ? '${' + params[n] + '}' : all));
            quote = '`';
        }
        const left = /(['`])\s*\+\s*$/.exec(before);
        const right = /^\s*\+\s*(['`])/.exec(after);
        // лапки сусіднього літерала: зливаємо лише коли вони сумісні з вмістом (шаблон із ${…} не вкладається в одинарні лапки)
        const okQuote = (m) => !!m && !(params && m[1] === "'");
        const leftOk = okQuote(left), rightOk = okQuote(right);
        if (leftOk && rightOk && left[1] !== right[1]) { /* різні лапки: зливаємо лише з лівим */ }
        if (leftOk) quote = left[1]; else if (rightOk) quote = right[1];
        // літерал з апострофом у початковому коді був у подвійних лапках: відновлюємо їх, коли не зливаємося з сусідами
        if (!leftOk && !rightOk && !params && body.indexOf("\\'") >= 0) { quote = '"'; text = body.split("\\'").join("'"); }
        let piece = text;
        if (leftOk) before = before.slice(0, left.index); else piece = quote + piece;
        const mergeRight = rightOk && right[1] === quote;
        if (mergeRight) after = after.slice(right[0].length); else piece = piece + quote;
        out = before + piece;
        last = parsed.end;
        src = src.slice(0, last) + after;
        marker.lastIndex = last;
    }
    return out + src.slice(last);
}
// Хелпери формату застосунку (appNF, appNum, appDate, appDateTime, appMoney, appLocale) → початкові виклики з 'uk-UA',
// щоб старі тести, які виконують витягнуті функції в vm без цих хелперів, бачили той самий код.
export function stripHelpers(src) {
    let out = src.replace(/(?<!function )\bappLocale\(\)/g, "'uk-UA'");
    out = out.replace(/(?<!function )\bappNF\(/g, "new Intl.NumberFormat('uk-UA', ");
    const re = /(?<!function )\b(appNum|appDateTime|appDate|appMoney)\(/g;
    let res = '', last = 0, m;
    while ((m = re.exec(out))) {
        const parsed = parseArgs(out, m.index + m[0].length);
        if (!parsed) continue;
        const [a, b] = parsed.args;
        let repl;
        if (m[1] === 'appNum') repl = "new Intl.NumberFormat('uk-UA', " + (b || '{}') + ').format(' + a + ')';
        else if (m[1] === 'appMoney') repl = "new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 }).format(" + a + ") + ' грн'";
        else if (m[1] === 'appDate') repl = 'new Date(' + a + ").toLocaleDateString('uk-UA'" + (b ? ', ' + b : '') + ')';
        else repl = 'new Date(' + a + ").toLocaleString('uk-UA'" + (b ? ', ' + b : '') + ')';
        res += out.slice(last, m.index) + repl;
        last = parsed.end;
        re.lastIndex = last;
    }
    return res + out.slice(last);
}
// Хелпери підписів 1b-2: appLabel(код, укр) → укр; appDaysWord(n) → ukDaysLabel(n); TcI18n.tHtml(ключ, укр, {p}) → як TcI18n.t (параметри в початковому коді були вже екрановані або склеєні).
// TcI18n.plural(ключ, n, { one, few, many, other }) → вираз, що дає українську форму (те саме правило, що Intl.PluralRules('uk'); {n} підставляється).
export function stripPlural(src) {
    const re = /TcI18n\.plural\(/g;
    let res = '', last = 0, m;
    while ((m = re.exec(src))) {
        const parsed = parseArgs(src, m.index + m[0].length);
        if (!parsed) continue;
        const [, n, forms] = parsed.args;
        const pick = "((n, f) => { const a = Math.abs(n), m10 = a % 10, m100 = a % 100; const c = !Number.isInteger(a) ? 'other' : (m10 === 1 && m100 !== 11 ? 'one' : (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? 'few' : 'many')); return String(f[c] || f.other).split('{n}').join(n); })(";
        res += src.slice(last, m.index) + pick + n + ', ' + forms + ')';
        last = parsed.end;
        re.lastIndex = last;
    }
    return res + src.slice(last);
}
export function stripLabels(src) {
    let out = stripPlural(src).replace(/(?<!function )\bappDaysWord\(/g, 'ukDaysLabel(');
    const re = /(?<!function )\bappLabel\(/g;
    let res = '', last = 0, m;
    while ((m = re.exec(out))) {
        const parsed = parseArgs(out, m.index + m[0].length);
        if (!parsed) continue;
        res += out.slice(last, m.index) + (parsed.args[1] === undefined ? "''" : stripLabels(parsed.args[1]));
        last = parsed.end;
        re.lastIndex = last;
    }
    return res + out.slice(last);
}
export function stripAllI18n(text) {
    const out = stripLabels(stripHelpers(stripCode(stripI18n(stripMarkers(text)))));
    // appDaysWord( → ukDaysLabel(: еталон старого ukDaysLabel додаємо в початковий код, якщо сторінка його вже не містить
    if (/\bukDaysLabel\(/.test(out) && !/function ukDaysLabel\(/.test(out)) return out.replace('    function appDaysWord(', '    ' + UK_DAYS_LABEL_SRC.trim() + '\n    function appDaysWord(');
    return out;
}

// Еталон старого ukDaysLabel (прибраний з index.html у PR 1b-3: усюди appDaysWord). Тести порівнюють appDaysWord з ним; stripLabels перетворює appDaysWord( → ukDaysLabel(.
export const UK_DAYS_LABEL_SRC = `function ukDaysLabel(value) {
        const n = Number(value);
        if (!Number.isFinite(n)) return 'діб';
        if (!Number.isInteger(n)) return 'доби';
        const abs = Math.abs(n);
        const mod100 = abs % 100;
        const mod10 = abs % 10;
        if (mod100 >= 11 && mod100 <= 14) return 'діб';
        if (mod10 === 1) return 'доба';
        if (mod10 >= 2 && mod10 <= 4) return 'доби';
        return 'діб';
    }
`;
export const ukDaysLabel = new Function('return (' + UK_DAYS_LABEL_SRC.replace(/^function ukDaysLabel/, 'function') + ')')();
