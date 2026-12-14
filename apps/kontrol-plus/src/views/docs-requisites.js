// Реквізити компанії (продавець у документах), префікси номерів, валюта й режим ПДВ за замовчуванням, підпис і печатка.
// Змінює лише owner; логіст і director бачать реквізити для перевірки. Підпис / печатка — приватний бакет kp-doc-assets
// (PNG / JPEG ≤ 512 КБ, шлях <org>/(signature|stamp).(png|jpg)); перегляд — через data: URL (CSP без blob: в img-src).
import { tr } from '../lib/i18n.js';
import { h, clear, spinner, notice, toast, confirmButton } from '../ui.js';
import { LEGAL_FORMS } from '../lib/validate.js';
import {
    ASSET_BUCKET, CURRENCIES, VAT_MODES, assetPath, assetProblem, docErrorText, sniffImage, validateRequisites,
} from '../lib/docs.js';
import { showError } from './docs.js';
import { labelHint } from '../lib/field-hint.js';
import { REQUISITES_HINTS } from '../lib/form-hints.js';

const FIELDS = [
    { get section() { return tr('kpa.req.sec_company', 'Компанія'); } },
    { key: 'legal_name', get label() { return tr('kpa.client.full_name', 'Повна назва'); }, required: true, maxlength: 300, wide: true, get placeholder() { return tr('kpa.req.name_ph', 'ТОВ «Ваша компанія» / ФОП Прізвище Імʼя По батькові'); } },
    { key: 'legal_form', get label() { return tr('kpa.common.form', 'Форма'); }, type: 'select', options: [{ value: '', label: '—' }, ...LEGAL_FORMS] },
    { key: 'edrpou', get label() { return tr('kpa.term.edrpou', 'ЄДРПОУ'); }, inputmode: 'numeric', maxlength: 8, mono: true },
    { key: 'ipn', get label() { return tr('kpa.term.ipn_fop', 'ІПН / РНОКПП (ФОП)'); }, inputmode: 'numeric', maxlength: 10, mono: true },
    { key: 'vat_payer', get label() { return tr('kpa.req.vat_payer', 'Платник ПДВ (20 %)'); }, type: 'checkbox' },
    { key: 'vat_number', get label() { return tr('kpa.term.vat_ipn', 'ІПН платника ПДВ'); }, inputmode: 'numeric', maxlength: 12, mono: true },
    { get section() { return tr('kpa.req.sec_bank', 'Банк і адреса'); } },
    { key: 'iban', get label() { return tr('kpa.term.iban', 'IBAN'); }, maxlength: 40, mono: true, placeholder: 'UA00 0000 0000 0000 0000 0000 0000 0' },
    { key: 'bank_name', get label() { return tr('kpa.common.bank', 'Банк'); }, maxlength: 300 },
    { key: 'legal_address', get label() { return tr('kpa.common.legal_address', 'Юридична адреса'); }, type: 'textarea', maxlength: 500, wide: true },
    { key: 'doc_place', get label() { return tr('kpa.req.doc_place', 'Місце складання актів і ТТН'); }, maxlength: 200, get placeholder() { return tr('kpa.req.city_ph', 'м. Київ'); } },
    { get section() { return tr('kpa.req.sec_signer', 'Підписант'); } },
    { key: 'signer_name', get label() { return tr('kpa.req.signer_name', 'ПІБ підписанта'); }, maxlength: 200 },
    { key: 'signer_position', get label() { return tr('kpa.req.position', 'Посада'); }, maxlength: 200, get placeholder() { return tr('kpa.common.director_title', 'Директор'); } },
    { get section() { return tr('kpa.req.sec_numbering', 'Нумерація і замовчування'); } },
    { key: 'invoice_prefix', get label() { return tr('kpa.req.invoice_prefix', 'Префікс рахунків'); }, maxlength: 10, get placeholder() { return tr('kpa.req.invoice_prefix_ph', 'напр. РФ-'); } },
    { key: 'act_prefix', get label() { return tr('kpa.req.act_prefix', 'Префікс актів'); }, maxlength: 10, get placeholder() { return tr('kpa.req.act_prefix_ph', 'напр. АКТ-'); } },
    { key: 'ttn_prefix', get label() { return tr('kpa.req.ttn_prefix', 'Префікс ТТН'); }, maxlength: 10, get placeholder() { return tr('kpa.req.ttn_prefix_ph', 'напр. ТТН-'); } },
    { key: 'default_currency', get label() { return tr('kpa.req.currency', 'Валюта за замовчуванням'); }, type: 'select', options: CURRENCIES.map((c) => ({ value: c, label: c })) },
    { key: 'default_vat_mode', get label() { return tr('kpa.req.vat_mode', 'Ціни в документах'); }, type: 'select', get options() { return VAT_MODES.map((m) => ({ value: m.value, label: vatLabel(m.value) })); } },
];

