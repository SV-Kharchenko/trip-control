// Договори контрагента: чисті функції для форми й завантаження (перевірки дублюють правила бази / бакета kp-contracts).
import { tr } from './i18n.js';
import { fmtDate, fmtUiDate } from './format.js';
import { locale } from './i18n.js';

export const CONTRACT_BUCKET = 'kp-contracts';
export const MAX_SCAN_BYTES = 10 * 1024 * 1024;
export const MAX_SIG_BYTES = 1024 * 1024;
export const SIGNED_URL_SECONDS = 600;
export const CONTRACT_STATUS = {
    get draft() { return tr('kpa.contract.st_draft', 'чернетка'); },
    get signed() { return tr('kpa.contract.st_signed', 'підписано'); },
    get sent() { return tr('kpa.contract.st_sent', 'надіслано'); },
    get cancelled() { return tr('kpa.pay.cancelled', 'Анульовано'); },
};
const SCAN_TYPES = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };

export function extOf(name) {
    const m = /\.([A-Za-z0-9]{1,5})$/.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
}

// Скан: PDF / JPG / PNG до 10 МБ. → текст помилки або null.
export function scanProblem(file) {
    if (!file || !file.name) return tr('kpa.contract.pick_file', 'Оберіть файл.');
    const ext = extOf(file.name);
    if (!SCAN_TYPES[ext]) return tr('kpa.contract.file_type', 'Підходять лише PDF, JPG або PNG.');
    if (!(file.size > 0)) return tr('kpa.contract.file_empty', 'Файл порожній.');
    if (file.size > MAX_SCAN_BYTES) return tr('kpa.contract.file_big', 'Файл більший за 10 МБ.');
    return null;
}

export function sigProblem(file) {
    if (!file || !file.name) return tr('kpa.contract.pick_sig', 'Оберіть файл підпису.');
    if (extOf(file.name) !== 'p7s') return tr('kpa.contract.sig_ext', 'Потрібен файл відокремленого підпису з розширенням .p7s.');
    if (!(file.size > 0) || file.size > MAX_SIG_BYTES) return tr('kpa.contract.sig_size', 'Файл підпису порожній або завеликий.');
    return null;
}

export function scanContentType(file) {
    return SCAN_TYPES[extOf(file.name)] || 'application/octet-stream';
}

// <org>/<contract>/<scan|sig>-<uuid>.<ext> — рівно те, що приймають політики storage і RPC.
export function contractPath(orgId, contractId, kind, ext, uuid) {
    return orgId + '/' + contractId + '/' + kind + '-' + uuid + '.' + (ext === 'jpeg' ? 'jpg' : ext);
}

export function contractLabel(c) {
    return tr('kpa.contract.label', 'Договір № {number} від {date}', { number: c.number, date: fmtUiDate(c.contract_date) });
}

// Тема листа контрагенту — документообіг, тому завжди українською.
export function contractLabelUk(c) {
    return 'Договір № ' + c.number + ' від ' + fmtDate(c.contract_date); // i18n-keep: тема листа контрагенту
}

export function attachmentNames(c) {
    const out = [];
    const main = c.signed_path || c.file_path;
    if (main) out.push('dogovir_' + String(c.number || '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 40) + '.' + extOf(main));
    if (c.sig_path && c.file_path) out.push('dogovir_' + String(c.number || '').replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 40) + '.' + extOf(c.file_path) + '.p7s');
    return out;
}

export function contractErrorText(error) {
    const text = String((error && (error.message || error.error)) || error || '');
    if (/MEMBER_PERMISSION_DENIED/.test(text)) return tr('kpa.contract.err_permission', 'Немає права на цю дію (потрібні «Договори» або «Підпис і печатка»). Зверніться до директора.');
    if (/CONTRACT_CANCELLED/.test(text)) return tr('kpa.contract.err_cancelled', 'Договір анульовано — надсилати його не можна.');
    if (/CONTRACT_LOCKED/.test(text)) return tr('kpa.contract.err_locked', 'Договір уже підписано — змінити його не можна.');
    if (/CONTRACT_FILE_MISSING/.test(text)) return tr('kpa.contract.err_no_scan', 'Спершу завантажте скан договору.');
    if (/CONTRACT_FILE_TOO_BIG/.test(text)) return tr('kpa.contract.file_big', 'Файл більший за 10 МБ.');
    if (/CONTRACT_BAD|check constraint|invalid input/i.test(text)) return tr('kpa.contract.err_bad', 'Перевірте номер, дату й строк договору.');
    if (/CLIENT_NOT_FOUND|CONTRACT_NOT_FOUND/.test(text)) return tr('kpa.contract.err_missing', 'Договір або контрагента не знайдено.');
    if (/row-level security|42501/.test(text)) return tr('kpa.contract.err_access', 'Немає доступу до файлу (потрібне право «Договори»).');
    return text || tr('kpa.contract.err_generic', 'Не вдалося виконати дію.');
}

// Відповідь /api/contracts/sign: сервер КП пише українською; в іншій мові текст береться за кодом відповіді.
const SIGN_ERRORS = {
    AUTH_REQUIRED: () => tr('kpa.sign.no_session', 'Сесія завершилась — увійдіть ще раз.'),
    BAD_TOKEN: () => tr('kpa.sign.no_session', 'Сесія завершилась — увійдіть ще раз.'),
    FORBIDDEN: () => tr('kpa.sign.forbidden', 'Немає права підписувати цей договір (потрібні «Договори» та «Підпис і печатка»).'),
    CONTRACT_LOCKED: () => tr('kpa.sign.locked', 'Договір уже підписано.'),
    CONTRACT_FILE_MISSING: () => tr('kpa.contract.err_no_scan', 'Спершу завантажте скан договору.'),
    CONTRACT_FILE_BAD: () => tr('kpa.sign.file_bad', 'Файл не прийнято.'),
    CONTRACT_FILE_TOO_BIG: () => tr('kpa.contract.file_big', 'Файл більший за 10 МБ.'),
    BAD_FILE_TYPE: () => tr('kpa.sign.file_type', 'Вміст файлу не відповідає PDF, JPG чи PNG. Завантажте справжній скан.'),
    BAD_P7S: () => tr('kpa.sign.bad_p7s', 'Це не схоже на відокремлений підпис CAdES (.p7s). Підпишіть файл договору на id.gov.ua/sign й завантажте .p7s.'),
    NO_ASSETS: () => tr('kpa.sign.no_assets', 'У реквізитах немає підпису й печатки. Завантажте їх у вкладці «Реквізити».'),
    CONTRACT_PDF_UNSUPPORTED: () => tr('kpa.sign.pdf_unsupported', 'Цей PDF не вдається підписати (зашифрований або пошкоджений). Завантажте інший скан.'),
    NOT_CONFIGURED: () => tr('kpa.sign.not_configured', 'Підписання договорів ще не налаштоване на сервері.'),
    SIGN_FAILED: () => tr('kpa.sign.failed', 'Не вдалося підписати договір. Спробуйте ще раз.'),
};
export function signErrorText(out, fallback) {
    // Українською — текст сервера як є; помилки самого клієнта (мережа, сесія) вже перекладені в gps-client.js.
    if (locale().startsWith('uk') || out.network || !out.code) return out.error || fallback;
    return SIGN_ERRORS[out.code] ? SIGN_ERRORS[out.code]() : fallback;
}
