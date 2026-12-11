// Масштаб інтерфейсу Контроль+ (src/ui-scale.js) росте від базового font-size на <html>, а стилі сайту (index.html) задають багато розмірів у px.
// Сайт не змінюється (його копіюють у збірку байт у байт), тому з його <style> генерується шар-перекриття src/kp-site-rem.css:
// декларації з px (>= 2px, не рамки/тіні/контури), переведені в rem (1rem = 16px, на 100% піксель у піксель той самий розмір), плюс усі інші
// декларації тих самих властивостей — щоб порядок перевизначень у перекритті був таким самим, як на сайті.
// Селектори — ті самі, що в сайті, але з префіксом :where(html[data-app="kp"]): специфічність не росте, тож каскад між правилами сайту
// не міняється (правило з var() і далі перебиває менш специфічне, а перекриття виграє лише при рівній специфічності й пізнішому порядку).
//   node scripts/gen-site-rem.mjs     — переписати src/kp-site-rem.css (запускається в predev / prebuild)
//   tests/ui-scale.test.mjs           — падає, якщо файл застарів
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertDecl } from './px-to-rem.mjs';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SITE_HTML = path.join(APP_DIR, '../../index.html');
export const OUT = path.join(APP_DIR, 'src/kp-site-rem.css');
export const SCOPE = ':where(html[data-app="kp"])';
// Не масштабуються й не потрібні: друк (завжди 100%), анімації, шрифти, сторінки поза застосунком (лендинг, вхід).
const SKIP_AT = /^@(?:keyframes|font-face|-webkit-keyframes|page|property)/;
const SKIP_SELECTOR = /(^|[\s,>+~(])(?:#landing|#auth-screen|\.tc-landing|\.lp-)/;

function stripComments(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

// Верхній рівень CSS → [{ head, body }]; body — текст між парними { }.
export function splitBlocks(css) {
    const out = [];
    let depth = 0;
    let start = 0;
    let headEnd = -1;
    let quote = '';
    for (let i = 0; i < css.length; i++) {
        const ch = css[i];
        if (quote) { if (ch === quote && css[i - 1] !== '\\') quote = ''; continue; }
        if (ch === '"' || ch === "'") { quote = ch; continue; }
        if (ch === '{') { if (depth === 0) headEnd = i; depth += 1; }
        else if (ch === '}') {
            depth -= 1;
            if (depth === 0) { out.push({ head: css.slice(start, headEnd).trim(), body: css.slice(headEnd + 1, i) }); start = i + 1; }
        } else if (ch === ';' && depth === 0) start = i + 1; // @import / @charset
    }
    return out;
}

// «a; b: url(data:..;base64,..); c» — ділимо по ; поза дужками й лапками.
function splitDecls(body) {
    const out = [];
    let depth = 0;
    let quote = '';
    let cur = '';
    for (const ch of body) {
        if (quote) { cur += ch; if (ch === quote) quote = ''; continue; }
        if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
        if (ch === '(') depth += 1;
        if (ch === ')') depth -= 1;
        if (ch === ';' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    if (cur.trim()) out.push(cur);
    return out.map((d) => d.trim()).filter(Boolean);
}

function scopeSelector(sel) {
    const s = sel.trim();
    if (!s || SKIP_SELECTOR.test(s)) return null;
    if (s === ':root' || s === 'html') return SCOPE;
    if (/^(?::root|html)(?=[\s.[:#>+~])/.test(s)) return SCOPE + s.replace(/^(?::root|html)/, '');
    return SCOPE + ' ' + s;
}

function splitSelectors(head) {
    const out = [];
    let depth = 0;
    let cur = '';
    for (const ch of head) {
        if (ch === '(' || ch === '[') depth += 1;
        if (ch === ')' || ch === ']') depth -= 1;
        if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
    }
    out.push(cur);
    return out;
}

// Сімейство властивості: shorthand і longhand-и перебивають одне одного, тож переносяться разом.
const SHORTHANDS = [['padding', /^padding/], ['margin', /^margin/], ['font', /^(?:font|line-height)/], ['gap', /^(?:(?:row|column|grid)-)?gap$/],
    ['grid', /^grid/], ['flex', /^flex(?:-grow|-shrink|-basis)?$/], ['inset', /^(?:inset|top|right|bottom|left)$/], ['background', /^background/]];

function propFamily(decl) {
    const prop = decl.slice(0, decl.indexOf(':')).trim().toLowerCase();
    const hit = SHORTHANDS.find(([, re]) => re.test(prop));
    return hit ? hit[0] : prop;
}

// Сімейства, у яких хоч десь є px: усі їхні декларації (і без px — «font-size: 0», «min-width: 0») мусять лишитись у перекритті,
// інакше rem-копія раннього десктопного правила перебиває пізніше мобільне перевизначення самого сайту.
export function convertedFamilies(blocks, out = new Set()) {
    for (const { head, body } of blocks) {
        if (/^@media[^{]*\bprint\b/i.test(head) || SKIP_AT.test(head)) continue;
        if (head.startsWith('@')) { convertedFamilies(splitBlocks(body), out); continue; }
        for (const d of splitDecls(body)) if (convertDecl(d) !== d) out.add(propFamily(d));
    }
    return out;
}

function convertRule({ head, body }, indent, families) {
    if (/^@media[^{]*\bprint\b/i.test(head)) return null;
    if (SKIP_AT.test(head)) return null;
    if (head.startsWith('@')) {
        // @media / @supports / @container / @layer: вкладені правила
        const inner = splitBlocks(body).map((r) => convertRule(r, indent + '  ', families)).filter(Boolean);
        return inner.length ? indent + head + ' {\n' + inner.join('\n') + '\n' + indent + '}' : null;
    }
    // url() не переносимо: відносні адреси в іншому файлі вели б не туди.
    const decls = splitDecls(body)
        .filter((d) => !/^content\s*:/i.test(d) && !/url\(/i.test(d) && families.has(propFamily(d)))
        // Декоративні scale() сайту не копіюємо: масштаб Контроль+ — лише font-size, і шар перекриття не має виглядати інакше.
        .filter((d) => !/(?:^|[^a-z])scale[XY]?[(]/i.test(d) || convertDecl(d) !== d)
        .map(convertDecl);
    if (!decls.length) return null;
    const selectors = splitSelectors(head).map(scopeSelector).filter(Boolean);
    if (!selectors.length) return null;
    return indent + selectors.join(',\n' + indent) + ' { ' + decls.join('; ') + '; }';
}

export function siteStyles(html) {
    return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n');
}

export function siteRemCss(html) {
    const blocks = splitBlocks(stripComments(siteStyles(html)));
    const families = convertedFamilies(blocks);
    const rules = blocks.map((r) => convertRule(r, '', families)).filter(Boolean);
    return '/* Згенеровано scripts/gen-site-rem.mjs з <style> сайту (index.html) — не редагувати руками (npm run gen:site-rem).\n'
        + '   Розміри сайту з px у rem, щоб їх масштабував базовий font-size на <html> (src/ui-scale.js). :where() — специфічність як у сайту. */\n'
        + '@media screen {\n' // друк — лише стилі сайту: інакше перекриття перебивало б його @media print
        + rules.join('\n') + '\n}\n';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
    const css = siteRemCss(fs.readFileSync(SITE_HTML, 'utf8'));
    fs.writeFileSync(OUT, css);
    console.log('written', OUT, css.split('\n').length - 3, 'rules');
}
