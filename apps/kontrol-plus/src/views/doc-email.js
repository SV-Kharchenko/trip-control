// «Надіслати на пошту»: невелика форма (кому, тема, текст, галочки PDF документів) і журнал відправок документа.
// Лист відправляє сервер (/api/docs/send, Resend): тут лише форма. Ключів у браузері немає. Без налаштованої пошти кнопка
// відправки вимкнена з підписом «Пошта не налаштована».
import { h, clear, notice, toast, uniqueId } from '../ui.js';
import { fmtDate, fmtUiDate } from '../lib/format.js';
import { callKpApi } from '../lib/gps-client.js';
import { docNumberText, docTitle } from '../lib/docs.js';
import { locale, tr, ukTr } from '../lib/i18n.js';

export const EMAIL_RE = /^[^@\s,;<>()"]+@[^@\s,;<>()"]+\.[^@\s,;<>()"]+$/;
export const MAX_DOCS = 5;

// Без tr — українською: тема й текст листа контрагенту. На екрані — мовою інтерфейсу.
export function docLabel(doc, tr = ukTr) {
    return tr('kpa.doc.label', '{title} № {number} від {date}', {
        title: docTitle(doc.kind, tr) || doc.kind, number: doc.number_text || docNumberText(doc), date: (tr === ukTr ? fmtDate : fmtUiDate)(doc.doc_date),
    });
}

export function defaultSubject(docs, orgName) {
    const first = docs[0];
    const what = docs.length === 1 ? docLabel(first) : 'Документи (' + docs.length + ')'; // i18n-keep: тема листа контрагенту
    return what + (orgName ? ' — ' + orgName : '');
}

export function defaultText(docs, clientName) {
    const list = docs.map((d) => '— ' + docLabel(d)).join('\n');
    return 'Добрий день' + (clientName ? ', ' + clientName : '') + '!\n\nУ вкладенні:\n' + list + '\n\nЗ повагою.'; // i18n-keep: текст листа контрагенту
}

// Відповіді /api/docs/send — українською. Для інших мов показуємо переклад за кодом помилки.
function sendError(out) {
    const fallback = tr('kpa.email.send_failed', 'Не вдалося надіслати лист.');
    if (locale().startsWith('uk')) return out.error || fallback;
    const byCode = {
        BAD_REQUEST: () => tr('kpa.email.err_bad_request', 'Перевірте одержувача, тему й вибрані документи.'),
        EMAIL_NOT_CONFIGURED: () => tr('kpa.email.not_configured', 'Пошта не налаштована.'),
        FORBIDDEN: () => tr('kpa.email.err_forbidden', 'Недостатньо прав для відправки цього документа.'),
        DOC_CANCELLED: () => tr('kpa.email.err_cancelled', 'Анульований документ не відправляється.'),
        CONTRACT_FILE_MISSING: () => tr('kpa.email.err_no_file', 'У договорі немає файлу. Спершу завантажте скан.'),
        BAD_KIND: () => tr('kpa.email.err_kind', 'На пошту відправляються лише акти й рахунки.'),
        MIXED_CLIENTS: () => tr('kpa.email.err_mixed', 'В одному листі можуть бути документи лише одного контрагента.'),
        OTHER_ADDRESS_CONFIRM: () => tr('kpa.email.err_confirm', 'Щоб надіслати не на пошту з картки контрагента, підтвердіть це у формі.'),
        OTHER_ADDRESS_FORBIDDEN: () => tr('kpa.email.err_director', 'Іншу адресу може вказати лише директор. Додайте пошту в картку контрагента.'),
        RATE_LIMIT: () => tr('kpa.email.err_limit', 'Ліміт листів на годину вичерпано. Спробуйте пізніше.'),
        BAD_FILE_TYPE: () => tr('kpa.email.err_file_type', 'Вміст файлу договору не відповідає PDF, JPG чи PNG. Лист не надіслано.'),
        PDF_FAILED: () => tr('kpa.email.err_pdf', 'Не вдалося сформувати PDF. Лист не надіслано.'),
        SEND_FAILED: () => tr('kpa.email.err_send', 'Пошта не прийняла лист.'),
    };
    return byCode[out.code] ? byCode[out.code]() : fallback;
}

export async function emailConfigured(app) {
    const out = await callKpApi(app, '/api/docs/send', null, 'GET');
    return out.ok ? out.configured === true : null;
}

const STATUS_TEXT = { get sent() { return tr('kpa.email.st_sent', 'надіслано'); }, get failed() { return tr('kpa.email.st_failed', 'помилка'); }, get queued() { return tr('kpa.email.st_queued', 'у черзі'); } };

// Журнал відправок документа (kp_doc_email_log). Порожній — нічого не малюємо.
export async function renderEmailLog(app, docId) {
    const { data, error } = await app.supabase.rpc('kp_doc_email_log', { p_doc: docId });
    if (error || !Array.isArray(data) || !data.length) return null;
    return h('div', { class: 'card kpd-email-log' }, h('h3', null, tr('kpa.email.log_title', 'Надсилання на пошту')),
        h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
            h('thead', null, h('tr', null, [tr('kpa.email.when', 'Коли'), tr('kpa.email.to', 'Кому'), tr('kpa.email.who', 'Хто'), tr('kpa.common.status', 'Статус')].map((t) => h('th', null, t)))),
            h('tbody', null, data.map((r) => h('tr', null,
                h('td', null, new Date(r.created_at).toLocaleString(locale())),
                h('td', null, r.to_email),
                h('td', null, r.sender_email || '—'),
                h('td', null, (STATUS_TEXT[r.status] || r.status) + (r.error ? ': ' + r.error : ''))))))));
}

