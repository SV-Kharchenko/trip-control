// Розділ «Договори» в картці контрагента: реєстр (номер, дата, предмет, строк, статус), скан у приватному сховищі (доступ лише
// через підписані посилання на 10 хв), підпис зображеннями підпису й печатки АБО КЕП (.p7s), відправка контрагенту.
// Права («Договори», «Підпис і печатка») перевіряє сервер; тут лише повідомлення про відмову. Кнопки — за розміром тексту.
import { h, clear, spinner, notice, toast, uniqueId } from '../ui.js';
import { fmtUiDate as fmtDate } from '../lib/format.js';
import { tr } from '../lib/i18n.js';
import { callKpApi } from '../lib/gps-client.js';
import {
    CONTRACT_BUCKET, CONTRACT_STATUS, SIGNED_URL_SECONDS, attachmentNames, contractErrorText, contractLabel, contractPath, extOf,
    scanContentType, scanProblem, sigProblem, contractLabelUk, signErrorText,
} from '../lib/contracts.js';
import { kepWidgetReady, openKepWidget } from '../lib/kep-widget.js';
import { emailControl } from './doc-email.js';
import { isMissingFeature } from '../lib/docs.js';

const uuid = () => (globalThis.crypto && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : '00000000-0000-4000-8000-' + Date.now().toString(16).padStart(12, '0').slice(-12));

