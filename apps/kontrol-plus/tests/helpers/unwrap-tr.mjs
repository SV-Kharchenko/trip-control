// Тести, що читають вихідний код модулів фаз 2b-2, 2c-1, 2c-2 і 2c-3, перевіряють український текст і розмітку, а не обгортку перекладу:
// tr('kpa.…', 'Текст') → 'Текст', get label() { return 'Текст'; } → label: 'Текст'. Інші файли — без змін.
const MODULES = /src\/(lib\/(docs|docs-requests|docs-tabs|other-docs|trip-sheet|trip-sheet-refuels|trip-sheet-stages|ttn|ttn-hints)|views\/(doc-email|docs|docs-card|docs-debts|docs-form|docs-other|docs-request-picker|docs-totals|docs-ts-card|docs-ts-form|docs-ts-refuels|docs-ts-stages|docs-ttn-card|docs-ttn-form)|lib\/(dashboard|fleet|gps-catalog|report|stats)|views\/(dashboard|drivers|fleet|gps|gps-map|report|stats)|lib\/(repairs|maintenance)|views\/(repairs|repairs-cost|repairs-form|repairs-handlers|repairs-import|repairs-maintenance|repairs-stock)|lib\/own-fleet|lib\/telematics\/(adapter|agrocontrol-api|agrocontrol-mock|import|parse|summary|xlsx-read)|views\/own-fleet\/(board|data|index|request-card|requesters|telematics-import|telematics|units))\.js$/;
const STR = "('(?:[^'\\\\\\n]|\\\\.)*')";
const CALL = new RegExp("(?<![.\\w])tr\\('kpa\\.[a-z0-9_.]+', " + STR + '\\)', 'g');
const GETTER = new RegExp('get (\\w+)\\(\\) \\{ return ' + STR + '; \\}', 'g');
export const unwrapTr = (path, source) => (MODULES.test(String(path)) ? source.replace(CALL, '$1').replace(GETTER, '$1: $2') : source);
