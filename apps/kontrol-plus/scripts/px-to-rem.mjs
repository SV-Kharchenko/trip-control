// Точна конвертація px → rem (1rem = 16px) у стилях Контроль+, щоб їх масштабував базовий font-size на <html> (src/ui-scale.js).
// На 100% результат піксель у піксель той самий. Не чіпає: параметри @media/@supports/@container, усе всередині @media print (друк завжди 100%:
// там html має рівно 16px), рамки й контури, тіні, фільтри, url(), значення < 2px (хейрлайни). Ідемпотентна: повторний запуск нічого не міняє.
// Використання: node scripts/px-to-rem.mjs src/crm.css [...]   (перезаписує файли)
import fs from 'node:fs';

const SKIP_PROP = /^\s*(?:border(?!-radius|-spacing|-collapse)[\w-]*|outline[\w-]*|box-shadow|text-shadow|filter|backdrop-filter|stroke[\w-]*|-webkit-text-stroke)\s*:/i;
const fmt = (px) => String(Number((px / 16).toFixed(4)));

export function convertDecl(decl) {
    if (SKIP_PROP.test(decl) || /url\(/i.test(decl)) return decl;
    return decl.replace(/(-?\d*\.?\d+)px\b/g, (m, n) => (Math.abs(Number(n)) < 2 ? m : fmt(Number(n)) + 'rem'));
}

// Текст між роздільниками { } ; — декларація, якщо за ним ; або } і це не @-правило; усе інше (селектори, @media) лишається.
export function convertCss(css) {
    const inPrint = [false];
    let keepNext = false;
    return css.split(/(\/\*[\s\S]*?\*\/)/).map((seg) => {
        if (seg.startsWith('/*')) { keepNext = /^\/\*\s*keep-px\s*\*\/$/.test(seg); return seg; }
        return seg.split(/([{};])/).map((part, i, all) => {
            if (i % 2 === 1) {
                if (part === '{') inPrint.push(inPrint[inPrint.length - 1] || /^\s*@media[^{]*\bprint\b/i.test(all[i - 1]));
                else if (part === '}' && inPrint.length > 1) inPrint.pop();
                return part;
            }
            const next = all[i + 1];
            const isDecl = (next === ';' || next === '}') && !/^\s*@/.test(part) && !inPrint[inPrint.length - 1];
            if (isDecl && keepNext && part.trim()) { keepNext = false; return part; }
            return isDecl ? convertDecl(part) : part;
        }).join('');
    }).join('');
}

if (process.argv[1] && process.argv[1].endsWith('px-to-rem.mjs')) {
    for (const file of process.argv.slice(2)) {
        const before = fs.readFileSync(file, 'utf8');
        const after = convertCss(before);
        fs.writeFileSync(file, after);
        console.log(file, before === after ? 'без змін' : 'ok');
    }
}