export function renderContracts(app, client) {
    const box = h('div', { class: 'kpk-contracts' }, spinner());
    const writable = app.canWrite && !client.archived_at;
    let kep = null;
    let editing = null;

    async function load() {
        const { data, error } = await app.supabase.rpc('kp_contract_list', { p_client: client.id });
        if (error && isMissingFeature(error)) return clear(box);
        if (error) return clear(box, h('h2', { class: 'section-title' }, tr('kpa.contract.title', 'Договори')), notice(contractErrorText(error)));
        draw(data || []);
    }

    async function signedUrl(path) {
        const { data, error } = await app.supabase.storage.from(CONTRACT_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS);
        if (error || !data || !data.signedUrl) return toast(contractErrorText(error) || tr('kpa.contract.open_failed', 'Не вдалося відкрити файл'), 'error');
        window.open(data.signedUrl, '_blank', 'noopener');
    }

    function form(c) {
        const pfx = uniqueId('kpc'); // картка клієнта може бути відкрита кількома вікнами: id унікальні
        const f = {
            number: h('input', { type: 'text', id: pfx + '-number', maxlength: 100, value: c ? c.number : '' }),
            date: h('input', { type: 'date', id: pfx + '-date', value: c ? c.contract_date : '' }),
            subject: h('input', { type: 'text', id: pfx + '-subject', maxlength: 500, value: (c && c.subject) || '' }),
            valid: h('input', { type: 'date', id: pfx + '-valid', value: (c && c.valid_until) || '' }),
        };
        const status = h('div', { 'aria-live': 'polite' });
        const field = (label, id, control) => h('div', { class: 'field' }, h('label', { for: id }, label), control);
        const save = h('button', { type: 'button', class: 'btn btn-primary' }, tr('kpa.common.save', 'Зберегти'));
        save.onclick = async () => {
            if (!f.number.value.trim() || !f.date.value) return clear(status, notice(tr('kpa.contract.need_number', 'Вкажіть номер і дату договору.')));
            save.disabled = true;
            const { error } = await app.supabase.rpc('kp_contract_save', {
                p_id: c ? c.id : null, p_client: client.id,
                p_data: { number: f.number.value.trim(), contract_date: f.date.value, subject: f.subject.value.trim(), valid_until: f.valid.value || '' },
            });
            save.disabled = false;
            if (error) return clear(status, notice(contractErrorText(error)));
            editing = null;
            toast(c ? tr('kpa.contract.saved', 'Договір збережено') : tr('kpa.contract.added', 'Договір додано'));
            load();
        };
        return h('div', { class: 'card kpk-form' }, h('h3', null, c ? tr('kpa.contract.edit_title', 'Змінити договір') : tr('kpa.contract.new_title', 'Новий договір')),
            h('div', { class: 'form' }, field(tr('kpa.common.number', 'Номер'), pfx + '-number', f.number), field(tr('kpa.common.date', 'Дата'), pfx + '-date', f.date),
                field(tr('kpa.common.subject', 'Предмет'), pfx + '-subject', f.subject), field(tr('kpa.common.valid_until', 'Діє до'), pfx + '-valid', f.valid), status,
                h('div', { class: 'actions' }, save, h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { editing = null; load(); } }, tr('kpa.common.cancel', 'Скасувати')))));
    }

    async function upload(c, file, kind) {
        const problem = kind === 'scan' ? scanProblem(file) : sigProblem(file);
        if (problem) return toast(problem, 'error');
        const orgId = app.context && app.context.org_id;
        const path = contractPath(orgId, c.id, kind, extOf(file.name), uuid());
        const { error } = await app.supabase.storage.from(CONTRACT_BUCKET).upload(path, file, {
            contentType: kind === 'scan' ? scanContentType(file) : 'application/pkcs7-signature', upsert: false,
        });
        if (error) return toast(contractErrorText(error), 'error');
        return path;
    }

    function fileInput(accept, onFile) {
        const input = h('input', { type: 'file', accept, hidden: true });
        input.addEventListener('change', async () => {
            const file = input.files && input.files[0];
            input.value = '';
            if (file) await onFile(file);
        });
        return input;
    }

    function scanControl(c) {
        const input = fileInput('.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png', async (file) => {
            const path = await upload(c, file, 'scan');
            if (!path) return;
            const out = await callKpApi(app, '/api/contracts/sign', { contract_id: c.id, method: 'scan', path, name: file.name });
            if (!out.ok) return toast(signErrorText(out, tr('kpa.contract.scan_rejected', 'Не вдалося прийняти скан')), 'error');
            toast(tr('kpa.contract.scan_uploaded', 'Скан завантажено'));
            load();
        });
        return [h('button', { type: 'button', class: 'btn', onclick: () => input.click() }, c.file_path ? tr('kpa.contract.replace_scan', 'Замінити скан') : tr('kpa.contract.upload_scan', 'Завантажити скан')), input];
    }

    async function stampSign(c, button) {
        button.disabled = true;
        const out = await callKpApi(app, '/api/contracts/sign', { contract_id: c.id, method: 'image' });
        button.disabled = false;
        if (!out.ok) return toast(signErrorText(out, tr('kpa.contract.sign_failed', 'Не вдалося підписати')), 'error');
        toast(tr('kpa.contract.stamped', 'Договір підписано (підпис і печатка)'));
        load();
    }

    function kepPanel(c) {
        const panel = h('div', { class: 'card kpk-kep', hidden: true });
        const status = h('div', { 'aria-live': 'polite' });
        const sigInput = fileInput('.p7s', async (file) => {
            const path = await upload(c, file, 'sig');
            if (!path) return;
            clear(status, h('p', { class: 'muted' }, tr('kpa.contract.checking_sig', 'Перевіряємо підпис…')));
            const out = await callKpApi(app, '/api/contracts/sign', { contract_id: c.id, method: 'kep', sig_path: path });
            if (!out.ok) return clear(status, notice(signErrorText(out, tr('kpa.contract.sig_rejected', 'Не вдалося прийняти підпис.'))));
            toast(tr('kpa.contract.kep_added', 'КЕП додано'));
            load();
        });
        panel.append(
            h('h3', null, tr('kpa.contract.kep_sign', 'Підписати КЕП')),
            h('ol', { class: 'small' },
                h('li', null, tr('kpa.contract.kep_step1', 'Збережіть скан договору на комп’ютер (кнопка «Відкрити скан»).')),
                h('li', null, tr('kpa.contract.kep_step2_open', 'Відкрийте '), h('a', { href: (kep && kep.sign_url) || 'https://id.gov.ua/sign', target: '_blank', rel: 'noopener noreferrer' }, 'id.gov.ua/sign'),
                    tr('kpa.contract.kep_step2_rest', ': ключ — файловий, токен, хмарний або Дія.Підпис. Підпис обирайте окремим файлом (.p7s, CAdES).')),
                h('li', null, tr('kpa.contract.kep_step3', 'Завантажте отриманий .p7s сюди.'))),
            h('div', { class: 'actions' },
                h('button', { type: 'button', class: 'btn btn-primary', onclick: () => sigInput.click() }, tr('kpa.contract.kep_upload', 'Завантажити .p7s')),
                kepWidgetReady(kep) ? h('button', {
                    type: 'button', class: 'btn',
                    onclick: async () => { try { await openKepWidget(kep); } catch (error) { clear(status, notice(error.message)); } },
                }, tr('kpa.contract.kep_widget', 'Підписати у віджеті')) : null,
                sigInput),
            status);
        return panel;
    }

    function row(c) {
        const locked = c.status !== 'draft';
        const sign = h('button', { type: 'button', class: 'btn' }, tr('kpa.contract.stamp_sign', 'Підписати печаткою'));
        sign.onclick = () => stampSign(c, sign);
        const kepBox = kepPanel(c);
        const mail = writable && c.file_path && c.status !== 'cancelled'
            ? emailControl(app, { contract: { id: c.id, label: contractLabelUk(c), files: attachmentNames(c) }, to: client.email || '', clientName: client.name, orgName: (app.context && app.context.org_name) || '', onSent: load, label: tr('kpa.contract.send', 'Надіслати контрагенту') })
            : null;
        const links = [
            c.file_path ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => signedUrl(c.file_path) }, tr('kpa.contract.open_scan', 'Відкрити скан')) : null,
            c.signed_path ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => signedUrl(c.signed_path) }, tr('kpa.common.signed_copy', 'Підписана копія')) : null,
            c.sig_path ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => signedUrl(c.sig_path) }, tr('kpa.contract.sig_file', 'Підпис .p7s')) : null,
        ];
        return h('div', { class: 'card kpk-row' },
            h('div', { class: 'kpk-head' },
                h('b', null, contractLabel(c)), ' ', h('span', { class: 'tag' }, CONTRACT_STATUS[c.status] || c.status),
                c.sign_method ? h('span', { class: 'muted small' }, ' · ' + (c.sign_method === 'kep' ? tr('kpa.term.kep', 'КЕП') : tr('kpa.contract.method_image', 'підпис і печатка')) + (c.signed_at ? ' ' + fmtDate(c.signed_at) : '')) : null),
            h('p', { class: 'small muted' }, [c.subject, c.valid_until ? tr('kpa.contract.until', 'діє до {date}', { date: fmtDate(c.valid_until) }) : null, c.file_name].filter(Boolean).join(' · ') || '—'),
            h('div', { class: 'actions' }, links,
                writable && !locked ? scanControl(c) : null,
                writable && !locked ? h('button', { type: 'button', class: 'btn', onclick: () => { editing = c; draw(lastRows); } }, tr('kpa.contract.change', 'Змінити')) : null,
                writable && !locked && c.file_path ? sign : null,
                writable && !locked && c.file_path ? h('button', { type: 'button', class: 'btn', onclick: () => { kepBox.hidden = !kepBox.hidden; } }, tr('kpa.contract.kep_sign', 'Підписати КЕП')) : null,
                mail ? mail.button : null),
            writable && !locked && c.file_path ? kepBox : null,
            mail ? mail.panel : null);
    }

    let lastRows = [];
    function draw(rows) {
        lastRows = rows;
        clear(box, h('h2', { class: 'section-title' }, tr('kpa.contract.title', 'Договори')),
            writable ? h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: () => { editing = {}; draw(lastRows); } }, tr('kpa.contract.add', 'Додати договір'))) : null,
            editing ? form(editing.id ? editing : null) : null,
            rows.length ? rows.map(row) : h('p', { class: 'muted' }, tr('kpa.contract.empty', 'Договорів ще немає.') + (writable ? tr('kpa.contract.empty_hint', ' Додайте договір і завантажте його скан.') : '')));
    }

    callKpApi(app, '/api/contracts/sign', null, 'GET').then((out) => { if (out.ok) kep = out.kep; });
    load();
    return box;
}