// docs — [{ id, kind, number_text, doc_date, checked }]. Повертає { button, panel }: кнопка показує/ховає форму.
// contract — { id, label, files: ['договір.pdf', …] }: лист із договором (замість рахунків / актів), вкладення визначає сервер.
export function emailControl(app, { docs = [], contract = null, to = '', clientName = '', orgName = '', onSent = null, label = tr('kpa.client.email_docs', 'Надіслати на пошту') }) {
    const panel = h('div', { class: 'card kpd-email', hidden: true });
    let opened = false;
    const button = h('button', {
        type: 'button', class: 'btn',
        onclick: async () => {
            panel.hidden = !panel.hidden;
            if (panel.hidden || opened) return;
            opened = true;
            clear(panel, h('p', { class: 'muted' }, tr('kpa.email.checking', 'Перевіряємо пошту…')));
            const configured = await emailConfigured(app);
            draw(configured);
        },
    }, label);

    function draw(configured) {
        const pfx = uniqueId('kpe'); // картки з листом можуть бути відкриті кількома вікнами
        const picks = contract ? [] : docs.map((d) => ({ doc: d, box: h('input', { type: 'checkbox', checked: d.checked !== false }) }));
        const selected = () => picks.filter((p) => p.box.checked).map((p) => p.doc);
        // Антиспам: за замовчуванням лише пошта контрагента з картки (поле тільки для читання). Інша адреса — після явного підтвердження.
        const cardEmail = String(to || '').trim();
        const toInput = h('input', { type: 'email', id: pfx + '-to', value: cardEmail, maxlength: 254, autocomplete: 'off', placeholder: 'client@example.com', readonly: Boolean(cardEmail) });
        const otherBox = h('input', { type: 'checkbox', id: pfx + '-other' });
        otherBox.onchange = () => {
            toInput.readOnly = !otherBox.checked;
            if (!otherBox.checked) toInput.value = cardEmail;
            else toInput.focus();
        };
        if (!cardEmail) otherBox.checked = true;
        const subjectDocs = () => (selected().length ? selected() : docs);
        const subject = h('input', { type: 'text', id: pfx + '-subject', maxlength: 200, value: contract ? contract.label + (orgName ? ' — ' + orgName : '') : defaultSubject(subjectDocs(), orgName) });
        const text = h('textarea', { id: pfx + '-text', rows: 5, maxlength: 5000 }, contract ? 'Добрий день' + (clientName ? ', ' + clientName : '') + '!\n\nУ вкладенні: ' + contract.label + '.\n\nЗ повагою.' : defaultText(subjectDocs(), clientName)); // i18n-keep: текст листа контрагенту
        const status = h('div', { 'aria-live': 'polite' });
        const send = h('button', { type: 'button', class: 'btn btn-primary', disabled: configured !== true }, tr('kpa.email.send', 'Надіслати'));
        send.onclick = async () => {
            const chosen = selected();
            if (!contract && !chosen.length) return clear(status, notice(tr('kpa.email.pick_doc', 'Оберіть хоча б один документ.')));
            if (chosen.length > MAX_DOCS) return clear(status, notice(tr('kpa.email.max_docs', 'Не більше {max} документів за раз.', { max: MAX_DOCS })));
            if (!EMAIL_RE.test(toInput.value.trim())) return clear(status, notice(tr('kpa.email.bad_email', 'Вкажіть коректну пошту одержувача.')));
            if (!subject.value.trim()) return clear(status, notice(tr('kpa.email.no_subject', 'Вкажіть тему листа.')));
            send.disabled = true;
            clear(status, h('p', { class: 'muted' }, tr('kpa.email.sending', 'Надсилаємо…')));
            const base = { to: toInput.value.trim(), other_address: toInput.value.trim().toLowerCase() !== cardEmail.toLowerCase(), subject: subject.value, text: text.value };
            const out = await callKpApi(app, '/api/docs/send', contract ? { ...base, contract_id: contract.id } : { ...base, doc_ids: chosen.map((d) => d.id) });
            send.disabled = false;
            if (!out.ok) return clear(status, notice(sendError(out)));
            clear(status);
            toast(tr('kpa.email.sent_to', 'Лист надіслано: {to}', { to: toInput.value.trim() }));
            panel.hidden = true;
            opened = false;
            if (onSent) onSent();
        };
        const field = (labelText, id, control) => h('div', { class: 'field' }, h('label', { for: id }, labelText), control);
        clear(panel,
            h('h3', null, tr('kpa.client.email_docs', 'Надіслати на пошту')),
            configured === true ? null : notice(configured === false ? tr('kpa.email.not_configured', 'Пошта не налаштована.') : tr('kpa.email.check_failed', 'Не вдалося перевірити пошту. Спробуйте ще раз.'), 'info'),
            h('div', { class: 'form kpd-email-form' },
                field(tr('kpa.email.to', 'Кому'), pfx + '-to', toInput),
                h('div', { class: 'field' }, h('label', { for: pfx + '-other' }, tr('kpa.email.other_address', 'Інша адреса')),
                    h('label', { class: 'kpd-email-pick' }, otherBox, tr('kpa.email.other_confirm', ' Надіслати на іншу адресу? Лист піде не на пошту з картки контрагента.'))),
                field(tr('kpa.email.subject', 'Тема'), pfx + '-subject', subject),
                field(tr('kpa.email.text', 'Текст'), pfx + '-text', text),
                h('div', { class: 'field' }, h('label', null, contract ? tr('kpa.email.attachment', 'Вкладення') : 'PDF'),
                    h('div', { class: 'kpd-email-docs' }, contract
                        ? (contract.files || []).map((name) => h('span', { class: 'kpd-email-pick' }, name))
                        : picks.map((p) => h('label', { class: 'kpd-email-pick' }, p.box, ' ' + docLabel(p.doc, tr))))),
                status,
                h('div', { class: 'actions' }, send, h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { panel.hidden = true; } }, tr('kpa.common.cancel', 'Скасувати')))));
    }
    return { button, panel };
}
