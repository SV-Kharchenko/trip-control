// Картка документа: реквізити сторін, рядки, суми, PDF; для рахунку — оплати (у валюті документа, без курсових
// різниць): «Оплачено повністю» однією кнопкою, часткова — сума й дата, анулювання помилкової. Анулює документ owner.
import { h, clear, spinner, notice, toast, confirmButton } from '../ui.js';
import { fmtUiDate as fmtDate, kyivDate } from '../lib/format.js';
import { amountInWords } from '../lib/amount-words.js';
import {
    docErrorText, docNumberText, docTitle, uiAmount as fmtAmount, uiMoneyPlain as fmtMoneyPlain, uiQty as fmtQty,
} from '../lib/docs.js';
import { partyLines, rateLine } from '../lib/pdf-docs-text.js';
import { showError, statusBadge, signedActs, pdfButton, excelButton, cancelControl } from './docs.js';
import { emailControl, renderEmailLog } from './doc-email.js';
import { docsBackHash } from '../lib/docs-requests.js';
import { totalRows } from './docs-totals.js';
import { tr } from '../lib/i18n.js';

export function renderDocCard(app, access, id) {
    const box = h('div', null, spinner());

    async function load() {
        const { data, error } = await app.supabase.rpc('kp_doc_get', { p_doc: id });
        if (error) return showError(app, box, error);
        let signed = false;
        if (data && data.kind === 'act') signed = (await signedActs(app, [{ id, kind: 'act' }])).has(id);
        let clientEmail = '';
        if (data && data.client_id && access.canWrite) {
            const { data: client } = await app.supabase.from('clients').select('email').eq('id', data.client_id).maybeSingle();
            clientEmail = (client && client.email) || '';
        }
        draw(data, signed, clientEmail);
    }

    function party(title, p, contract = false) {
        return h('div', { class: 'card' }, h('h3', { class: 'kpd-party-title' }, title),
            partyLines(p, { contract }).map((line, i) => h('p', { class: i ? 'small' : 'kpd-party-name' }, line)),
            p && (p.signer_position || p.signer_name) ? h('p', { class: 'small muted' }, tr('kpa.doc.signer', 'Підписант: {name}', { name: [p.signer_position, p.signer_name].filter(Boolean).join(' ') })) : null);
    }

    function draw(doc, signed = false, clientEmail = '') {
        const cur = doc.currency;
        const mail = access.canWrite && doc.status === 'issued'
            ? emailControl(app, { docs: [{ ...doc, checked: true }], to: clientEmail, clientName: doc.client_name || '', orgName: (doc.seller && doc.seller.legal_name) || '', onSent: () => load() }) : null;
        const logBox = h('div', null);
        if (doc.status !== 'draft') renderEmailLog(app, doc.id).then((el) => { if (el && logBox.isConnected) logBox.append(el); });
        const vat = Number(doc.vat_rate) === 20;
        const isInvoice = doc.kind === 'invoice';
        const active = doc.status === 'issued';
        clear(box,
            h('a', { class: 'back', href: docsBackHash(doc.kind) }, tr('kpa.doc.back', '← До документів')),
            h('div', { class: 'page-head' },
                h('div', null,
                    h('h2', null, tr('kpa.doc.label', '{title} № {number} від {date}', { title: docTitle(doc.kind, tr) || doc.kind, number: docNumberText(doc), date: fmtDate(doc.doc_date) }), ' ', statusBadge(doc.pay_status, doc.kind, signed)),
                    h('p', { class: 'muted' }, tr('kpa.doc.client_label', 'Клієнт: '), h('a', { href: '#/clients/' + doc.client_id }, doc.client_name || '—'),
                        doc.created_by_email ? tr('kpa.doc.created_by', ' · створив(ла) {who}', { who: doc.created_by_email }) : '',
                        doc.parent ? [tr('kpa.doc.to_invoice', ' · до рахунку '), h('a', { href: '#/docs/' + doc.parent.id }, '№ ' + doc.parent.number_text)] : null)),
                h('div', { class: 'actions' },
                    pdfButton(app, doc.id, tr('kpa.doc.download_pdf', 'Завантажити PDF'), 'btn btn-primary'),
                    excelButton(app, doc.id, null, 'Excel', 'btn'),
                    mail ? mail.button : null,
                    doc.kind === 'act' && active && access.isOwner ? h('button', {
                        type: 'button', class: 'btn',
                        onclick: async () => {
                            const { error } = await app.supabase.rpc('kp_doc_sign', { p_doc: doc.id, p_signed: !signed });
                            if (error) return toast(docErrorText(error), 'error');
                            toast(signed ? tr('kpa.doc.sign_removed', 'Підпис знято') : tr('kpa.doc.act_signed', 'Акт підписано'));
                            load();
                        },
                    }, signed ? tr('kpa.doc.unsign', 'Зняти підпис') : tr('kpa.doc.sign', 'Підписати')) : null,
                    isInvoice && active && access.canWrite ? h('a', { class: 'btn', href: '#/docs/new/act/' + doc.client_id }, tr('kpa.client.new_act', 'Створити акт')) : null)),
            mail ? mail.panel : null,
            doc.status === 'cancelled' ? notice(tr('kpa.doc.cancelled_note', 'Анульовано {date}{who}: {reason}. Номер не використовується повторно.', {
                date: fmtDate(doc.cancelled_at), who: doc.cancelled_by_email ? ' (' + doc.cancelled_by_email + ')' : '', reason: doc.cancelled_reason || '—' }), 'error') : null,
            h('div', { class: 'grid-2 kpd-parties' }, party(isInvoice ? tr('kpa.doc.supplier', 'Постачальник') : tr('kpa.doc.contractor', 'Виконавець'), doc.seller), party(isInvoice ? tr('kpa.doc.buyer', 'Покупець') : tr('kpa.ts.customer', 'Замовник'), doc.buyer, true)),
            h('div', { class: 'table-wrap kpr-cards kpd-doc-lines' }, h('table', { class: 'table' },
                h('thead', null, h('tr', null, ['№', tr('kpa.doc.col_name', 'Найменування'), tr('kpa.doc.col_unit', 'Од.'), tr('kpa.doc.col_qty', 'К-сть'), tr('kpa.doc.col_price', 'Ціна'), tr('kpa.client.col_sum', 'Сума')].map((t) => h('th', null, t)))),
                h('tbody', null, (doc.lines || []).map((l) => h('tr', null,
                    h('td', { 'data-label': '№' }, String(l.sort)),
                    h('td', { 'data-label': tr('kpa.doc.col_name', 'Найменування'), class: 'kpr-works' }, l.title),
                    h('td', { 'data-label': tr('kpa.doc.col_unit', 'Од.') }, l.unit),
                    h('td', { 'data-label': tr('kpa.doc.col_qty', 'К-сть'), class: 'mono' }, fmtQty(l.qty)),
                    h('td', { 'data-label': tr('kpa.doc.col_price', 'Ціна'), class: 'mono' }, fmtMoneyPlain(l.price)),
                    h('td', { 'data-label': tr('kpa.client.col_sum', 'Сума'), class: 'mono' }, fmtMoneyPlain(l.amount))))))),
            h('div', { class: 'kpr-totals kpd-totals' },
                totalRows({ vat, subtotal: fmtAmount(doc.subtotal, cur), vatAmount: fmtAmount(doc.vat_amount, cur), total: fmtAmount(doc.total, cur),
                    vatLabel: doc.vat_mode === 'gross' ? tr('kpa.doc.vat_in_price', 'ПДВ 20 % (у ціні)') : tr('kpa.doc.vat_on_top', 'ПДВ 20 % (зверху)') })),
            h('p', null, h('b', null, tr('kpa.doc.amount_words', 'Сума прописом: ')), amountInWords(doc.total, cur)),
            cur !== 'UAH' ? h('p', { class: 'small' }, rateLine(doc)) : null,
            isInvoice && doc.due_date ? h('p', { class: 'small' }, tr('kpa.doc.pay_due', 'Оплатити до: '), h('b', null, fmtDate(doc.due_date))) : null,
            (doc.children || []).length ? h('p', { class: 'small' }, tr('kpa.doc.acts_of', 'Акти до рахунку: '), doc.children.map((c, i) => [i ? ', ' : '',
                h('a', { href: '#/docs/' + c.id }, '№ ' + c.number_text), c.status === 'cancelled' ? tr('kpa.doc.voided_mark', ' (анульовано)') : ''])) : null,
            isInvoice ? payments(doc) : null,
            logBox,
            access.isOwner && active ? h('div', { class: 'card kpd-danger' }, h('h3', null, tr('kpa.doc.voiding', 'Анулювання')),
                h('p', { class: 'small muted' }, tr('kpa.doc.cancel_about', 'Документ не видаляється: він лишається в списку з позначкою «Анульовано», номер не повторюється. ')
                    + (isInvoice ? tr('kpa.doc.cancel_invoice', 'Рахунок з оплатами — спершу анулюйте оплати.') : tr('kpa.doc.cancel_act', 'Рейси акта можна буде виставити знову.'))),
                cancelControl(app, doc, load)) : null);
    }

    function payments(doc) {
        const cur = doc.currency;
        const list = (doc.payments || []);
        const canPay = access.canWrite && doc.status === 'issued' && Number(doc.debt) > 0;
        const amount = h('input', { type: 'text', inputmode: 'decimal', placeholder: tr('kpa.doc.sum_cur', 'Сума, {cur}', { cur }), 'aria-label': tr('kpa.doc.pay_sum', 'Сума оплати') });
        const paidOn = h('input', { type: 'date', value: kyivDate(), max: kyivDate(), 'aria-label': tr('kpa.doc.pay_date', 'Дата оплати') });
        const note = h('input', { type: 'text', maxlength: 500, placeholder: tr('kpa.doc.pay_note_ph', 'Коментар (необовʼязково)'), 'aria-label': tr('kpa.doc.pay_note', 'Коментар до оплати'), class: 'grow' });
        const add = async (sum, date, text) => {
            const { error } = await app.supabase.rpc('kp_payment_add', { p_doc: doc.id, p_paid_on: date, p_amount: sum, p_note: text || null });
            if (error) return toast(docErrorText(error), 'error');
            toast(tr('kpa.doc.pay_recorded', 'Оплату відмічено'));
            load();
        };
        return h('div', { class: 'card kpd-payments' },
            h('h3', null, tr('kpa.doc.payments', 'Оплати')),
            h('div', { class: 'kpr-totals' },
                h('span', null, tr('kpa.doc.sum_label', 'Сума: '), h('b', null, fmtAmount(doc.total, cur))),
                h('span', null, tr('kpa.doc.paid_label', 'Оплачено: '), h('b', null, fmtAmount(doc.paid, cur))),
                h('span', null, tr('kpa.doc.debt_label', 'Борг: '), h('b', { class: Number(doc.debt) > 0 ? 'neg' : 'pos' }, doc.debt === null || doc.debt === undefined ? '—' : fmtAmount(doc.debt, cur)))),
            list.length ? h('div', { class: 'table-wrap kpr-cards' }, h('table', { class: 'table' },
                h('thead', null, h('tr', null, [tr('kpa.common.date', 'Дата'), tr('kpa.client.col_sum', 'Сума'), tr('kpa.doc.comment', 'Коментар'), tr('kpa.common.status', 'Статус'), ''].map((t) => h('th', null, t)))),
                h('tbody', null, list.map((p) => h('tr', { class: p.voided_at ? 'is-archived' : '' },
                    h('td', { 'data-label': tr('kpa.common.date', 'Дата') }, fmtDate(p.paid_on)),
                    h('td', { 'data-label': tr('kpa.client.col_sum', 'Сума'), class: 'mono' }, fmtAmount(p.amount, cur)),
                    h('td', { 'data-label': tr('kpa.doc.comment', 'Коментар') }, p.note || '—'),
                    h('td', { 'data-label': tr('kpa.common.status', 'Статус') }, p.voided_at ? tr('kpa.doc.pay_voided_at', 'анульовано {date}', { date: fmtDate(p.voided_at) }) : tr('kpa.doc.pay_counted', 'зараховано')),
                    h('td', { 'data-label': '' }, access.canWrite && !p.voided_at ? confirmButton(tr('kpa.doc.void', 'Анулювати'), tr('kpa.doc.sure', 'Точно?'), async () => {
                        const { error } = await app.supabase.rpc('kp_payment_void', { p_payment: p.id });
                        if (error) return toast(docErrorText(error), 'error');
                        toast(tr('kpa.doc.pay_voided', 'Оплату анульовано, борг повернуто'));
                        load();
                    }, 'btn btn-sm btn-danger') : null)))))) : h('p', { class: 'muted' }, tr('kpa.doc.no_payments', 'Оплат ще немає.')),
            canPay ? h('div', { class: 'kpd-pay-form' },
                h('button', { type: 'button', class: 'btn btn-primary', onclick: () => add(Number(doc.debt), kyivDate(), null) },
                    tr('kpa.doc.pay_full', 'Оплачено повністю ({sum})', { sum: fmtAmount(doc.debt, cur) })),
                h('div', { class: 'toolbar' }, amount, paidOn, note,
                    h('button', {
                        type: 'button', class: 'btn',
                        onclick: () => {
                            const sum = Number(amount.value.replace(/\s+/g, '').replace(',', '.'));
                            if (!(sum > 0)) return toast(tr('kpa.doc.pay_need_sum', 'Вкажіть суму оплати'), 'error');
                            if (sum > Number(doc.debt)) return toast(tr('kpa.doc.pay_over', 'Оплата більша за борг ({sum})', { sum: fmtAmount(doc.debt, cur) }), 'error');
                            if (!paidOn.value || paidOn.value > kyivDate()) return toast(tr('kpa.doc.pay_date_future', 'Дата оплати — не в майбутньому'), 'error');
                            add(sum, paidOn.value, note.value.trim());
                        },
                    }, tr('kpa.doc.add_payment', 'Додати часткову оплату'))),
                h('p', { class: 'hint' }, tr('kpa.doc.pay_currency', 'Оплати — у валюті документа ({cur}), без курсових різниць.', { cur }))) : null);
    }

    load();
    return box;
}

