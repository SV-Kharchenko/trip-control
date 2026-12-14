// Тести, що читають вихідний код документних модулів (фаза 2b-2), перевіряють український текст і розмітку, а не обгортку перекладу:
// tr('kpa.…', 'Текст') → 'Текст', get label() { return 'Текст'; } → label: 'Текст'. Інші файли — без змін.
const MODULES = /src\/(lib\/(docs|docs-requests|docs-tabs|other-docs|trip-sheet|trip-sheet-refuels|trip-sheet-stages|ttn|ttn-hints)|views\/(doc-email|docs|docs-card|docs-debts|docs-form|docs-other|docs-request-picker|docs-totals|docs-ts-card|docs-ts-form|docs-ts-refuels|docs-ts-stages|docs-ttn-card|docs-ttn-form))\.js$/;
const STR = "('(?:[^'\\\\\\n]|\\\\.)*')";
const CALL = new RegExp("(?<![.\\w])tr\\('kpa\\.[a-z0-9_.]+', " + STR + '\\)', 'g');
const GETTER = new RegExp('get (\\w+)\\(\\) \\{ return ' + STR + '; \\}', 'g');
export const unwrapTr = (path, source) => (MODULES.test(String(path)) ? source.replace(CALL, '$1').replace(GETTER, '$1: $2') : source);