const ASSETS = [
    { kind: 'signature', get label() { return tr('kpa.req.signature', 'Підпис'); }, get hint() { return tr('kpa.req.signature_hint', 'Скан підпису на білому або прозорому тлі.'); } },
    { kind: 'stamp', get label() { return tr('kpa.req.stamp', 'Печатка'); }, get hint() { return tr('kpa.req.stamp_hint', 'Кругла печатка, краще PNG з прозорим тлом.'); } },
];

function readDataUrl(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
    });
}

// Тексти перевірок і режим ПДВ з lib/docs.js (перекладається у 2b-2): тут переклад за українським оригіналом / значенням.
const vatLabel = (value) => ({ net: () => tr('kpa.req.vat_net', 'Ціна без ПДВ (+20 % зверху)'), gross: () => tr('kpa.req.vat_gross', 'Ціна вже з ПДВ (виділяємо ПДВ всередині)') }[value] || (() => ''))();
function localize(text) {
    const long = /^Не довше (\d+) символів$/.exec(text); // i18n-keep: шаблон тексту з lib/docs.js
    if (long) return tr('kpa.valid.max_len', 'Не довше {max} символів', { max: long[1] });
    const list = [
        tr('kpa.valid.company_name', 'Вкажіть повну назву компанії'), tr('kpa.valid.company_name_long', 'Назва довша за 300 символів'), tr('kpa.valid.form_unknown', 'Невідома форма'), tr('kpa.valid.edrpou_len', 'ЄДРПОУ — 8 цифр'), tr('kpa.valid.edrpou_sum', 'Контрольна цифра ЄДРПОУ не збігається — перевірте код'), tr('kpa.valid.ipn_len', 'ІПН (РНОКПП) — 10 цифр'), tr('kpa.valid.ipn_sum', 'Контрольна цифра ІПН не збігається — перевірте номер'), tr('kpa.valid.code_required', 'Для документів потрібен ЄДРПОУ або ІПН'), tr('kpa.valid.vat_len', 'Номер платника ПДВ — 10 або 12 цифр'), tr('kpa.valid.vat_missing', 'Платник ПДВ без ІПН платника ПДВ'), tr('kpa.valid.iban_format', 'IBAN України: UA і 27 цифр'), tr('kpa.valid.iban_sum', 'Контрольна сума IBAN не збігається — перевірте рахунок'), tr('kpa.valid.iban_missing', 'Без IBAN рахунок на оплату не створити'), tr('kpa.valid.prefix', 'До 10 символів: літери, цифри, / . _ -'),
        tr('kpa.req.a_type', 'Лише PNG або JPEG'), tr('kpa.req.a_empty', 'Порожній файл'), tr('kpa.req.a_big', 'Файл більший за 512 КБ'), tr('kpa.req.a_not_image', 'Файл не схожий на PNG чи JPEG'), tr('kpa.req.a_mismatch', 'Розширення не відповідає вмісту файлу'),
    ];
    const source = [
        'Вкажіть повну назву компанії', 'Назва довша за 300 символів', 'Невідома форма', 'ЄДРПОУ — 8 цифр', 'Контрольна цифра ЄДРПОУ не збігається — перевірте код', 'ІПН (РНОКПП) — 10 цифр', 'Контрольна цифра ІПН не збігається — перевірте номер', 'Для документів потрібен ЄДРПОУ або ІПН', 'Номер платника ПДВ — 10 або 12 цифр', 'Платник ПДВ без ІПН платника ПДВ', 'IBAN України: UA і 27 цифр', 'Контрольна сума IBAN не збігається — перевірте рахунок', 'Без IBAN рахунок на оплату не створити', 'До 10 символів: літери, цифри, / . _ -', // i18n-keep: тексти з lib/docs.js
        'Лише PNG або JPEG', 'Порожній файл', 'Файл більший за 512 КБ', 'Файл не схожий на PNG чи JPEG', 'Розширення не відповідає вмісту файлу', // i18n-keep: тексти з lib/docs.js
    ];
    const at = source.indexOf(text);
    return at < 0 ? text : list[at];
}

// Збережені поля реквізитів без шляхів до файлів (kp_requisites_save замінює всі передані поля).
export function requisitesPayload(row) {
    const out = {};
    for (const f of FIELDS) if (f.key) out[f.key] = row ? row[f.key] ?? null : null;
    return out;
}

export function renderRequisites(app, access) {
    const box = h('div', null, spinner());

    async function load() {
        const { data, error } = await app.supabase.rpc('kp_requisites_get');
        if (error) return showError(app, box, error);
        const row = (data || [])[0] || null;
        const card = access.isOwner ? buildForm(row) : readOnly(row);
        // «Підпис і печатка» — окрема група всередині картки, у тому ж grid «підпис | поле».
        const group = h('div', { class: 'kpr-assets' },
            h('h2', { class: 'form-section' }, tr('kpa.req.assets_title', 'Підпис і печатка')),
            h('p', { class: 'muted small' }, tr('kpa.req.assets_hint', 'Вбудовуються лише в PDF вашої сторони і лише якщо завантажені. PNG або JPEG до 512 КБ.')),
            ASSETS.map((a) => assetCard(a, row)));
        const anchor = access.isOwner ? card.querySelector(':scope > div[aria-live]') : null;
        if (anchor) card.insertBefore(group, anchor);
        else card.append(group);
        clear(box, card);
    }

    function readOnly(row) {
        if (!row) return notice(tr('kpa.req.not_filled', 'Реквізити компанії ще не заповнено. Заповнює директор компанії.'), 'info');
        const dd = (label, value, mono) => h('div', { class: 'kv' }, h('dt', null, label), h('dd', { class: mono ? 'mono' : null }, value || '—'));
        return h('div', { class: 'card' }, h('dl', null,
            dd(tr('kpa.client.full_name', 'Повна назва'), row.legal_name), dd(tr('kpa.term.edrpou', 'ЄДРПОУ'), row.edrpou, true), dd(tr('kpa.term.ipn', 'ІПН / РНОКПП'), row.ipn, true),
            dd(tr('kpa.term.vat', 'ПДВ'), row.vat_payer ? (row.vat_number ? tr('kpa.req.vat_yes_ipn', 'Платник ПДВ, ІПН {ipn}', { ipn: row.vat_number }) : tr('kpa.client.vat_yes', 'Платник ПДВ')) : tr('kpa.client.vat_no', 'Не платник')),
            dd(tr('kpa.term.iban', 'IBAN'), row.iban, true), dd(tr('kpa.common.bank', 'Банк'), row.bank_name), dd(tr('kpa.common.address', 'Адреса'), row.legal_address), dd(tr('kpa.req.place', 'Місце складання'), row.doc_place),
            dd(tr('kpa.common.signatory', 'Підписант'), [row.signer_position, row.signer_name].filter(Boolean).join(' ')),
            dd(tr('kpa.req.prefixes', 'Префікси'), [row.invoice_prefix && tr('kpa.req.pre_invoices', 'рахунки {p}', { p: row.invoice_prefix }), row.act_prefix && tr('kpa.req.pre_acts', 'акти {p}', { p: row.act_prefix }), row.ttn_prefix && tr('kpa.req.pre_ttn', 'ТТН {p}', { p: row.ttn_prefix })].filter(Boolean).join(', ')),
            dd(tr('kpa.req.defaults', 'За замовчуванням'), row.default_currency + ', ' + vatLabel(row.default_vat_mode))));
    }

    function buildForm(row) {
        const inputs = {};
        const hints = {};
        const message = h('div', { 'aria-live': 'polite' });
        const submit = h('button', { type: 'submit', class: 'btn btn-primary' }, tr('kpa.common.save', 'Зберегти'));
        const initial = row || { default_currency: 'UAH', default_vat_mode: 'net' };
        const rows = FIELDS.map((f) => {
            if (f.section) return h('h2', { class: 'form-section' }, f.section);
            const id = 'q-' + f.key;
            let input;
            if (f.type === 'select') {
                input = h('select', { id }, f.options.map((o) => h('option', { value: o.value, selected: (initial[f.key] || '') === o.value }, o.label)));
            } else if (f.type === 'textarea') {
                input = h('textarea', { id, rows: 2, maxlength: f.maxlength });
                input.value = initial[f.key] || '';
            } else if (f.type === 'checkbox') {
                input = h('input', { id, type: 'checkbox', checked: Boolean(initial[f.key]) });
            } else {
                input = h('input', { id, type: 'text', maxlength: f.maxlength, inputmode: f.inputmode, placeholder: f.placeholder, autocomplete: 'off',
                    required: f.required, class: f.mono ? 'mono' : null, value: initial[f.key] || '' });
            }
            inputs[f.key] = input;
            hints[f.key] = h('div', { class: 'hint', id: id + '-hint', 'aria-live': 'polite' });
            input.setAttribute('aria-describedby', id + '-hint');
            if (f.type === 'checkbox') return h('div', { class: 'field field-check' }, labelHint(h('label', { for: id }, input, ' ', f.label), REQUISITES_HINTS[f.key]), hints[f.key]);
            return h('div', { class: 'field' + (f.wide ? ' kpr-wide' : '') },
                labelHint(h('label', { for: id }, f.label, f.required ? h('span', { class: 'req', 'aria-hidden': 'true' }, ' *') : null), REQUISITES_HINTS[f.key]), input, hints[f.key]);
        });
        const values = () => Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : el.value]));
        const show = (result) => {
            for (const key of Object.keys(hints)) {
                const text = localize(result.errors[key] || result.warnings[key] || '');
                hints[key].textContent = text;
                hints[key].className = 'hint' + (result.errors[key] ? ' hint-error' : result.warnings[key] ? ' hint-warn' : '');
                inputs[key].toggleAttribute('aria-invalid', Boolean(result.errors[key]));
            }
        };
        const form = h('form', {
            class: 'card form', novalidate: true,
            oninput: () => show(validateRequisites(values())),
            onsubmit: async (event) => {
                event.preventDefault();
                clear(message);
                const result = validateRequisites(values());
                show(result);
                if (Object.keys(result.errors).length) return clear(message, notice(tr('kpa.common.fix_red', 'Виправте поля, позначені червоним.')));
                submit.disabled = true;
                const data = result.data;
                const { error } = await app.supabase.rpc('kp_requisites_save', { p_data: data });
                submit.disabled = false;
                if (error) return clear(message, notice(docErrorText(error)));
                toast(tr('kpa.req.saved', 'Реквізити збережено'));
                load();
            },
        }, rows, message, h('div', { class: 'actions' }, submit));
        if (row) show(validateRequisites(values()));
        return form;
    }

    function assetCard(asset, row) {
        const path = row ? row[asset.kind + '_path'] : null;
        const preview = h('div', { class: 'kpd-asset-preview' }, path ? spinner(tr('kpa.req.loading', 'Завантажуємо…')) : h('span', { class: 'muted' }, tr('kpa.req.not_uploaded', 'Не завантажено')));
        const status = h('div', { 'aria-live': 'polite' });
        if (path) {
            app.supabase.storage.from(ASSET_BUCKET).download(path).then(async ({ data, error }) => {
                if (error || !data) return clear(preview, h('span', { class: 'muted' }, tr('kpa.req.unavailable_again', 'Файл недоступний — завантажте ще раз.')));
                clear(preview, h('img', { src: await readDataUrl(data), alt: tr('kpa.req.asset_alt', '{name} компанії', { name: asset.label }) }));
            }, () => clear(preview, h('span', { class: 'muted' }, tr('kpa.req.unavailable', 'Файл недоступний.'))));
        }
        const file = h('input', { type: 'file', accept: 'image/png,image/jpeg', 'aria-label': tr('kpa.req.asset_file', 'Файл: {name}', { name: asset.label.toLowerCase() }) });
        file.addEventListener('change', async () => {
            const picked = file.files && file.files[0];
            file.value = '';
            if (!picked) return;
            const head = new Uint8Array(await picked.slice(0, 16).arrayBuffer());
            const problem = assetProblem({ type: picked.type, size: picked.size, bytes: head });
            if (problem) return clear(status, notice(localize(problem)));
            const target = assetPath(app.context.org_id, asset.kind, sniffImage(head));
            clear(status, spinner(tr('kpa.req.uploading', 'Завантажуємо файл…')));
            const { error } = await app.supabase.storage.from(ASSET_BUCKET).upload(target, picked, { upsert: true, contentType: picked.type, cacheControl: '0' });
            if (error) return clear(status, notice(tr('kpa.req.upload_failed', 'Не вдалося завантажити файл: перевірте формат і розмір (PNG / JPEG до 512 КБ).')));
            const { error: saveError } = await app.supabase.rpc('kp_requisites_save', { p_data: { ...requisitesPayload(row), [asset.kind + '_path']: target } });
            if (saveError) return clear(status, notice(docErrorText(saveError)));
            if (path && path !== target) await app.supabase.storage.from(ASSET_BUCKET).remove([path]);
            toast(tr('kpa.req.asset_saved', '{name} збережено', { name: asset.label }));
            load();
        });
        const remove = async () => {
            const { error } = await app.supabase.rpc('kp_requisites_save', { p_data: { ...requisitesPayload(row), [asset.kind + '_path']: null } });
            if (error) return toast(docErrorText(error), 'error');
            await app.supabase.storage.from(ASSET_BUCKET).remove([path]);
            toast(tr('kpa.req.asset_deleted', '{name} видалено', { name: asset.label }));
            load();
        };
        return h('div', { class: 'field kpr-asset' },
            h('label', null, asset.label),
            h('div', { class: 'kpr-asset-body' },
                preview,
                h('p', { class: 'hint' }, asset.hint),
                access.isOwner && row ? h('div', { class: 'actions kpr-asset-actions' },
                    h('label', { class: 'btn btn-sm kpd-file' }, file, path ? tr('kpa.req.replace', 'Замінити') : tr('kpa.req.upload', 'Завантажити')),
                    path ? confirmButton(tr('kpa.common.delete', 'Видалити'), tr('kpa.common.confirm_delete', 'Точно видалити?'), remove, 'btn btn-sm btn-danger') : null) : null,
                access.isOwner && !row ? h('p', { class: 'muted small' }, tr('kpa.req.save_first', 'Спершу збережіть реквізити.')) : null,
                status));
    }

    load();
    return box;
}
